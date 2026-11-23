import { resolvePlatformToken } from './resolve-token.js';
/**
 * 平台能力 MCP 检查：通过官方 MCP Client 生成 API 与 MCP Server。
 *   node scripts/platform-check.js
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.argv[2] || 'http://127.0.0.1:8790/mcp/platform');
const token = await resolvePlatformToken(process.argv[3]);

const transport = new StreamableHTTPClientTransport(url, {
  requestInit: { headers: { Authorization: 'Bearer ' + token } },
});
const client = new Client({ name: 'platform-check', version: '1.0.0' });

const textOf = (result) => (result.content || []).map((c) => c.text || '').join('\n');

try {
  await client.connect(transport);
  console.log('✓ 已连接平台 MCP:', url.href);

  const { tools } = await client.listTools();
  console.log('✓ 平台工具数量:', tools.length);

  const created = await client.callTool({
    name: 'platform_create_api',
    arguments: {
      name: '发票列表（MCP 验证）',
      path: '/verify-invoices',
      method: 'GET',
      description: '由平台能力 MCP 创建',
      prompt: '生成 5 条发票数据，字段：invoiceNo,customer,amount,status,issuedAt',
      count: 5,
      toolName: 'list_verify_invoices',
      wrapper: 'standard',
    },
  });
  const api = JSON.parse(textOf(created));
  console.log('✓ 创建 API:', api.id, api.path, 'records =', api.generatedRecords);

  const tested = await client.callTool({
    name: 'platform_test_api',
    arguments: { id: api.id, query: { __size: 2 } },
  });
  console.log('✓ 测试 API:', textOf(tested).slice(0, 260));

  const mcp = await client.callTool({
    name: 'platform_create_mcp_server',
    arguments: {
      name: '财务验证 MCP',
      slug: 'verify-finance',
      description: '由平台能力 MCP 创建',
      apiIds: [api.id],
      authPluginId: 'auth_mcp_token',
      authConfig: { token: 'mcp-demo-token' },
    },
  });
  const server = JSON.parse(textOf(mcp));
  console.log('✓ 创建 MCP Server:', server.slug, server.endpoint);

  const spec = await client.callTool({ name: 'platform_get_spec', arguments: {} });
  const specObj = JSON.parse(textOf(spec));
  console.log('✓ 读取规范: version =', specObj.platformApiVersion, '| tools =', specObj.mcp.tools.length);
} catch (err) {
  console.error('✗ 平台 MCP 检查失败:', err.message);
  process.exitCode = 1;
} finally {
  try {
    await client.close();
  } catch {
    /* ignore */
  }
}