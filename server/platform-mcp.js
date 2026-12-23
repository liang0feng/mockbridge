import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { find, all, addLog } from './store.js';
import { runAuth } from './auth.js';
import { buildPlatformSpec, PLATFORM_MCP_TOOLS } from './platform-spec.js';
import { getTraceId, logCall } from './platform/logging/index.js';
import { publicBaseUrl } from './base-path.js';
import { INTERNAL_AUTH_HEADER, INTERNAL_AUTH_TOKEN } from './internal-auth.js';

const PORT = process.env.MOCKBRIDGE_PORT || 28790;
const PUBLIC_BASE = publicBaseUrl();
const API_BASE = `http://127.0.0.1:${PORT}/platform/v1`;

async function papi(path, { method = 'GET', body } = {}) {
  const traceId = getTraceId();
  const res = await fetch(API_BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      [INTERNAL_AUTH_HEADER]: INTERNAL_AUTH_TOKEN,
      ...(traceId ? { 'x-trace-id': traceId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && (data.message || data.error)) || `HTTP ${res.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return data;
}

function apiPayloadFromExisting(existing, args) {
  const mock = existing.mock ? { ...existing.mock } : null;
  if (mock) {
    if (args.mockData !== undefined) mock.dataset = args.mockData;
    if (args.wrapper !== undefined) mock.wrapper = args.wrapper;
  }
  const script = existing.script
    ? { ...existing.script, config: { ...(existing.script.config || {}) } }
    : { code: '', config: {}, wrapper: 'raw', timeoutMs: 8000 };
  if (args.scriptCode !== undefined) script.code = args.scriptCode;
  if (args.scriptConfig !== undefined) script.config = args.scriptConfig;
  if (args.scriptWrapper !== undefined) script.wrapper = args.scriptWrapper;
  if (args.scriptTimeoutMs !== undefined) script.timeoutMs = args.scriptTimeoutMs;
  const type = ['mock', 'connector', 'script'].includes(args.type) ? args.type : existing.type;
  return {
    name: args.name !== undefined ? args.name : existing.name,
    description: args.description !== undefined ? args.description : existing.description,
    method: args.method !== undefined ? String(args.method).toUpperCase() : existing.method,
    path: args.path !== undefined ? args.path : existing.path,
    type,
    tags: args.tags !== undefined ? args.tags : existing.tags,
    enabled: args.enabled !== undefined ? args.enabled : existing.enabled,
    authPluginId: args.authPluginId !== undefined ? args.authPluginId : existing.authPluginId,
    authConfig: args.authConfig !== undefined ? args.authConfig : existing.authConfig,
    toolName: args.toolName !== undefined ? args.toolName : existing.toolName,
    toolDescription: args.toolDescription !== undefined ? args.toolDescription : existing.toolDescription,
    mcpInputSchema:
      args.mcpInputSchema !== undefined ? args.mcpInputSchema : existing.mcpInputSchema || null,
    mock: type === 'mock' ? mock : null,
    script: type === 'script' ? script : null,
    connectorId:
      args.connectorId !== undefined ? args.connectorId : existing.connectorId || null,
    connectorConfig:
      args.connectorConfig !== undefined ? args.connectorConfig : existing.connectorConfig || {},
  };
}

const handlers = {
  async platform_get_spec() {
    return buildPlatformSpec({ baseUrl: PUBLIC_BASE });
  },

  async platform_list_apis() {
    return papi('/apis');
  },

  async platform_get_api(args) {
    return papi(`/apis/${encodeURIComponent(args.id)}`);
  },

  async platform_create_api(args) {
    const isConnector = args.type === 'connector';
    const isScript = args.type === 'script';
    if (isConnector && !args.connectorId) {
      throw new Error('type=connector 时必须提供 connectorId');
    }
    if (isScript && !String(args.scriptCode || '').trim()) {
      throw new Error('type=script 时必须提供 scriptCode');
    }
    let dataset = Array.isArray(args.mockData) ? args.mockData : [];
    let generated = 0;
    if (!isConnector && !isScript && !dataset.length && args.prompt) {
      const result = await papi('/ai/mock', {
        method: 'POST',
        body: { prompt: args.prompt, count: args.count },
      });
      dataset = result.records || [];
      generated = dataset.length;
    }
    const payload = {
      name: args.name,
      description: args.description || '',
      method: String(args.method || 'GET').toUpperCase(),
      path: args.path,
      type: isConnector ? 'connector' : isScript ? 'script' : 'mock',
      tags: Array.isArray(args.tags) ? args.tags : [],
      enabled: true,
      authPluginId: args.authPluginId || null,
      authConfig: {},
      connectorId: isConnector ? args.connectorId : null,
      connectorConfig: isConnector && args.connectorConfig ? args.connectorConfig : {},
      toolName: args.toolName || '',
      toolDescription: args.toolDescription || '',
      mcpInputSchema: null,
      mock: isConnector || isScript
        ? null
        : {
            dataset,
            wrapper: args.wrapper === 'raw' ? 'raw' : 'standard',
            delay: 0,
            pagination: true,
            idField: 'id',
          },
      script: isScript
        ? {
            code: args.scriptCode,
            config: args.scriptConfig || {},
            wrapper: args.scriptWrapper === 'standard' ? 'standard' : 'raw',
            timeoutMs: Math.max(500, Math.min(Number(args.scriptTimeoutMs) || 8000, 30000)),
          }
        : null,
    };
    const created = await papi('/apis', { method: 'POST', body: payload });
    return {
      ...created,
      gatewayUrl: `${PUBLIC_BASE}/gw${created.path}`,
      generatedRecords: generated,
      mcpHint:
        '需要开放给 Agent 时，调用 platform_create_mcp_server 并把该 id 放进 apiIds。',
    };
  },

  async platform_update_api(args) {
    const existing = await papi(`/apis/${encodeURIComponent(args.id)}`);
    const payload = apiPayloadFromExisting(existing, args);
    return papi(`/apis/${encodeURIComponent(args.id)}`, { method: 'PUT', body: payload });
  },

  async platform_test_api(args) {
    return papi(`/apis/${encodeURIComponent(args.id)}/execute`, {
      method: 'POST',
      body: { query: args.query || {}, body: args.body, withAuth: false },
    });
  },

  async platform_delete_api(args) {
    return papi(`/apis/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
  },

  async platform_list_mcp_servers() {
    return papi('/mcp-servers');
  },

  async platform_create_mcp_server(args) {
    const payload = {
      name: args.name,
      slug: args.slug || '',
      description: args.description || '',
      apiIds: Array.isArray(args.apiIds) ? args.apiIds : [],
      platformEndpointIds: Array.isArray(args.platformEndpointIds) ? args.platformEndpointIds : [],
      authPluginId: args.authPluginId || null,
      authConfig: args.authConfig || {},
      enabled: true,
    };
    const created = await papi('/mcp-servers', { method: 'POST', body: payload });
    return {
      ...created,
      endpoint: `${PUBLIC_BASE}/mcp/${created.slug}`,
      clientConfig: {
        mcpServers: {
          [created.slug]: {
            type: 'http',
            url: `${PUBLIC_BASE}/mcp/${created.slug}`,
            headers: { Authorization: `Bearer ${args.authConfig?.token || 'mcp-demo-token'}` },
          },
        },
      },
    };
  },

  async platform_update_mcp_server(args) {
    const existing = await papi(`/mcp-servers/${encodeURIComponent(args.id)}`);
    const payload = {
      name: args.name !== undefined ? args.name : existing.name,
      slug: existing.slug,
      description: args.description !== undefined ? args.description : existing.description,
      apiIds: args.apiIds !== undefined ? args.apiIds : existing.apiIds,
      platformEndpointIds:
        args.platformEndpointIds !== undefined
          ? args.platformEndpointIds
          : existing.platformEndpointIds,
      authPluginId: args.authPluginId !== undefined ? args.authPluginId : existing.authPluginId,
      authConfig: args.authConfig !== undefined ? args.authConfig : existing.authConfig,
      enabled: args.enabled !== undefined ? args.enabled : existing.enabled,
    };
    return papi(`/mcp-servers/${encodeURIComponent(args.id)}`, { method: 'PUT', body: payload });
  },

  async platform_get_mcp_server(args) {
    return papi(`/mcp-servers/${encodeURIComponent(args.id)}`);
  },

  async platform_delete_mcp_server(args) {
    return papi(`/mcp-servers/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
  },

  async platform_list_connectors() {
    return papi('/connectors');
  },

  async platform_create_connector(args) {
    return papi('/connectors', {
      method: 'POST',
      body: {
        name: args.name,
        description: args.description || '',
        code: args.code,
        config: args.config || {},
        enabled: true,
      },
    });
  },

  async platform_get_connector(args) {
    return papi(`/connectors/${encodeURIComponent(args.id)}`);
  },

  async platform_update_connector(args) {
    const existing = await papi(`/connectors/${encodeURIComponent(args.id)}`);
    return papi(`/connectors/${encodeURIComponent(args.id)}`, {
      method: 'PUT',
      body: {
        name: args.name !== undefined ? args.name : existing.name,
        description: args.description !== undefined ? args.description : existing.description,
        code: args.code !== undefined ? args.code : existing.code,
        config: args.config !== undefined ? args.config : existing.config,
        enabled: args.enabled !== undefined ? args.enabled : existing.enabled,
      },
    });
  },

  async platform_delete_connector(args) {
    return papi(`/connectors/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
  },

  async platform_list_auth_plugins(args) {
    return papi('/auth-plugins' + (args.type ? `?type=${encodeURIComponent(args.type)}` : ''));
  },

  async platform_create_auth_plugin(args) {
    return papi('/auth-plugins', {
      method: 'POST',
      body: {
        name: args.name,
        type: args.type,
        description: args.description || '',
        code: args.code,
        defaultConfig: args.defaultConfig || {},
        enabled: true,
      },
    });
  },

  async platform_get_auth_plugin(args) {
    return papi(`/auth-plugins/${encodeURIComponent(args.id)}`);
  },

  async platform_update_auth_plugin(args) {
    const existing = await papi(`/auth-plugins/${encodeURIComponent(args.id)}`);
    return papi(`/auth-plugins/${encodeURIComponent(args.id)}`, {
      method: 'PUT',
      body: {
        name: args.name !== undefined ? args.name : existing.name,
        type: args.type !== undefined ? args.type : existing.type,
        description: args.description !== undefined ? args.description : existing.description,
        code: args.code !== undefined ? args.code : existing.code,
        defaultConfig:
          args.defaultConfig !== undefined ? args.defaultConfig : existing.defaultConfig,
        enabled: args.enabled !== undefined ? args.enabled : existing.enabled,
      },
    });
  },

  async platform_delete_auth_plugin(args) {
    return papi(`/auth-plugins/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
  },

  async platform_list_docs() {
    return papi('/docs');
  },

  async platform_create_doc(args) {
    const created = await papi('/docs', {
      method: 'POST',
      body: {
        title: args.title,
        content: args.content,
        summary: args.summary || '',
        slug: args.slug || '',
      },
    });
    if (!args.publish) return created;
    const published = await papi(`/docs/${encodeURIComponent(created.id)}/publish`, { method: 'POST' });
    return { ...published, publicUrl: `${PUBLIC_BASE}/p/${published.slug}` };
  },

  async platform_publish_doc(args) {
    const published = await papi(`/docs/${encodeURIComponent(args.id)}/publish`, { method: 'POST' });
    return { ...published, publicUrl: `${PUBLIC_BASE}/p/${published.slug}` };
  },

  async platform_list_skills() {
    return papi('/skills');
  },

  async platform_get_skill(args) {
    return papi(`/skills/${encodeURIComponent(args.id)}`);
  },

  async platform_create_skill(args) {
    return papi('/skills', {
      method: 'POST',
      body: {
        name: args.name,
        key: args.key,
        description: args.description || '',
        content: args.content,
        tags: args.tags || [],
        preset: Boolean(args.preset),
      },
    });
  },

  async platform_update_skill(args) {
    return papi(`/skills/${encodeURIComponent(args.id)}`, {
      method: 'PUT',
      body: {
        name: args.name,
        description: args.description,
        content: args.content,
        tags: args.tags,
        enabled: args.enabled,
        note: args.note,
        preset: args.preset,
      },
    });
  },

  async platform_run_skill(args) {
    const skills = await papi('/skills');
    const skill = args.skillId
      ? skills.find((s) => s.id === args.skillId)
      : args.skillKey
        ? skills.find((s) => s.key === args.skillKey)
        : skills[0];
    if (!skill) throw new Error('技能不存在');
    if (skill.enabled === false) throw new Error('技能已停用');
    const session = await papi('/studio/sessions', {
      method: 'POST',
      body: { skillId: skill.id, title: args.title || String(args.prompt || '').slice(0, 30) },
    });
    const result = await papi(`/studio/sessions/${encodeURIComponent(session.id)}/messages`, {
      method: 'POST',
      body: { content: args.prompt },
    });
    const assistant = [...(result.messages || [])].reverse().find((m) => m.role === 'assistant');
    return {
      sessionId: result.id,
      title: result.title,
      skill: { id: skill.id, key: skill.key, name: skill.name, version: result.skillVersion },
      source: assistant?.source || null,
      reply: assistant?.content || '',
      notice: assistant?.notice || null,
      results: assistant?.results || [],
      resources: result.resources || [],
      agentSteps: assistant?.steps?.length || 0,
      toolCalls: assistant?.meta?.toolCalls || 0,
    };
  },

  async platform_list_logs(args = {}) {
    const params = new URLSearchParams();
    for (const key of ['traceId', 'kind', 'status', 'path', 'since']) {
      if (args[key] !== undefined && args[key] !== null && args[key] !== '') {
        params.set(key, String(args[key]));
      }
    }
    params.set('limit', String(args.limit || 50));
    return papi('/logs?' + params.toString());
  },

  async platform_get_log(args) {
    return papi(`/logs/${encodeURIComponent(args.id)}`);
  },

  async platform_get_trace(args) {
    return papi(`/traces/${encodeURIComponent(args.traceId)}`);
  },

  async platform_log_stats() {
    return papi('/logs/stats');
  },
};

function createPlatformServer(auth, traceId = null) {
  const srv = new Server(
    { name: 'MockBridge Platform', version: '1.0.0' },
    {
      capabilities: { tools: {} },
      instructions:
        'MockBridge 平台能力 MCP。可直接查询、创建和更新 API、脚本 API、连接器、认证 SPI、MCP Server 与文档。先调用 platform_get_spec 了解对象规范。',
    }
  );

  srv.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: PLATFORM_MCP_TOOLS }));

  srv.setRequestHandler(CallToolRequestSchema, async (request) => {
    const toolName = request.params.name;
    const args = request.params.arguments || {};
    const handler = handlers[toolName];
    if (!handler) {
      logCall({
        kind: 'mcp',
        traceId,
        mcpServer: '平台能力 MCP',
        toolName,
        status: 404,
        request: { arguments: args },
        response: { error: '未知平台工具' },
        note: '未知平台工具',
      });
      return { content: [{ type: 'text', text: `未知平台工具: ${toolName}` }], isError: true };
    }
    const started = Date.now();
    try {
      const result = await handler(args, { auth });
      addLog({
        kind: 'mcp',
        traceId,
        mcpServer: '平台能力 MCP',
        toolName,
        status: 200,
        duration: Date.now() - started,
        subject: auth && auth.subject,
        request: { arguments: args },
        response: result,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      addLog({
        kind: 'mcp',
        traceId,
        mcpServer: '平台能力 MCP',
        toolName,
        status: 500,
        duration: Date.now() - started,
        subject: auth && auth.subject,
        request: { arguments: args },
        response: { error: err.message },
        note: err.message,
      });
      return { content: [{ type: 'text', text: '平台工具执行失败: ' + err.message }], isError: true };
    }
  });

  return srv;
}

/**
 * 平台自身能力 MCP：/mcp/platform
 * 复用统一认证 SPI（auth_platform），工具直接操作平台资源。
 */
export async function handlePlatformMcp(req, res) {
  const traceId = req.traceId || null;
  const jsonRpcError = (status, message) => {
    if (res.headersSent) return;
    res.status(status).json({ jsonrpc: '2.0', error: { code: -32001, message }, id: null });
  };

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return jsonRpcError(405, '平台 MCP 端点仅支持 POST（Streamable HTTP）');
  }

  const plugin = find('authPlugins', 'auth_platform');
  let auth;
  if (plugin) {
    auth = await runAuth(plugin, {
      headers: req.headers,
      query: req.query || {},
      body: req.body,
      method: req.method,
      path: '/mcp/platform',
      server: { id: 'mcp_platform', name: '平台能力 MCP', slug: 'platform' },
      config: plugin.defaultConfig || {},
    });
  } else {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    auth =
      token === 'platform-demo-token'
        ? { ok: true, identity: { subject: 'platform-client', type: 'fallback' } }
        : { ok: false, status: 401, message: '平台认证插件缺失且令牌无效' };
  }

  if (!auth.ok) {
    addLog({
      kind: 'mcp',
      traceId,
      mcpServer: '平台能力 MCP',
      status: auth.status || 401,
      request: { query: req.query || {}, body: req.body },
      response: { error: auth.message || '平台 MCP 认证失败' },
      note: '认证未通过: ' + (auth.message || ''),
    });
    if ((auth.status || 401) === 401) res.setHeader('WWW-Authenticate', 'Bearer');
    return jsonRpcError(auth.status || 401, auth.message || '平台 MCP 认证失败');
  }

  const srv = createPlatformServer(auth.identity, traceId);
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
        error: { code: -32603, message: '平台 MCP 内部错误: ' + err.message },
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

export function platformSummary() {
  return {
    endpoint: `${PUBLIC_BASE}/mcp/platform`,
    authPluginId: 'auth_platform',
    tools: PLATFORM_MCP_TOOLS.map((t) => t.name),
    resources: {
      apis: all('apis').length,
      connectors: all('connectors').length,
      authPlugins: all('authPlugins').length,
      mcpServers: all('mcpServers').length,
      docs: all('docs').length,
    },
  };
}
