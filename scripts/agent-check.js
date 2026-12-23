/**
 * Agent Loop 自检：本地模拟 OpenAI / Anthropic 的工具调用，验证多步循环与平台资源创建。
 *   node scripts/agent-check.js
 * 会创建 2 个测试 API，完成后自动清理。
 */
import http from 'node:http';
import { runAgentLoop } from '../server/studio.js';

const API_BASE = 'http://127.0.0.1:28790/platform/v1';
const suffix = Math.random().toString(36).slice(2, 6);
const argsByMode = {
  openai: {
    name: `Agent Loop OpenAI ${suffix}`,
    path: `/agent-openai-${suffix}`,
    method: 'GET',
    description: '由 Agent Loop 自检创建（OpenAI 工具调用）',
    prompt: '生成 3 条设备数据，字段：deviceNo,name,status,workshop,onlineAt',
    toolName: `list_agent_openai_${suffix}`,
    wrapper: 'standard',
  },
  anthropic: {
    name: `Agent Loop Anthropic ${suffix}`,
    path: `/agent-anthropic-${suffix}`,
    method: 'GET',
    description: '由 Agent Loop 自检创建（Anthropic 工具调用）',
    prompt: '生成 3 条发票数据，字段：invoiceNo,customer,amount,status,issuedAt',
    toolName: `list_agent_anthropic_${suffix}`,
    wrapper: 'standard',
  },
  plan: {
    name: `Agent Loop JSON 计划 ${suffix}`,
    path: `/agent-plan-${suffix}`,
    method: 'GET',
    description: '由 Agent Loop 自检创建（JSON 计划回退）',
    prompt: '生成 3 条用户数据，字段：id,name,email,department',
    toolName: `list_agent_plan_${suffix}`,
    wrapper: 'standard',
  },
};

const counters = { openai: 0, anthropic: 0, plan: 0 };
const seen = [];

const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
  });
  req.on('end', () => {
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      /* ignore */
    }
    const mode = req.url.includes('/plan') ? 'plan' : req.url.endsWith('/messages') ? 'anthropic' : 'openai';
    counters[mode] += 1;
    const args = argsByMode[mode];
    seen.push({ mode, headers: req.headers, body, call: counters[mode] });
    res.setHeader('content-type', 'application/json');

    if (mode === 'plan') {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  reply: 'JSON 计划执行完成',
                  actions: [{ type: 'create_api', ...args }],
                }),
              },
              finish_reason: 'stop',
            },
          ],
        })
      );
      return;
    }

    if (mode === 'anthropic') {
      if (counters[mode] === 1) {
        res.end(
          JSON.stringify({
            content: [{ type: 'tool_use', id: `tool_${mode}`, name: 'platform_create_api', input: args }],
            stop_reason: 'tool_use',
            usage: { input_tokens: 1, output_tokens: 1 },
          })
        );
      } else {
        res.end(
          JSON.stringify({
            content: [{ type: 'text', text: `Anthropic Agent Loop 完成：${args.path}` }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 1, output_tokens: 1 },
          })
        );
      }
      return;
    }

    if (counters[mode] === 1) {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [
                  {
                    id: `call_${mode}`,
                    type: 'function',
                    function: { name: 'platform_create_api', arguments: JSON.stringify(args) },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        })
      );
    } else {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: { role: 'assistant', content: `OpenAI Agent Loop 完成：${args.path}` },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        })
      );
    }
  });
});

await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
const mockBase = `http://127.0.0.1:${mock.address().port}`;

const session = {
  id: 'test-session',
  skillKey: 'mock-api',
  skillName: 'Mock API 生成',
  skillVersion: 1,
  skillContent: '在 Agent Loop 自检中生成一个设备或发票接口。',
  resources: [],
};
const messages = [{ role: 'user', content: '生成一个带示例数据的接口' }];
const created = [];

async function del(path) {
  await fetch(API_BASE + path, { method: 'DELETE' }).catch(() => {});
}

try {
  const openai = await runAgentLoop({
    session,
    messages,
    config: { protocol: 'openai', baseUrl: mockBase + '/v1', model: 'mock-openai', apiKey: 'test-key' },
    traceId: 'tr_agent_openai',
    noPersistLogs: true,
  });
  console.log('✓ OpenAI Agent Loop:', openai.steps.length, '步 |', openai.meta.toolCalls, '次工具 |', openai.results.length, '个资源');
  console.log('  回复:', openai.finalText);
  openai.results.forEach((r) => created.push(r));

  const anthropic = await runAgentLoop({
    session,
    messages,
    config: { protocol: 'anthropic', baseUrl: mockBase, model: 'mock-anthropic', apiKey: 'test-key' },
    traceId: 'tr_agent_anthropic',
    noPersistLogs: true,
  });
  console.log('✓ Anthropic Agent Loop:', anthropic.steps.length, '步 |', anthropic.meta.toolCalls, '次工具 |', anthropic.results.length, '个资源');
  console.log('  回复:', anthropic.finalText);
  anthropic.results.forEach((r) => created.push(r));

  const planFallback = await runAgentLoop({
    session,
    messages,
    config: { protocol: 'openai', baseUrl: mockBase + '/plan-v1', model: 'mock-openai', apiKey: 'test-key' },
    traceId: 'tr_agent_plan',
    noPersistLogs: true,
  });
  console.log('✓ JSON 计划回退:', planFallback.steps.length, '步 |', planFallback.results.length, '个资源');
  console.log('  回复:', planFallback.finalText);
  planFallback.results.forEach((r) => created.push(r));

  const openaiReq = seen.find((s) => s.mode === 'openai');
  const anthropicReq = seen.find((s) => s.mode === 'anthropic');
  const checks = [
    ['OpenAI tools 已发送', openaiReq?.body.tools?.length > 0],
    ['OpenAI Bearer', openaiReq?.headers.authorization === 'Bearer test-key'],
    ['OpenAI 收到 tool 消息后继续', seen.filter((s) => s.mode === 'openai').length === 2],
    ['Anthropic tools 已发送', anthropicReq?.body.tools?.length > 0],
    ['Anthropic x-api-key', anthropicReq?.headers['x-api-key'] === 'test-key'],
    ['Anthropic 收到 tool_result 后继续', seen.filter((s) => s.mode === 'anthropic').length === 2],
    ['OpenAI 创建资源', openai.results.length === 1],
    ['Anthropic 创建资源', anthropic.results.length === 1],
    ['JSON 计划回退创建资源', planFallback.results.length === 1],
  ];
  for (const [name, ok] of checks) console.log(ok ? '✓' : '✗', name);
  if (!checks.every(([, ok]) => ok)) process.exitCode = 1;
} catch (err) {
  console.error('✗ Agent Loop 自检失败:', err.message);
  process.exitCode = 1;
} finally {
  for (const resource of created) {
    if (resource?.id) {
      await del(`/apis/${encodeURIComponent(resource.id)}`);
      console.log('✓ 已清理 API:', resource.id);
    }
  }
  mock.close();
}