import { getSettings } from './store.js';

export const PROTOCOLS = ['openai', 'anthropic'];

export const DEFAULT_BASE_URL = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
};

export function normalizeLLM(input = {}) {
  const protocol = input.protocol === 'anthropic' ? 'anthropic' : 'openai';
  return {
    protocol,
    baseUrl: String(input.baseUrl || '').trim(),
    model: String(input.model || '').trim(),
    apiKey: String(input.apiKey || ''),
    maxTokens: Math.max(64, Math.min(Number(input.maxTokens) || 2048, 16384)),
    temperature: Number.isFinite(Number(input.temperature))
      ? Math.max(0, Math.min(Number(input.temperature), 2))
      : 0.4,
    apiVersion: String(input.apiVersion || '2023-06-01').trim() || '2023-06-01',
  };
}

export function endpointFor(llm) {
  const protocol = llm.protocol === 'anthropic' ? 'anthropic' : 'openai';
  const raw = String(llm.baseUrl || DEFAULT_BASE_URL[protocol]).trim().replace(/\/+$/, '');
  if (protocol === 'anthropic') {
    if (/\/messages$/i.test(raw)) return raw;
    if (/\/v1$/i.test(raw)) return raw + '/messages';
    return raw + '/v1/messages';
  }
  if (/\/chat\/completions$/i.test(raw)) return raw;
  return raw + '/chat/completions';
}

function normalizeMessages(messages = []) {
  const cleaned = [];
  for (const msg of messages) {
    if (!msg) continue;
    const role = msg.role === 'assistant' ? 'assistant' : 'user';
    const content = typeof msg.content === 'string' ? msg.content.trim() : String(msg.content ?? '').trim();
    if (!content) continue;
    if (cleaned.length && cleaned[cleaned.length - 1].role === role) {
      cleaned[cleaned.length - 1].content += '\n\n' + content;
    } else {
      cleaned.push({ role, content });
    }
  }
  if (cleaned.length && cleaned[0].role === 'assistant') {
    cleaned.unshift({ role: 'user', content: '继续。' });
  }
  return cleaned;
}

function pickLLM(override = {}) {
  const stored = normalizeLLM(getSettings().llm || {});
  const merged = { ...stored };
  for (const [key, value] of Object.entries(override || {})) {
    if (key === 'apiKey' && !value) continue;
    if (value !== undefined && value !== null) merged[key] = value;
  }
  return normalizeLLM(merged);
}

/**
 * 统一对话入口：自动适配 OpenAI Chat Completions 与 Anthropic Messages。
 */
export async function chat(messages, opts = {}) {
  const llm = pickLLM(opts.config || {});
  if (!llm.baseUrl) throw new Error('未配置大模型接口地址');
  if (!llm.model) throw new Error('未配置模型名称');

  const started = Date.now();
  const history = normalizeMessages(messages);
  if (!history.length) throw new Error('消息不能为空');

  const url = endpointFor(llm);
  const headers = { 'content-type': 'application/json' };
  let body;

  if (llm.protocol === 'anthropic') {
    if (llm.apiKey) headers['x-api-key'] = llm.apiKey;
    headers['anthropic-version'] = llm.apiVersion;
    body = {
      model: llm.model,
      max_tokens: Math.max(64, Math.min(Number(opts.maxTokens) || llm.maxTokens, 16384)),
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : llm.temperature,
      messages: history,
    };
    if (opts.system) body.system = opts.system;
  } else {
    if (llm.apiKey) headers.authorization = 'Bearer ' + llm.apiKey;
    const list = opts.system ? [{ role: 'system', content: opts.system }, ...history] : history;
    body = {
      model: llm.model,
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : llm.temperature,
      max_tokens: Math.max(64, Math.min(Number(opts.maxTokens) || llm.maxTokens, 16384)),
      messages: list,
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Number(opts.timeout) || 60000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`大模型返回 HTTP ${res.status}: ${text.slice(0, 300)}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('大模型响应不是合法 JSON');
  }

  let content = '';
  if (llm.protocol === 'anthropic') {
    content = (data.content || [])
      .filter((block) => block && block.type === 'text')
      .map((block) => block.text || '')
      .join('\n')
      .trim();
  } else {
    const raw = data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : '';
    content = Array.isArray(raw) ? raw.map((part) => part.text || '').join('') : String(raw || '');
    content = content.trim();
  }

  if (!content) throw new Error('大模型响应为空');

  return {
    text: content,
    ms: Date.now() - started,
    protocol: llm.protocol,
    model: llm.model,
    usage: data.usage || null,
  };
}

export function extractJSON(text) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.indexOf('{');
  const last = t.lastIndexOf('}');
  if (first >= 0 && last > first) t = t.slice(first, last + 1);
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

export async function testLLM(override = {}) {
  const llm = pickLLM(override);
  const started = Date.now();
  try {
    const result = await chat(
      [{ role: 'user', content: '这是连通性测试，请只回复 OK。' }],
      {
        system: '你是连通性测试助手，只回复 OK。',
        temperature: 0,
        maxTokens: 64,
        timeout: 30000,
        config: llm,
      }
    );
    return {
      ok: true,
      ms: result.ms || Date.now() - started,
      protocol: result.protocol,
      model: result.model,
      endpoint: endpointFor(llm),
      reply: result.text.slice(0, 200),
    };
  } catch (err) {
    return {
      ok: false,
      ms: Date.now() - started,
      protocol: llm.protocol,
      model: llm.model,
      endpoint: endpointFor(llm),
      error: err.message,
    };
  }
}

export function llmConfigured() {
  const llm = normalizeLLM(getSettings().llm || {});
  return Boolean(llm.baseUrl && llm.model);
}