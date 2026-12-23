import { resolvePlatformToken } from './resolve-token.js';
/**
 * 平台日志能力检查：通过平台能力 MCP 查询统计、日志列表、trace 链路与单条详情。
 *   node scripts/log-check.js
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.argv[2] || 'http://127.0.0.1:28790/mcp/platform');
const token = await resolvePlatformToken(process.argv[3]);
const transport = new StreamableHTTPClientTransport(url, {
  requestInit: { headers: { Authorization: 'Bearer ' + token } },
});
const client = new Client({ name: 'log-check', version: '1.0.0' });
const textOf = (result) => (result.content || []).map((c) => c.text || '').join('\n');

try {
  await client.connect(transport);
  console.log('✓ 已连接平台 MCP');

  const stats = JSON.parse(textOf(await client.callTool({ name: 'platform_log_stats', arguments: {} })));
  console.log('✓ 日志统计:', stats.total, '条 | 24h', stats.last24h, '| 错误', stats.errors24h, '| trace', stats.traceCount);

  const logs = JSON.parse(textOf(await client.callTool({ name: 'platform_list_logs', arguments: { limit: 5 } })));
  console.log('✓ 日志列表:', logs.length, '条');
  for (const log of logs) {
    console.log(`  - ${log.kind} ${log.toolName || `${log.method} ${log.path}`} → ${log.status} (${log.traceId || 'no-trace'})`);
  }

  const withTrace = logs.find((log) => log.traceId);
  if (withTrace) {
    const trace = JSON.parse(textOf(await client.callTool({ name: 'platform_get_trace', arguments: { traceId: withTrace.traceId } })));
    console.log('✓ trace 链路:', trace.traceId, '→', trace.count, '条');
    const detail = JSON.parse(textOf(await client.callTool({ name: 'platform_get_log', arguments: { id: withTrace.id } })));
    console.log('✓ 单条详情:', detail.kind, '| 入参字段', Object.keys(detail.request || {}).join(','), '| 出参字段', Object.keys(detail.response || {}).join(','));
  } else {
    console.log('! 当前没有带 traceId 的日志');
    process.exitCode = 1;
  }
} catch (err) {
  console.error('✗ 日志能力检查失败:', err.message);
  process.exitCode = 1;
} finally {
  try {
    await client.close();
  } catch {
    /* ignore */
  }
}