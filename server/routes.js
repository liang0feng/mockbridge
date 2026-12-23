import express from 'express';
import crypto from 'node:crypto';
import {
  all,
  find,
  insert,
  update,
  remove,
  getSettings,
  setSettings,
  normalizeSettings,
  addLog,
  trimLogs,
  resetDb,
} from './store.js';
import { runAuth } from './auth.js';
import { executeConnector, clearConnectorTokenCache } from './connector.js';
import { executeScriptApi } from './script-api.js';
import { buildMcpTools, testMcpServer } from './mcp.js';
import { generateMock } from './ai.js';
import {
  listSkills,
  getSkillDetail,
  createSkill,
  updateSkill,
  activateSkillVersion,
  setVersionPreset,
  duplicateSkill,
  deleteSkill,
} from './skills.js';
import {
  listSessions,
  getSession,
  createSession,
  renameSession,
  deleteSession,
  sendSessionMessage,
} from './studio.js';
import { testLLM, normalizeLLM, endpointFor } from './llm.js';
import {
  buildPlatformSpec,
  ENDPOINTS,
  PLATFORM_API_VERSION,
  PLATFORM_API_BASE,
  PLATFORM_MCP_TOOLS,
  platformEndpointId,
} from './platform-spec.js';
import { publicBaseUrl } from './base-path.js';
import { permissionMiddleware } from './platform/security/rbac.service.js';
import { createAccessRouter } from './http/routes/access.routes.js';
import { createDocumentTaxonomyRouter } from './http/routes/document-taxonomy.routes.js';
import { createDocumentRouter } from './http/routes/document.routes.js';
import { createLogRouter } from './http/routes/log.routes.js';
import { createApiExampleRouter } from './http/routes/api-example.routes.js';
import { createApiRouter } from './http/routes/api.routes.js';
import { assertValidScript } from './modules/ai/index.js';

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(err.status || 400).json({ message: err.message, detail: err.detail });
    }
  }
};

const bad = (message, status = 400) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

function slugify(input, fallback) {
  let s = String(input || '')
    .toLowerCase()
    .replace(/[\s./]+/g, '-')
    .replace(/[^a-z0-9-_]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!s) s = fallback;
  return s.slice(0, 48);
}

function parseMaybeJSON(value, field) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      throw bad(`${field} 不是合法 JSON`);
    }
  }
  return value;
}

function validateMcpServer(input, id) {
  const name = String(input.name || '').trim();
  if (!name) throw bad('MCP Server 名称不能为空');
  let slug = slugify(input.slug || name, 'mcp-' + Math.random().toString(36).slice(2, 8));
  if (!/^[a-z0-9][a-z0-9-_]{1,48}$/.test(slug)) throw bad('slug 仅支持小写字母、数字、- 和 _，且以字母或数字开头');
  if (['platform', 'admin', 'gw', 'upstream', 'public', 'health'].includes(slug)) {
    throw bad(`slug「${slug}」为系统保留`);
  }
  const dup = all('mcpServers').find((s) => s.id !== id && s.slug === slug);
  if (dup) throw bad(`slug 已被「${dup.name}」占用`);
  const existing = id ? find('mcpServers', id) : null;
  if (existing?.system && slug !== existing.slug) {
    throw bad('平台预置 MCP Server 的端点 slug 不可修改', 409);
  }

  const apiIds = Array.isArray(input.apiIds) ? [...new Set(input.apiIds)] : [];
  for (const aid of apiIds) if (!find('apis', aid)) throw bad(`API 不存在: ${aid}`);
  const platformEndpointIds = Array.isArray(input.platformEndpointIds)
    ? [...new Set(input.platformEndpointIds)]
    : [];
  const knownPlatformEndpoints = new Set(ENDPOINTS.map(platformEndpointId));
  for (const endpointId of platformEndpointIds) {
    if (!knownPlatformEndpoints.has(endpointId)) {
      throw bad(`平台 API 端点不存在: ${endpointId}`);
    }
  }
  return {
    name,
    slug,
    description: String(input.description || ''),
    apiIds,
    platformEndpointIds,
    authPluginId: input.authPluginId || null,
    authConfig: parseMaybeJSON(input.authConfig || {}, 'MCP 认证配置') || {},
    enabled: input.enabled !== false,
    ...(existing?.system ? { system: true, scope: existing.scope || 'platform' } : {}),
  };
}

export function createAdminRouter() {
  const r = express.Router();
  r.use(permissionMiddleware());
  r.use(createAccessRouter());
  r.use(createDocumentTaxonomyRouter());
  r.use(createDocumentRouter());
  r.use(createLogRouter());
  r.use(createApiRouter());
  r.use(createApiExampleRouter());

  /* ----------------------------- meta / stats ----------------------------- */

  r.get('/meta', wrap((req, res) => {
    const port = Number(process.env.MOCKBRIDGE_PORT) || 28790;
    const publicBase = publicBaseUrl();
    res.json({
      siteName: getSettings().siteName || 'MockBridge',
      baseUrl: publicBase,
      directBaseUrl: publicBase,
      port,
      version: '1.0.0',
      apiVersion: PLATFORM_API_VERSION,
      platformBase: PLATFORM_API_BASE,
      platformMcpEndpoint: `${publicBase}/mcp/platform`,
      counts: {
        apis: all('apis').length,
        connectors: all('connectors').length,
        authPlugins: all('authPlugins').length,
        mcpServers: all('mcpServers').length,
        docs: all('docs').length,
        users: all('users').length,
        roles: all('roles').length,
        skills: all('skills').length,
        sessions: all('sessions').length,
        platformTools: PLATFORM_MCP_TOOLS.length,
      },
    });
  }));

  r.get('/spec', wrap((req, res) => {
    res.json(buildPlatformSpec({ baseUrl: publicBaseUrl() }));
  }));

  r.get('/stats', wrap((req, res) => {
    const logs = all('logs');
    const since = Date.now() - 24 * 3600 * 1000;
    const recent = logs.filter((l) => new Date(l.at).getTime() >= since);
    const apiCalls = recent.filter((l) => l.status);
    const okCalls = apiCalls.filter((l) => l.status < 400);
    const byApi = new Map();
    for (const l of logs.slice(0, 200)) {
      if (!l.apiName) continue;
      byApi.set(l.apiName, (byApi.get(l.apiName) || 0) + 1);
    }
    const topApis = [...byApi.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    res.json({
      counts: {
        apis: all('apis').length,
        enabledApis: all('apis').filter((a) => a.enabled !== false).length,
        connectors: all('connectors').length,
        authPlugins: all('authPlugins').length,
        mcpServers: all('mcpServers').length,
        docs: all('docs').length,
        publishedDocs: all('docs').filter((d) => d.status === 'published').length,
        skills: all('skills').length,
        sessions: all('sessions').length,
        tools: all('mcpServers').reduce((n, s) => n + buildMcpTools(s).length, 0),
      },
      calls24h: recent.filter((l) => l.kind === 'api' || l.kind === 'mcp').length,
      successRate: apiCalls.length ? Math.round((okCalls.length / apiCalls.length) * 100) : 100,
      recentLogs: logs.slice(0, 10),
      topApis,
    });
  }));

  /* -------------------------------- apis --------------------------------- */

  /* ------------------------------ connectors ----------------------------- */

  r.get('/connectors', wrap((req, res) => {
    res.json(all('connectors').map((c) => ({
      ...c,
      usedBy: all('apis').filter((a) => a.connectorId === c.id).map((a) => a.name),
    })));
  }));

  r.post('/connectors', wrap((req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw bad('连接器名称不能为空');
    assertValidScript(req.body.code, 'connector');
    res.json(insert('connectors', {
      name,
      description: String(req.body.description || ''),
      code: String(req.body.code || ''),
      config: req.body.config || {},
      enabled: req.body.enabled !== false,
    }));
  }));

  r.get('/connectors/:id', wrap((req, res) => {
    const c = find('connectors', req.params.id);
    if (!c) throw bad('连接器不存在', 404);
    res.json(c);
  }));

  r.put('/connectors/:id', wrap((req, res) => {
    if (!find('connectors', req.params.id)) throw bad('连接器不存在', 404);
    if (req.body.code !== undefined) assertValidScript(req.body.code, 'connector');
    clearConnectorTokenCache(req.params.id);
    res.json(update('connectors', req.params.id, {
      name: req.body.name,
      description: req.body.description,
      code: req.body.code,
      config: req.body.config,
      enabled: req.body.enabled,
    }));
  }));

  r.delete('/connectors/:id', wrap((req, res) => {
    const used = all('apis').filter((a) => a.connectorId === req.params.id);
    if (used.length) throw bad(`连接器仍被 ${used.length} 个接口使用：${used.map((a) => a.name).join('、')}`);
    if (!remove('connectors', req.params.id)) throw bad('连接器不存在', 404);
    clearConnectorTokenCache(req.params.id);
    res.json({ ok: true });
  }));

  r.post('/connectors/:id/test', wrap(async (req, res) => {
    const connector = find('connectors', req.params.id);
    if (!connector) throw bad('连接器不存在', 404);
    const request = req.body.request || { method: 'GET', path: '/', query: {}, body: undefined };
    const result = await executeConnector(connector, null, request, { config: req.body.config });
    res.json(result);
  }));

  /* ------------------------------- auth ---------------------------------- */

  r.get('/auth-plugins', wrap((req, res) => {
    const { type } = req.query;
    res.json(all('authPlugins').filter((p) => !type || p.type === type).map((p) => ({
      ...p,
      usedByApis: all('apis').filter((a) => a.authPluginId === p.id).map((a) => a.name),
      usedByMcp: all('mcpServers').filter((s) => s.authPluginId === p.id).map((s) => s.name),
    })));
  }));

  r.post('/auth-plugins', wrap((req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw bad('插件名称不能为空');
    assertValidScript(req.body.code, 'auth');
    res.json(insert('authPlugins', {
      name,
      type: req.body.type === 'mcp' ? 'mcp' : 'api',
      description: String(req.body.description || ''),
      code: String(req.body.code || ''),
      defaultConfig: req.body.defaultConfig || {},
      enabled: req.body.enabled !== false,
    }));
  }));

  r.get('/auth-plugins/:id', wrap((req, res) => {
    const p = find('authPlugins', req.params.id);
    if (!p) throw bad('认证插件不存在', 404);
    res.json(p);
  }));

  r.put('/auth-plugins/:id', wrap((req, res) => {
    if (!find('authPlugins', req.params.id)) throw bad('认证插件不存在', 404);
    if (req.body.code !== undefined) assertValidScript(req.body.code, 'auth');
    res.json(update('authPlugins', req.params.id, {
      name: req.body.name,
      type: req.body.type === 'mcp' ? 'mcp' : 'api',
      description: req.body.description,
      code: req.body.code,
      defaultConfig: req.body.defaultConfig,
      enabled: req.body.enabled,
    }));
  }));

  r.delete('/auth-plugins/:id', wrap((req, res) => {
    const plugin = find('authPlugins', req.params.id);
    if (!plugin) throw bad('认证插件不存在', 404);
    if (plugin.system) throw bad('平台内置认证插件不可删除，可直接修改其代码或默认配置');
    const usedApis = all('apis').filter((a) => a.authPluginId === req.params.id);
    const usedMcp = all('mcpServers').filter((s) => s.authPluginId === req.params.id);
    if (usedApis.length || usedMcp.length) {
      throw bad(`插件正在被 ${usedApis.length} 个接口、${usedMcp.length} 个 MCP Server 使用，请先解绑`);
    }
    if (!remove('authPlugins', req.params.id)) throw bad('认证插件不存在', 404);
    res.json({ ok: true });
  }));

  r.post('/auth-plugins/:id/test', wrap(async (req, res) => {
    const plugin = find('authPlugins', req.params.id);
    if (!plugin) throw bad('认证插件不存在', 404);
    const { headers = {}, query = {}, body, method, path, config, apiId, serverId } = req.body || {};
    const result = await runAuth(plugin, {
      headers,
      query,
      body,
      method,
      path,
      config,
      api: apiId ? find('apis', apiId) : undefined,
      server: serverId ? find('mcpServers', serverId) : undefined,
    });
    res.json(result);
  }));

  /* ---------------------------- mcp servers ------------------------------ */

  r.get('/mcp-servers', wrap((req, res) => {
    res.json(all('mcpServers').map((s) => ({
      ...s,
      tools: buildMcpTools(s),
      authPlugin: s.authPluginId ? (find('authPlugins', s.authPluginId) || {}).name || null : null,
      endpoint: `/mcp/${s.slug}`,
    })));
  }));

  r.post('/mcp-servers', wrap((req, res) => {
    const rec = validateMcpServer(req.body, null);
    res.json(insert('mcpServers', rec));
  }));

  r.get('/mcp-servers/:id', wrap((req, res) => {
    const s = find('mcpServers', req.params.id);
    if (!s) throw bad('MCP Server 不存在', 404);
    res.json({ ...s, tools: buildMcpTools(s), endpoint: `/mcp/${s.slug}` });
  }));

  r.put('/mcp-servers/:id', wrap((req, res) => {
    if (!find('mcpServers', req.params.id)) throw bad('MCP Server 不存在', 404);
    const rec = validateMcpServer(req.body, req.params.id);
    res.json(update('mcpServers', req.params.id, rec));
  }));

  r.delete('/mcp-servers/:id', wrap((req, res) => {
    const server = find('mcpServers', req.params.id);
    if (server?.system) throw bad('平台预置 MCP Server 不可删除，可停用或调整绑定', 409);
    if (!remove('mcpServers', req.params.id)) throw bad('MCP Server 不存在', 404);
    res.json({ ok: true });
  }));

  r.get('/mcp-servers/:id/tools', wrap((req, res) => {
    const s = find('mcpServers', req.params.id);
    if (!s) throw bad('MCP Server 不存在', 404);
    res.json(buildMcpTools(s));
  }));

  r.post('/mcp-servers/:id/test', wrap(async (req, res) => {
    const s = find('mcpServers', req.params.id);
    if (!s) throw bad('MCP Server 不存在', 404);
    const { headers = {}, toolName, args } = req.body || {};
    const result = await testMcpServer(s, { headers, toolName, args });
    addLog({
      kind: 'mcp',
      mcpServer: s.name,
      status: result.ok ? 200 : 502,
      note: result.ok ? '连通性测试通过' : '连通性测试失败: ' + result.error,
    });
    res.json(result);
  }));

  /* ------------------------------- scripts ------------------------------- */

  const templates = {
    connector: `// 连接器脚本：实现 buildRequest(ctx) 即可接入任意 HTTP 接口
// 可选：fetchToken(ctx) -> { token, ttl }；parseResponse(ctx, res) -> 任意结果
// ctx.request: { method, path, query, body, headers, params }
// ctx.config:  连接器配置（本页右侧"连接器配置"保存）
// 注入工具: http.request / utils.hmacSha256 / utils.base64Encode / log

async function fetchToken(ctx) {
  const res = await http.request({
    url: '/upstream/oauth/token',
    method: 'POST',
    body: { appKey: 'demo-app', appSecret: 'demo-secret' },
    timeout: 6000
  });
  if (res.status !== 200) throw new Error('获取 access_token 失败');
  return { token: res.data.access_token, ttl: res.data.expires_in };
}

async function buildRequest(ctx) {
  const city = ctx.request.query.city || '北京';
  return {
    url: '/upstream/weather',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + ctx.token },
    query: { city: city },
    timeout: 8000
  };
}

async function parseResponse(ctx, res) {
  log('上游状态:', res.status);
  return {
    city: res.data.city,
    temperature: res.data.temperature + '°C',
    weather: res.data.weather,
    upstream: res.data
  };
}`,
    auth: `// API 认证插件：实现 authenticate(ctx)
// 返回 { ok: true, identity: {...} } 表示通过
// 返回 { ok: false, status: 401, message: '...' } 表示拒绝
// ctx: headers / query / body / method / path / api / config / log

async function authenticate(ctx) {
  const token = ctx.headers['x-demo-token'] || ctx.query.token;
  const expected = ctx.config.token || 'demo-token';

  if (!token) {
    return { ok: false, status: 401, message: '缺少 x-demo-token' };
  }
  if (token !== expected) {
    return { ok: false, status: 403, message: 'token 不正确' };
  }
  return { ok: true, identity: { subject: 'demo-client', type: 'custom' } };
}`,
    mcpAuth: `// MCP 认证插件：实现 authenticate(ctx)
// ctx.server 为当前 MCP Server；ctx.headers / query / config 可用
// 返回 { ok: true, identity } 放行；返回 { ok:false, status, message } 拒绝

async function authenticate(ctx) {
  const auth = ctx.headers.authorization || '';
  const token = auth.replace(/^Bearer\\s+/i, '');
  const expected = ctx.config.token || 'mcp-demo-token';

  if (token !== expected) {
    return { ok: false, status: 401, message: 'MCP token 无效' };
  }
  return { ok: true, identity: { subject: 'agent', type: 'mcp' } };
}`,
    scriptApi: `// 脚本 API：实现 handle(ctx) 即可对外提供接口
// ctx.request: { method, path, requestPath, params, query, body, headers }
// ctx.config:  脚本配置（可在 API 编辑页维护）
// 返回值可以是任意 JSON；也可以返回 { status, body, headers } 控制响应
// 注入工具: http.request / utils / crypto / log / console

async function handle(ctx) {
  const keyword = ctx.request.query.keyword || '';
  const rows = [
    { id: 1, name: '示例记录 A', status: 'active' },
    { id: 2, name: '示例记录 B', status: 'active' }
  ];
  return {
    status: 200,
    body: {
      keyword,
      count: rows.length,
      items: rows.filter((row) => !keyword || row.name.includes(keyword)),
      handledAt: new Date().toISOString()
    }
  };
}`,
    scriptApiExternal: `// 调用外部 HTTP API：使用绝对 URL
// 外部 token 从 ctx.config 或环境侧配置注入，不要硬编码
// 注意：当前支持同步等待外部响应；SSE 边收边推计划在后续版本支持

async function handle(ctx) {
  const upstream = await http.request({
    url: 'https://api.example.com/v1/items',
    method: 'GET',
    headers: {
      Authorization: 'Bearer ' + (ctx.config.upstreamToken || ''),
      Accept: 'application/json'
    },
    query: {
      keyword: ctx.request.query.keyword || ''
    },
    timeout: 8000
  });

  if (upstream.status >= 400) {
    return {
      status: upstream.status,
      body: {
        code: upstream.status,
        message: '外部 API 调用失败',
        upstream: upstream.data || upstream.text
      }
    };
  }

  return {
    status: 200,
    headers: { 'x-upstream-status': String(upstream.status) },
    body: {
      source: 'external-api',
      data: upstream.data ?? upstream.text
    }
  };
}`,
  };

  r.get('/scripts/templates', (req, res) => res.json(templates));

  r.post('/scripts/test-connector', wrap(async (req, res) => {
    const { code, connectorId, request, config, apiId } = req.body || {};
    if (!code) throw bad('脚本不能为空');
    assertValidScript(code, 'connector');
    const api = apiId ? find('apis', apiId) : null;
    const virtual = {
      id: connectorId || '__preview__',
      name: '预览连接器',
      code,
      config: config || {},
      enabled: true,
    };
    const result = await executeConnector(virtual, api, request || { method: 'GET', path: '/', query: {} }, {
      config: config || {},
    });
    res.json(result);
  }));

  r.post('/scripts/test-auth', wrap(async (req, res) => {
    const { code, name = '预览认证', type = 'api', headers = {}, query = {}, body, method, path, config, apiId, serverId } = req.body || {};
    if (!code) throw bad('脚本不能为空');
    assertValidScript(code, 'auth');
    const plugin = {
      id: '__preview__',
      name,
      type,
      code,
      defaultConfig: {},
      enabled: true,
    };
    const result = await runAuth(plugin, {
      headers,
      query,
      body,
      method,
      path,
      config,
      api: apiId ? find('apis', apiId) : undefined,
      server: serverId ? find('mcpServers', serverId) : undefined,
    });
    res.json(result);
  }));

  r.post('/scripts/test-api', wrap(async (req, res) => {
    const { code, config = {}, wrapper = 'raw', timeoutMs, request = {} } = req.body || {};
    if (!code) throw bad('脚本不能为空');
    assertValidScript(code, 'script');
    const virtual = {
      id: '__preview__',
      name: '预览脚本 API',
      method: String(request.method || 'GET').toUpperCase(),
      path: request.path || '/preview',
      type: 'script',
      script: {
        code,
        config,
        wrapper: wrapper === 'standard' ? 'standard' : 'raw',
        timeoutMs,
      },
    };
    const result = await executeScriptApi(virtual, {
      method: virtual.method,
      path: request.path || virtual.path,
      params: request.params || {},
      query: request.query || {},
      body: request.body,
      headers: request.headers || {},
    });
    res.json(result);
  }));

  /* ------------------------------- ai / logs ----------------------------- */

  r.post('/utils/jwt', wrap((req, res) => {
    const { subject = 'demo-user', secret = 'mockbridge-secret', expiresIn = 3600, scopes = [] } = req.body || {};
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      sub: String(subject),
      iat: now,
      exp: now + Math.max(60, Number(expiresIn) || 3600),
      scopes: Array.isArray(scopes) ? scopes : [],
    };
    const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const signingInput = encode(header) + '.' + encode(payload);
    const signature = crypto.createHmac('sha256', String(secret)).update(signingInput).digest('base64url');
    res.json({ token: signingInput + '.' + signature, payload });
  }));

  r.post('/ai/mock', wrap(async (req, res) => {
    const { prompt = '', count } = req.body || {};
    const result = await generateMock({ prompt, count });
    res.json(result);
  }));

  /* ------------------------------- settings ------------------------------ */

  r.get('/settings', wrap((req, res) => {
    const s = getSettings();
    const llm = normalizeLLM(s.llm || {});
    res.json({
      siteName: s.siteName || 'MockBridge',
      llm: {
        protocol: llm.protocol,
        baseUrl: llm.baseUrl,
        model: llm.model,
        maxTokens: llm.maxTokens,
        maxTokensUnit: 'tokens',
        maxTokensRange: { min: 64, max: 1000000 },
        maxTokensDescription:
          '单次模型请求允许生成的最大响应输出长度；不是上下文窗口，实际上限仍受模型和供应商限制。',
        temperature: llm.temperature,
        apiVersion: llm.apiVersion,
        endpoint: llm.baseUrl ? endpointFor(llm) : '',
        hasApiKey: Boolean(llm.apiKey),
      },
      agent: s.agent,
      logs: s.logs,
    });
  }));

  r.put('/settings', wrap((req, res) => {
    const current = getSettings();
    const cur = normalizeLLM(current.llm || {});
    const input = req.body.llm || {};
    const nextLlm = normalizeLLM({
      protocol: input.protocol !== undefined ? input.protocol : cur.protocol,
      baseUrl: input.baseUrl !== undefined ? input.baseUrl : cur.baseUrl,
      model: input.model !== undefined ? input.model : cur.model,
      apiKey: input.apiKey !== undefined ? input.apiKey : cur.apiKey,
      maxTokens: input.maxTokens !== undefined ? input.maxTokens : cur.maxTokens,
      temperature: input.temperature !== undefined ? input.temperature : cur.temperature,
      apiVersion: input.apiVersion !== undefined ? input.apiVersion : cur.apiVersion,
    });
    const merged = normalizeSettings({
      ...current,
      siteName:
        req.body.siteName !== undefined
          ? String(req.body.siteName).trim() || 'MockBridge'
          : current.siteName,
      llm: nextLlm,
      agent: { ...(current.agent || {}), ...(req.body.agent || {}) },
      logs: { ...(current.logs || {}), ...(req.body.logs || {}) },
    });
    setSettings({
      siteName: merged.siteName,
      llm: merged.llm,
      agent: merged.agent,
      logs: merged.logs,
    });
    trimLogs(merged.logs.retention);
    res.json({ ok: true, settings: { agent: merged.agent, logs: merged.logs } });
  }));

  r.post('/ai/test', wrap(async (req, res) => {
    const result = await testLLM(req.body?.llm || {});
    res.json(result);
  }));

  /* ------------------------------- skills -------------------------------- */

  r.get('/skills', wrap((req, res) => {
    res.json(listSkills({ includeDisabled: true }));
  }));

  r.get('/skills/:id', wrap((req, res) => {
    const skill = getSkillDetail(req.params.id);
    if (!skill) throw bad('技能不存在', 404);
    res.json(skill);
  }));

  r.post('/skills', wrap((req, res) => {
    res.json(createSkill(req.body || {}));
  }));

  r.put('/skills/:id', wrap((req, res) => {
    res.json(updateSkill(req.params.id, req.body || {}));
  }));

  r.post('/skills/:id/activate', wrap((req, res) => {
    const version = Number(req.body?.version);
    if (!version) throw bad('请指定版本号');
    res.json(activateSkillVersion(req.params.id, version));
  }));

  r.post('/skills/:id/versions/:version/preset', wrap((req, res) => {
    res.json(setVersionPreset(req.params.id, Number(req.params.version), req.body?.preset !== false));
  }));

  r.post('/skills/:id/duplicate', wrap((req, res) => {
    res.json(duplicateSkill(req.params.id));
  }));

  r.delete('/skills/:id', wrap((req, res) => {
    deleteSkill(req.params.id);
    res.json({ ok: true });
  }));

  /* ------------------------------- studio -------------------------------- */

  r.get('/studio/sessions', wrap((req, res) => {
    res.json(listSessions());
  }));

  r.post('/studio/sessions', wrap((req, res) => {
    res.json(createSession(req.body || {}));
  }));

  r.get('/studio/sessions/:id', wrap((req, res) => {
    res.json(getSession(req.params.id));
  }));

  r.put('/studio/sessions/:id', wrap((req, res) => {
    res.json(renameSession(req.params.id, req.body?.title));
  }));

  r.delete('/studio/sessions/:id', wrap((req, res) => {
    deleteSession(req.params.id);
    res.json({ ok: true });
  }));

  r.post('/studio/sessions/:id/messages', wrap(async (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (!content) throw bad('消息不能为空');
    res.json(await sendSessionMessage(req.params.id, content, {
      traceId: req.traceId,
      contextDocIds: Array.isArray(req.body?.contextDocIds) ? req.body.contextDocIds : [],
    }));
  }));

  r.post('/reset-demo', wrap((req, res) => {
    resetDb();
    res.json({ ok: true });
  }));

  r.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status =
      err.code === 'LIMIT_FILE_SIZE'
        ? 413
        : err.status || 500;
    res.status(status).json({
      code:
        err.code === 'LIMIT_FILE_SIZE'
          ? 'FILE_TOO_LARGE'
          : err.code || 'PLATFORM_ERROR',
      message:
        err.code === 'LIMIT_FILE_SIZE'
          ? '文件超过上传大小限制'
          : err.message || '服务器内部错误',
      detail: err.detail,
    });
  });

  return r;
}
