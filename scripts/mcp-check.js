/**
 * MCP 连通性检查脚本：
 *   node scripts/mcp-check.js [url] [token]
 * 默认连接 http://127.0.0.1:28790/mcp/user-center（Bearer mcp-demo-token）
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.argv[2] || 'http://127.0.0.1:28790/mcp/user-center');
const token = process.argv[3] || 'mcp-demo-token';

const transport = new StreamableHTTPClientTransport(url, {
  requestInit: { headers: token ? { Authorization: 'Bearer ' + token } : {} },
});
const client = new Client({ name: 'mockbridge-cli-check', version: '1.0.0' });

try {
  await client.connect(transport);
  console.log('✓ 已连接:', url.href);

  const { tools } = await client.listTools();
  console.log('✓ 工具数量:', tools.length);
  for (const t of tools) {
    console.log('  -', t.name, '|', t.description);
  }

  if (tools.length) {
    const first = tools[0];
    const args = first.name === 'get_user' ? { id: 1 } : {};
    const result = await client.callTool({ name: first.name, arguments: args });
    console.log('✓ 调用工具:', first.name, JSON.stringify(args));
    console.log(result.content.map((c) => c.text).join('\n').slice(0, 800));
  }
} catch (err) {
  console.error('✗ MCP 检查失败:', err.message);
  process.exitCode = 1;
} finally {
  try {
    await client.close();
  } catch {
    /* ignore */
  }
}