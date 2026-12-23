import { resolvePlatformToken } from './resolve-token.js';
/**
 * 平台技能检查：通过平台能力 MCP 调用 platform_run_skill 生成资源，并清理本次产物。
 *   node scripts/skill-check.js
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MCP_URL = process.argv[2] || 'http://127.0.0.1:28790/mcp/platform';
const TOKEN = await resolvePlatformToken(process.argv[3]);
const SKILL = process.argv[4] || 'mock-api';
const API_BASE = 'http://127.0.0.1:28790/platform/v1';

const PROMPTS = {
  'mock-api': '生成一个设备列表接口，包含设备编号、名称、状态、所属车间、上线时间，8 条数据',
  'script-api': '生成一个设备健康检查脚本 API，接收设备编号，返回状态、检查时间和示例诊断信息',
  'full-demo': '生成一个设备巡检 Demo，包含设备列表接口、MCP Server 和接入文档',
  'mcp-server': '把最近的接口开放成一个 Agent 可以调用的 MCP Server',
  connector: '生成一个天气查询连接器，需要先取 token',
  'auth-plugin': '生成一个 API Key 认证插件',
};

async function del(path) {
  await fetch(API_BASE + path, { method: 'DELETE' });
}

const RESOURCE_PATH = {
  api: '/apis/',
  connector: '/connectors/',
  'auth-plugin': '/auth-plugins/',
  'mcp-server': '/mcp-servers/',
  doc: '/docs/',
};

const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
  requestInit: { headers: { Authorization: 'Bearer ' + TOKEN } },
});
const client = new Client({ name: 'skill-check', version: '1.0.0' });
const textOf = (result) => (result.content || []).map((c) => c.text || '').join('\n');

try {
  await client.connect(transport);
  console.log('✓ 已连接平台 MCP');

  const { tools } = await client.listTools();
  console.log('✓ 平台工具数量:', tools.length, '| platform_run_skill:', tools.some((t) => t.name === 'platform_run_skill'));

  const skills = JSON.parse(textOf(await client.callTool({ name: 'platform_list_skills', arguments: {} })));
  console.log('✓ 技能数量:', skills.length);
  for (const s of skills) {
    console.log(`  - ${s.key} · ${s.name} · v${s.activeVersion}${s.builtin ? ' · 内置' : ''}`);
  }

  const created = JSON.parse(
    textOf(
      await client.callTool({
        name: 'platform_run_skill',
        arguments: {
          skillKey: SKILL,
          title: `Skill Check · ${SKILL}`,
          prompt: PROMPTS[SKILL] || PROMPTS['mock-api'],
        },
      })
    )
  );
  console.log('✓ 技能会话:', created.sessionId, '| 来源:', created.source);
  console.log('  回复:', created.reply);
  console.log('  资源:', (created.resources || []).map((r) => `${r.type}:${r.name}(${r.id})`).join(', ') || '无');

  for (const resource of created.resources || []) {
    const prefix = RESOURCE_PATH[resource.type];
    if (!prefix) continue;
    await del(prefix + encodeURIComponent(resource.id));
    console.log('✓ 已清理', resource.type + ':', resource.id);
  }
  await del('/studio/sessions/' + encodeURIComponent(created.sessionId));
  console.log('✓ 已清理会话:', created.sessionId);
} catch (err) {
  console.error('✗ 技能检查失败:', err.message);
  process.exitCode = 1;
} finally {
  try {
    await client.close();
  } catch {
    /* ignore */
  }
}
