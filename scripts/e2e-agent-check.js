/**
 * Agent Loop 端到端自检：
 * 启动临时数据目录的 MockBridge 实例 + 模拟大模型，走真实 HTTP 会话，
 * 验证工具调用、资源创建、traceId 调用链与日志持久化（含重启后读取）。
 *   node scripts/e2e-agent-check.js
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 8899;
const BASE = `http://127.0.0.1:${PORT}`;
const TRACE = 'tr_e2e_agent_' + Math.random().toString(36).slice(2, 8);
const suffix = Math.random().toString(36).slice(2, 6);
const API_PATH = `/e2e-agent-${suffix}`;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockbridge-e2e-'));
let child = null;
let serverLog = '';

const toolArgs = {
  name: `E2E Agent ${suffix}`,
  path: API_PATH,
  method: 'GET',
  description: 'E2E Agent Loop 创建',
  prompt: '生成 3 条设备数据，字段：deviceNo,name,status,workshop,onlineAt',
  toolName: `list_e2e_agent_${suffix}`,
  wrapper: 'standard',
};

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
    res.setHeader('content-type', 'application/json');
    const hasToolResult = (body.messages || []).some((m) => m.role === 'tool');
    if (!hasToolResult) {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [
                  {
                    id: 'call_e2e',
                    type: 'function',
                    function: { name: 'platform_create_api', arguments: JSON.stringify(toolArgs) },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        })
      );
    } else {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: { role: 'assistant', content: `E2E Agent Loop 完成：${API_PATH}` },
              finish_reason: 'stop',
            },
          ],
        })
      );
    }
  });
});

function startServer() {
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, MOCKBRIDGE_PORT: String(PORT), MOCKBRIDGE_DATA_DIR: tempDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => {
    serverLog += d.toString();
  });
  child.stderr.on('data', (d) => {
    serverLog += d.toString();
  });
}

async function waitHealth() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('临时服务启动超时\n' + serverLog.slice(-1000));
}

async function stopServer() {
  if (!child) return;
  const proc = child;
  child = null;
  await new Promise((resolve) => {
    proc.once('exit', resolve);
    proc.kill();
    setTimeout(resolve, 3000);
  });
}

async function api(pathname, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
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
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockBase = `http://127.0.0.1:${mock.address().port}`;

  startServer();
  await waitHealth();
  console.log('✓ 临时实例已启动:', BASE);

  await api('/platform/v1/settings', {
    method: 'PUT',
    body: {
      llm: {
        protocol: 'openai',
        baseUrl: mockBase + '/v1',
        model: 'mock-openai',
        apiKey: 'test-key',
        maxTokens: 1024,
      },
    },
  });
  const skills = await api('/platform/v1/skills');
  const skill = skills.find((s) => s.key === 'mock-api');
  const session = await api('/platform/v1/studio/sessions', {
    method: 'POST',
    body: { skillId: skill.id, title: 'E2E Agent Loop' },
  });

  const updated = await api(`/platform/v1/studio/sessions/${session.id}/messages`, {
    method: 'POST',
    headers: { 'x-trace-id': TRACE },
    body: { content: '生成一个设备列表接口，包含设备编号、名称、状态、所属车间、上线时间，3 条数据' },
  });
  const assistant = [...updated.messages].reverse().find((m) => m.role === 'assistant');
  console.log('✓ 会话来源:', assistant.source, '| 步骤:', assistant.steps?.length, '| 工具:', assistant.meta?.toolCalls);
  console.log('  回复:', assistant.content);
  console.log('  资源:', updated.resources.map((r) => `${r.type}:${r.name}(${r.id})`).join(', '));

  await new Promise((resolve) => setTimeout(resolve, 300));
  const trace = await api(`/platform/v1/traces/${TRACE}`);
  const kinds = trace.logs.map((log) => log.kind);
  const agentLog = trace.logs.find((log) => log.kind === 'agent');
  const platformCreate = trace.logs.find(
    (log) => log.kind === 'platform' && log.method === 'POST' && String(log.path).includes('/apis')
  );
  console.log('✓ trace 链路:', trace.count, '条 |', kinds.join(', '));
  console.log('  agent 工具:', agentLog?.toolName, '| 平台创建日志:', Boolean(platformCreate));

  const checks = [
    ['来源为 agent', assistant.source === 'agent'],
    ['至少 2 步', (assistant.steps?.length || 0) >= 2],
    ['创建 1 个资源', updated.resources.length === 1],
    ['会话返回 traceId', assistant.traceId === TRACE],
    ['trace 含 agent 日志', Boolean(agentLog)],
    ['trace 含平台创建日志', Boolean(platformCreate)],
    ['agent 日志含入参', agentLog?.request?.arguments?.name === toolArgs.name],
    ['agent 日志含出参', Boolean(agentLog?.response?.id)],
  ];
  for (const [name, ok] of checks) console.log(ok ? '✓' : '✗', name);
  if (!checks.every(([, ok]) => ok)) process.exitCode = 1;

  await stopServer();
  console.log('✓ 临时实例已停止');

  startServer();
  await waitHealth();
  const traceAfterRestart = await api(`/platform/v1/traces/${TRACE}`);
  console.log('✓ 重启后 trace 仍可读取:', traceAfterRestart.count, '条');
  if (traceAfterRestart.count !== trace.count) process.exitCode = 1;
} catch (err) {
  console.error('✗ E2E Agent Loop 自检失败:', err.message);
  console.error(serverLog.slice(-2000));
  process.exitCode = 1;
} finally {
  await stopServer();
  mock.close();
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}