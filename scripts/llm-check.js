/**
 * 双协议 LLM 适配自检：本地起一个模拟服务，分别验证 OpenAI 与 Anthropic 请求/响应格式。
 *   node scripts/llm-check.js
 * 不会读取或修改已保存的 API Key（全部通过 config 覆盖）。
 */
import http from 'node:http';
import { chat, testLLM, extractJSON, endpointFor } from '../server/llm.js';

const seen = [];

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    let data = {};
    try {
      data = JSON.parse(body || '{}');
    } catch {
      /* ignore */
    }
    seen.push({ url: req.url, headers: req.headers, body: data });
    res.setHeader('content-type', 'application/json');
    if (req.url.endsWith('/messages')) {
      res.end(
        JSON.stringify({
          content: [{ type: 'text', text: 'ANTHROPIC_OK' }],
          usage: { input_tokens: 1, output_tokens: 1 },
        })
      );
    } else {
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'OPENAI_OK' } }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        })
      );
    }
  });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

try {
  const openai = await chat([{ role: 'user', content: 'ping' }], {
    system: 'system prompt',
    config: { protocol: 'openai', baseUrl: base + '/v1', model: 'mock-openai', apiKey: 'test-key' },
  });
  console.log('✓ OpenAI:', openai.text, '| endpoint:', base + '/v1/chat/completions');

  const anthropic = await chat([{ role: 'user', content: 'ping' }], {
    system: 'system prompt',
    config: { protocol: 'anthropic', baseUrl: base, model: 'mock-anthropic', apiKey: 'test-key' },
  });
  console.log('✓ Anthropic:', anthropic.text, '| endpoint:', endpointFor({ protocol: 'anthropic', baseUrl: base }));

  const test = await testLLM({
    protocol: 'anthropic',
    baseUrl: base,
    model: 'mock-anthropic',
    apiKey: 'test-key',
  });
  console.log('✓ 连通性测试:', test.ok ? 'ok' : 'fail', '|', test.reply || test.error);

  const parsed = extractJSON('```json\n{"reply":"ok","actions":[]}\n```');
  console.log('✓ JSON 提取:', parsed && parsed.reply === 'ok' ? 'ok' : 'fail');

  const openaiReq = seen.find((r) => r.url.endsWith('/chat/completions'));
  const anthropicReq = seen.find((r) => r.url.endsWith('/messages'));
  const checks = [
    ['OpenAI Bearer', openaiReq?.headers.authorization === 'Bearer test-key'],
    ['OpenAI system 消息', openaiReq?.body.messages?.[0]?.role === 'system'],
    ['Anthropic x-api-key', anthropicReq?.headers['x-api-key'] === 'test-key'],
    ['Anthropic version', anthropicReq?.headers['anthropic-version'] === '2023-06-01'],
    ['Anthropic system 字段', anthropicReq?.body.system === 'system prompt'],
    ['Anthropic max_tokens', Number(anthropicReq?.body.max_tokens) > 0],
  ];
  for (const [name, ok] of checks) console.log(ok ? '✓' : '✗', name);

  if (!checks.every(([, ok]) => ok)) process.exitCode = 1;
} catch (err) {
  console.error('✗ LLM 自检失败:', err.message);
  process.exitCode = 1;
} finally {
  server.close();
}