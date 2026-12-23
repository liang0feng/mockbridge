import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { getSettings } from './store.js';

dns.setDefaultResultOrder?.('ipv4first');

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
    maxTokens: Math.max(64, Math.min(Number(input.maxTokens) || 2048, 1000000)),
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

function describeFetchError(err, url) {
  const cause = err?.cause;
  const nested = Array.isArray(cause?.errors) ? cause.errors[0] : null;
  const code = cause?.code || nested?.code || '';
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  })();

  if (err?.name === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
    return `连接 ${host} 超时。请检查网络、防火墙或模型服务可用性。`;
  }
  if (code === 'EACCES') {
    return `无法连接 ${host}：当前进程没有外网访问权限（EACCES）。请从有网络权限的终端或服务进程启动后端，或配置可用的网络代理。`;
  }
  if (code === 'ENOTFOUND') {
    return `无法解析模型服务域名 ${host}。请检查接口地址或 DNS 配置。`;
  }
  if (code === 'ECONNREFUSED') {
    return `模型服务拒绝连接 ${host}。请确认地址、端口和服务状态。`;
  }
  if (/CERT|SELF_SIGNED/i.test(code)) {
    return `模型服务 TLS 证书校验失败（${code}）。请检查证书链或代理证书配置。`;
  }
  if (cause?.message && cause.message !== err.message) {
    return `无法连接 ${host}：${cause.message}`;
  }
  return `无法连接 ${host}：${err?.message || '未知网络错误'}`;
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
 * 内部消息格式：
 *   { role: 'user'|'assistant', content, toolCalls?: [{id,name,args}] }
 *   { role: 'tool', toolCallId, name, content, isError }
 */
function sanitizeHistory(messages = []) {
  const out = [];
  for (const msg of messages) {
    if (!msg) continue;
    if (msg.role === 'tool') {
      out.push({
        role: 'tool',
        toolCallId: String(msg.toolCallId || msg.tool_call_id || `tool_${randomUUID().slice(0, 8)}`),
        name: msg.name || '',
        content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? ''),
        isError: Boolean(msg.isError),
      });
      continue;
    }
    const role = msg.role === 'assistant' ? 'assistant' : 'user';
    const content = typeof msg.content === 'string' ? msg.content.trim() : String(msg.content ?? '');
    const toolCalls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls
          .filter((call) => call && call.name)
          .map((call) => ({
            id: String(call.id || `call_${randomUUID().slice(0, 8)}`),
            name: String(call.name),
            args: call.args && typeof call.args === 'object' ? call.args : {},
          }))
      : [];
    if (!content && !toolCalls.length) continue;
    out.push({ role, content, toolCalls });
  }
  if (out.length && out[0].role === 'assistant') {
    out.unshift({ role: 'user', content: '继续。' });
  }
  return out;
}

function toOpenAIMessages(history, system) {
  const out = system ? [{ role: 'system', content: system }] : [];
  for (const m of history) {
    if (m.role === 'tool') {
      out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
      continue;
    }
    if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.content || '' };
      if (m.toolCalls.length) {
        msg.tool_calls = m.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args || {}) },
        }));
      }
      out.push(msg);
      continue;
    }
    out.push({ role: 'user', content: m.content });
  }
  return out;
}

function toAnthropicMessages(history) {
  const out = [];
  let i = 0;
  while (i < history.length) {
    const m = history[i];
    if (m.role === 'tool') {
      const blocks = [];
      while (i < history.length && history[i].role === 'tool') {
        const r = history[i];
        const block = { type: 'tool_result', tool_use_id: r.toolCallId, content: r.content };
        if (r.isError) block.is_error = true;
        blocks.push(block);
        i += 1;
      }
      const prev = out[out.length - 1];
      if (prev && prev.role === 'user') {
        if (Array.isArray(prev.content)) prev.content.push(...blocks);
        else prev.content += '\n\n' + blocks.map((b) => b.content).join('\n');
      } else {
        out.push({ role: 'user', content: blocks });
      }
      continue;
    }
    if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const call of m.toolCalls) {
        blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.args || {} });
      }
      const prev = out[out.length - 1];
      if (prev && prev.role === 'assistant') prev.content.push(...blocks);
      else out.push({ role: 'assistant', content: blocks });
      i += 1;
      continue;
    }
    const prev = out[out.length - 1];
    if (prev && prev.role === 'user') {
      if (Array.isArray(prev.content)) prev.content.push({ type: 'text', text: m.content });
      else prev.content += '\n\n' + m.content;
    } else {
      out.push({ role: 'user', content: m.content });
    }
    i += 1;
  }
  if (out.length && out[0].role === 'assistant') {
    out.unshift({ role: 'user', content: '继续。' });
  }
  return out;
}

function openAITools(tools = []) {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description || '',
      parameters: tool.inputSchema || { type: 'object', properties: {} },
    },
  }));
}

function anthropicTools(tools = []) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description || '',
    input_schema: tool.inputSchema || { type: 'object', properties: {} },
  }));
}

/**
 * 统一对话入口：自动适配 OpenAI Chat Completions 与 Anthropic Messages。
 * 支持工具调用（agent loop）与内部 tool 消息格式。
 */
export async function chat(messages, opts = {}) {
  const llm = pickLLM(opts.config || {});
  if (!llm.baseUrl) throw new Error('未配置大模型接口地址');
  if (!llm.model) throw new Error('未配置模型名称');

  const started = Date.now();
  const history = sanitizeHistory(messages);
  if (!history.length) throw new Error('消息不能为空');

  const tools = Array.isArray(opts.tools) ? opts.tools : [];
  const url = endpointFor(llm);
  const headers = { 'content-type': 'application/json' };
  let body;

  if (llm.protocol === 'anthropic') {
    if (llm.apiKey) headers['x-api-key'] = llm.apiKey;
    headers['anthropic-version'] = llm.apiVersion;
    body = {
      model: llm.model,
      max_tokens: Math.max(64, Math.min(Number(opts.maxTokens) || llm.maxTokens, 1000000)),
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : llm.temperature,
      messages: toAnthropicMessages(history),
    };
    if (opts.system) body.system = opts.system;
    if (tools.length) body.tools = anthropicTools(tools);
  } else {
    if (llm.apiKey) headers.authorization = 'Bearer ' + llm.apiKey;
    body = {
      model: llm.model,
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : llm.temperature,
      max_tokens: Math.max(64, Math.min(Number(opts.maxTokens) || llm.maxTokens, 1000000)),
      messages: toOpenAIMessages(history, opts.system),
    };
    if (tools.length) body.tools = openAITools(tools);
  }

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Number(opts.timeout) || 60000),
    });
  } catch (err) {
    throw new Error(describeFetchError(err, url));
  }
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
  const toolCalls = [];
  let finishReason = null;

  if (llm.protocol === 'anthropic') {
    for (const block of data.content || []) {
      if (!block) continue;
      if (block.type === 'text') content += (content ? '\n' : '') + (block.text || '');
      if (block.type === 'tool_use') {
        toolCalls.push({
          id: String(block.id || `tool_${randomUUID().slice(0, 8)}`),
          name: String(block.name || ''),
          args: block.input && typeof block.input === 'object' ? block.input : {},
        });
      }
    }
    finishReason = data.stop_reason || null;
  } else {
    const message = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
    const raw = message.content;
    content = Array.isArray(raw) ? raw.map((part) => part.text || '').join('') : String(raw || '');
    for (const call of message.tool_calls || []) {
      let args = {};
      try {
        const parsed = JSON.parse(call.function?.arguments || '{}');
        args = parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        args = {};
      }
      toolCalls.push({
        id: String(call.id || `call_${randomUUID().slice(0, 8)}`),
        name: String(call.function?.name || ''),
        args,
      });
    }
    finishReason = data.choices && data.choices[0] ? data.choices[0].finish_reason || null : null;
  }

  content = content.trim();
  if (!content && !toolCalls.length) throw new Error('大模型响应为空');

  return {
    text: content,
    toolCalls,
    finishReason,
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
