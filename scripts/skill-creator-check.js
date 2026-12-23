/**
 * 技能生成器自检：模拟模型先读取平台规范，再创建并修改一个技能，最后清理。
 *   node scripts/skill-creator-check.js
 */
import http from 'node:http';
import { runAgentLoop } from '../server/studio.js';

const API_BASE = 'http://127.0.0.1:28790/platform/v1';
const suffix = Math.random().toString(36).slice(2, 6);
const skillName = `OpenClaw 转 Mock ${suffix}`;
const created = { id: null, versions: 0 };
let stage = 0;

function toolMessage(content) {
  return { role: 'tool', toolCallId: 'call_' + stage, name: 'tool', content: JSON.stringify(content) };
}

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
    stage += 1;
    res.setHeader('content-type', 'application/json');

    const result = (name, args) => ({
      choices: [
        {
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              { id: `call_${stage}`, type: 'function', function: { name, arguments: JSON.stringify(args) } },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    });

    if (stage === 1) {
      res.end(JSON.stringify(result('platform_get_spec', {})));
      return;
    }

    if (stage === 2) {
      res.end(
        JSON.stringify(
          result('platform_create_skill', {
            name: skillName,
            description: '把 OpenClaw 描述转换为 Mock API（自检生成）',
            content: `你是 OpenClaw 转 Mock 技能，运行在 Agent Loop 工具调用模式。
可用工具：platform_create_api、platform_test_api。
步骤：读取用户描述，设计 path 与 mockData，调用 platform_create_api，可选 platform_test_api 验证，最后总结接口地址。
约束：不要输出 JSON 动作，不要编造 id。`,
            tags: ['自检', '技能生成'],
            preset: false,
          })
        )
      );
      return;
    }

    if (stage === 3) {
      const tools = (body.messages || []).filter((m) => m.role === 'tool');
      let id = null;
      for (const m of tools) {
        try {
          const parsed = JSON.parse(m.content);
          if (parsed && parsed.id) id = parsed.id;
        } catch {
          /* ignore */
        }
      }
      created.id = id;
      if (!id) {
        res.end(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: '未拿到技能 id' }, finish_reason: 'stop' }],
          })
        );
        return;
      }
      res.end(
        JSON.stringify(
          result('platform_update_skill', {
            id,
            content: `你是 OpenClaw 转 Mock 技能（v2），运行在 Agent Loop 工具调用模式。
可用工具：platform_get_spec、platform_create_api、platform_test_api。
步骤：先读取规范，再设计 path 与 mockData，调用 platform_create_api，可选测试，最后总结。
约束：不要删除资源，不要输出 JSON 计划。`,
            note: '自检：提升为规范感知版本',
            preset: true,
          })
        )
      );
      return;
    }

    res.end(
      JSON.stringify({
        choices: [
          {
            message: { role: 'assistant', content: `技能已创建并更新：${skillName}（v2）` },
            finish_reason: 'stop',
          },
        ],
      })
    );
  });
});

await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
const mockBase = `http://127.0.0.1:${mock.address().port}`;

async function api(pathname, options = {}) {
  const res = await fetch(API_BASE + pathname, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
  return data;
}

try {
  const session = {
    id: 'test-skill-creator',
    skillKey: 'skill-creator',
    skillName: '技能生成器',
    skillVersion: 1,
    skillContent: '根据需求创建或修改技能。',
    resources: [],
  };

  const run = await runAgentLoop({
    session,
    messages: [{ role: 'user', content: '创建一个把 OpenClaw 描述转换成 Mock API 的技能' }],
    config: { protocol: 'openai', baseUrl: mockBase + '/v1', model: 'mock-openai', apiKey: 'test-key' },
    traceId: 'tr_skill_creator_check',
    noPersistLogs: true,
  });

  console.log('✓ Agent Loop:', run.steps.length, '步 |', run.meta.toolCalls, '次工具 |', run.finalText);

  const skill = created.id ? await api(`/skills/${created.id}`) : null;
  console.log('✓ 创建技能:', skill?.name, '| 当前版本', skill?.activeVersion, '| 版本数', skill?.versions?.length);
  const checks = [
    ['调用 platform_get_spec', run.steps.some((s) => s.calls?.some((c) => c.name === 'platform_get_spec'))],
    ['调用 platform_create_skill', run.steps.some((s) => s.calls?.some((c) => c.name === 'platform_create_skill'))],
    ['调用 platform_update_skill', run.steps.some((s) => s.calls?.some((c) => c.name === 'platform_update_skill'))],
    ['技能已创建', Boolean(skill)],
    ['生成了 2 个版本', skill?.versions?.length === 2],
    ['当前版本为 v2', skill?.activeVersion === 2],
    ['v2 标记预置', Boolean(skill?.versions?.find((v) => v.version === 2)?.preset)],
    ['内容为 Agent Loop 格式', /Agent Loop/.test(skill?.versions?.find((v) => v.version === 2)?.content || '')],
  ];
  for (const [name, ok] of checks) console.log(ok ? '✓' : '✗', name);
  if (!checks.every(([, ok]) => ok)) process.exitCode = 1;
} catch (err) {
  console.error('✗ 技能生成器自检失败:', err.message);
  process.exitCode = 1;
} finally {
  if (created.id) {
    await api(`/skills/${created.id}`, { method: 'DELETE' }).catch(() => {});
    console.log('✓ 已清理技能:', created.id);
  }
  mock.close();
}