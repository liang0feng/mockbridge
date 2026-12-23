import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { all, find, addLog } from './store.js';
import { runAuth } from './auth.js';
import { executeApi, extractPathParams } from './executor.js';
import { handlePlatformMcp } from './platform-mcp.js';
import {
  buildPlatformEndpointTools,
  executePlatformEndpoint,
} from './platform-endpoint-mcp.js';
import { logCall } from './platform/logging/index.js';

function typeOf(value) {
  if (value === null) return { type: 'string', nullable: true };
  if (Array.isArray(value)) return { type: 'array', items: { type: 'string' } };
  if (typeof value === 'number') return Number.isInteger(value) ? { type: 'integer' } : { type: 'number' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  if (typeof value === 'object') return { type: 'object' };
  return { type: 'string' };
}

function sanitizeToolName(raw, fallback) {
  let name = String(raw || '')
    .trim()
    .replace(/[\s./]+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!name) name = fallback;
  if (/^[0-9]/.test(name)) name = 'tool_' + name;
  return name.slice(0, 64);
}

export function inferInputSchema(api) {
  if (api.mcpInputSchema && typeof api.mcpInputSchema === 'object' && api.mcpInputSchema.type) {
    return api.mcpInputSchema;
  }

  const pathParams = extractPathParams(api.path);
  if (pathParams.length) {
    const properties = {};
    pathParams.forEach((k) => {
      properties[k] = { type: 'string', description: `路径参数 ${k}` };
    });
    return { type: 'object', properties, required: pathParams };
  }

  if (api.type === 'script') {
    return { type: 'object', properties: {}, additionalProperties: true };
  }

  const dataset = (api.mock && Array.isArray(api.mock.dataset) && api.mock.dataset) || [];
  const sample = dataset[0] || {};
  const keys = Object.keys(sample);
  if (!keys.length) {
    return { type: 'object', properties: {}, additionalProperties: true };
  }

  const properties = {};
  for (const key of keys) {
    properties[key] = typeOf(sample[key]);
  }
  const isRead = ['GET', 'HEAD', 'ANY'].includes(String(api.method).toUpperCase());
  if (isRead) {
    if (!properties.page) properties.page = { type: 'integer', description: '页码，从 1 开始', minimum: 1 };
    if (!properties.size) properties.size = { type: 'integer', description: '每页返回条数', minimum: 1, maximum: 200 };
    if (!properties.keyword) properties.keyword = { type: 'string', description: '关键字模糊搜索' };
  }
  return { type: 'object', properties };
}

export function buildMcpTools(serverRec) {
  const used = new Set();
  const apiIds = Array.isArray(serverRec.apiIds) ? serverRec.apiIds : [];
  const tools = [];

  for (const id of apiIds) {
    const api = find('apis', id);
    if (!api || api.enabled === false) continue;
    let name = sanitizeToolName(api.toolName || api.name, api.id);
    if (used.has(name)) {
      let i = 2;
      while (used.has(`${name}_${i}`)) i += 1;
      name = `${name}_${i}`;
    }
    used.add(name);
    tools.push({
      name,
      description: api.toolDescription || api.description || api.name,
      inputSchema: inferInputSchema(api),
      apiId: api.id,
      method: api.method,
      path: api.path,
      type: api.type,
    });
  }
  for (const tool of buildPlatformEndpointTools(serverRec.platformEndpointIds)) {
    let name = tool.name;
    if (used.has(name)) {
      let i = 2;
      while (used.has(`${name}_${i}`)) i += 1;
      name = `${name}_${i}`;
    }
    used.add(name);
    tools.push({ ...tool, name });
  }
  return tools;
}

function mapToolArgs(api, args = {}) {
  const pathKeys = extractPathParams(api.path);
  const params = {};
  const rest = { ...(args || {}) };
  for (const key of pathKeys) {
    if (rest[key] !== undefined) {
      params[key] = rest[key];
      delete rest[key];
    }
  }
  const isRead = ['GET', 'DELETE', 'HEAD'].includes(String(api.method).toUpperCase());
  if (isRead) {
    const query = { ...rest };
    if (query.page !== undefined && query.__page === undefined) {
      query.__page = query.page;
      delete query.page;
    }
    if (query.size !== undefined && query.__size === undefined) {
      query.__size = query.size;
      delete query.size;
    }
    return { params, query, body: undefined };
  }
  return { params, query: {}, body: Object.keys(rest).length ? rest : undefined };
}

function createMcpServer(serverRec, authInfo, traceId = null) {
  const srv = new Server(
    { name: serverRec.name, version: '1.0.0' },
    {
      capabilities: { tools: {} },
      instructions: serverRec.description || 'MockBridge MCP Server',
    }
  );

  const tools = buildMcpTools(serverRec);
  const byName = new Map(tools.map((t) => [t.name, t]));

  srv.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    })),
  }));

  srv.setRequestHandler(CallToolRequestSchema, async (request) => {
    const toolName = request.params.name;
    const args = request.params.arguments || {};
    const tool = byName.get(toolName);
    if (!tool) {
      logCall({
        kind: 'mcp',
        traceId,
        mcpServer: serverRec.name,
        toolName,
        status: 404,
        request: { arguments: args },
        response: { error: '未知工具' },
        note: '未知工具',
      });
      return {
        content: [{ type: 'text', text: `未知工具: ${toolName}` }],
        isError: true,
      };
    }
    const started = Date.now();
    let api = null;
    try {
      let result;
      if (tool.kind === 'platform-endpoint') {
        result = await executePlatformEndpoint(tool, args);
      } else {
        api = find('apis', tool.apiId);
        if (!api) throw new Error('API 不存在或已删除');
        const mapped = mapToolArgs(api, args);
        result = await executeApi(
          api,
          { ...mapped, headers: {}, method: api.method, path: api.path },
          { internal: true, traceId, entry: 'mcp' }
        );
      }
      addLog({
        kind: 'mcp',
        traceId,
        apiId: api?.id,
        apiName: api?.name,
        mcpServer: serverRec.name,
        toolName,
        status: result.status,
        duration: Date.now() - started,
        subject: authInfo && authInfo.subject,
        request: { arguments: args },
        response: {
          status: result.status,
          body: result.body,
          upstreamStatus: result.upstreamStatus,
        },
        upstreamLogs: result.logs,
      });
      return {
        content: [
          {
            type: 'text',
            text:
              typeof result.body === 'string'
                ? result.body
                : JSON.stringify(result.body, null, 2),
          },
        ],
        isError: result.status >= 400,
      };
    } catch (err) {
      addLog({
        kind: 'mcp',
        traceId,
        apiId: api?.id,
        apiName: api?.name,
        mcpServer: serverRec.name,
        toolName,
        status: 500,
        duration: Date.now() - started,
        subject: authInfo && authInfo.subject,
        request: { arguments: args },
        response: { error: err.message },
        note: err.message,
      });
      return {
        content: [{ type: 'text', text: '工具执行失败: ' + err.message }],
        isError: true,
      };
    }
  });

  return srv;
}

/**
 * 处理 /mcp/:slug 的 Streamable HTTP 请求（无状态模式）。
 */
export async function handleMcpHttp(req, res, slug) {
  if (slug === 'platform') {
    return handlePlatformMcp(req, res);
  }

  const traceId = req.traceId || null;
  const serverRec = all('mcpServers').find((s) => s.slug === slug);

  const jsonRpcError = (status, message) => {
    if (res.headersSent) return;
    res.status(status).json({
      jsonrpc: '2.0',
      error: { code: -32001, message },
      id: null,
    });
  };

  if (!serverRec) return jsonRpcError(404, `MCP Server 不存在: ${slug}`);
  if (serverRec.enabled === false) return jsonRpcError(503, 'MCP Server 已停用');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return jsonRpcError(405, '无状态 MCP 端点仅支持 POST（Streamable HTTP）');
  }

  let auth = { ok: true, identity: { subject: 'anonymous', type: 'none' } };
  if (serverRec.authPluginId) {
    const plugin = find('authPlugins', serverRec.authPluginId);
    auth = await runAuth(plugin, {
      headers: req.headers,
      query: req.query || {},
      body: req.body,
      method: req.method,
      path: '/mcp/' + slug,
      server: serverRec,
      config: serverRec.authConfig || {},
    });
  }

  if (!auth.ok) {
    addLog({
      kind: 'mcp',
      traceId,
      mcpServer: serverRec.name,
      status: auth.status || 401,
      request: { query: req.query || {}, body: req.body },
      response: { error: auth.message || 'MCP 认证失败' },
      note: 'MCP 认证未通过: ' + (auth.message || ''),
    });
    if ((auth.status || 401) === 401) res.setHeader('WWW-Authenticate', 'Bearer');
    return jsonRpcError(auth.status || 401, auth.message || 'MCP 认证失败');
  }

  const srv = createMcpServer(serverRec, auth.identity, traceId);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await srv.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'MCP 内部错误: ' + err.message },
        id: null,
      });
    }
  } finally {
    res.on('close', () => {
      transport.close().catch(() => {});
      srv.close().catch(() => {});
    });
  }
}

/**
 * 使用官方 Client 走真实 HTTP 链路做连通性测试。
 */
export async function testMcpServer(serverRec, { headers = {}, toolName, args } = {}) {
  const port = process.env.MOCKBRIDGE_PORT || 28790;
  const url = new URL(`http://127.0.0.1:${port}/mcp/${serverRec.slug}`);
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers },
  });
  const client = new Client({ name: 'mockbridge-checker', version: '1.0.0' });

  try {
    await client.connect(transport);
    const list = await client.listTools();
    let callResult = null;
    if (toolName) {
      callResult = await client.callTool({ name: toolName, arguments: args || {} });
    }
    return {
      ok: true,
      tools: (list.tools || []).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
      callResult,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    try {
      await client.close();
    } catch {
      /* ignore */
    }
  }
}
