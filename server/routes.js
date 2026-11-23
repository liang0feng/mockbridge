import express from 'express';
import crypto from 'node:crypto';
import {
  all,
  find,
  insert,
  update,
  remove,
  getDb,
  persist,
  getSettings,
  setSettings,
  normalizeSettings,
  addLog,
  resetDb,
} from './store.js';
import { runAuth } from './auth.js';
import { executeConnector, clearConnectorTokenCache } from './connector.js';
import { executeApi, extractPathParams } from './executor.js';
import { buildMcpTools, testMcpServer, inferInputSchema } from './mcp.js';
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
  PLATFORM_API_VERSION,
  PLATFORM_API_BASE,
  PLATFORM_MCP_TOOLS,
} from './platform-spec.js';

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

function normalizePath(p) {
  let path = String(p || '').trim();
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/+$/, '');
  return path || '/';
}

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

function validateApi(input, id) {
  const name = String(input.name || '').trim();
  if (!name) throw bad('接口名称不能为空');
  const method = String(input.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'].includes(method)) throw bad('不支持的 HTTP 方法');
  const path = normalizePath(input.path);
  if (method === 'ANY' && path === '/') throw bad('根路径不能使用 ANY 方法');

  const dup = all('apis').find((a) => a.id !== id && a.method === method && normalizePath(a.path) === path);
  if (dup) throw bad(`已存在同路径同方法的接口：${method} ${path}（${dup.name}）`);

  const type = input.type === 'connector' ? 'connector' : 'mock';
  const api = {
    name,
    description: String(input.description || ''),
    method,
    path,
    type,
    tags: Array.isArray(input.tags) ? input.tags.filter(Boolean).slice(0, 12) : [],
    enabled: input.enabled !== false,
    authPluginId: input.authPluginId || null,
    authConfig: parseMaybeJSON(input.authConfig || {}, '认证配置') || {},
    toolName: String(input.toolName || '').trim(),
    toolDescription: String(input.toolDescription || '').trim(),
    mcpInputSchema: input.mcpInputSchema ? parseMaybeJSON(input.mcpInputSchema, 'MCP 入参 Schema') : null,
    mock: null,
    connectorId: null,
    connectorConfig: parseMaybeJSON(input.connectorConfig || {}, '连接器配置') || {},
  };

  if (type === 'connector') {
    const conn = find('connectors', input.connectorId);
    if (!conn) throw bad('请选择一个有效的连接器');
    api.connectorId = conn.id;
  } else {
    const mock = input.mock || {};
    let dataset = mock.dataset;
    dataset = parseMaybeJSON(dataset, 'Mock 数据');
    if (dataset == null) dataset = [];
    if (!Array.isArray(dataset)) throw bad('Mock 数据集必须是 JSON 数组');
    if (dataset.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw bad('Mock 数据集的每一行都必须是 JSON 对象');
    }
    api.mock = {
      dataset,
      wrapper: mock.wrapper === 'standard' ? 'standard' : 'raw',
      delay: Math.max(0, Math.min(Number(mock.delay) || 0, 15000)),
      pagination: mock.pagination !== false,
      idField: String(mock.idField || 'id'),
      errorRate: Math.max(0, Math.min(Number(mock.errorRate) || 0, 100)),
    };
  }

  return api;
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

  const apiIds = Array.isArray(input.apiIds) ? [...new Set(input.apiIds)] : [];
  for (const aid of apiIds) if (!find('apis', aid)) throw bad(`API 不存在: ${aid}`);

  return {
    name,
    slug,
    description: String(input.description || ''),
    apiIds,
    authPluginId: input.authPluginId || null,
    authConfig: parseMaybeJSON(input.authConfig || {}, 'MCP 认证配置') || {},
    enabled: input.enabled !== false,
  };
}

function ensureApiReferencesClean(apiId) {
  for (const s of all('mcpServers')) {
    if (Array.isArray(s.apiIds) && s.apiIds.includes(apiId)) {
      update('mcpServers', s.id, { apiIds: s.apiIds.filter((x) => x !== apiId) });
    }
  }
}

export function createAdminRouter() {
  const r = express.Router();

  /* ----------------------------- meta / stats ----------------------------- */

  r.get('/meta', wrap((req, res) => {
    const proto = req.get('x-forwarded-proto') || req.protocol;
    const port = Number(process.env.MOCKBRIDGE_PORT) || 8790;
    res.json({
      siteName: getSettings().siteName || 'MockBridge',
      baseUrl: `${proto}://${req.get('host')}`,
      directBaseUrl: `http://localhost:${port}`,
      port,
      version: '1.0.0',
      apiVersion: PLATFORM_API_VERSION,
      platformBase: PLATFORM_API_BASE,
      platformMcpEndpoint: `http://localhost:${port}/mcp/platform`,
      counts: {
        apis: all('apis').length,
        connectors: all('connectors').length,
        authPlugins: all('authPlugins').length,
        mcpServers: all('mcpServers').length,
        docs: all('docs').length,
        skills: all('skills').length,
        sessions: all('sessions').length,
        platformTools: PLATFORM_MCP_TOOLS.length,
      },
    });
  }));

  r.get('/spec', wrap((req, res) => {
    const port = Number(process.env.MOCKBRIDGE_PORT) || 8790;
    res.json(buildPlatformSpec({ baseUrl: `http://localhost:${port}` }));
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

  r.get('/apis', wrap((req, res) => {
    const list = all('apis').map((a) => {
      const mockMeta = a.type === 'mock' && a.mock
        ? {
            records: Array.isArray(a.mock.dataset) ? a.mock.dataset.length : 0,
            fields: a.mock.dataset && a.mock.dataset[0] ? Object.keys(a.mock.dataset[0]) : [],
            wrapper: a.mock.wrapper,
          }
        : null;
      return {
        ...a,
        mockMeta,
        authPlugin: a.authPluginId ? (find('authPlugins', a.authPluginId) || {}).name || null : null,
        connector: a.connectorId ? (find('connectors', a.connectorId) || {}).name || null : null,
        usedInMcp: all('mcpServers').filter((s) => s.apiIds && s.apiIds.includes(a.id)).map((s) => s.name),
      };
    });
    res.json(list);
  }));

  r.post('/apis', wrap((req, res) => {
    const api = validateApi(req.body, null);
    res.json(insert('apis', api));
  }));

  r.get('/apis/:id', wrap((req, res) => {
    const api = find('apis', req.params.id);
    if (!api) throw bad('API 不存在', 404);
    res.json({ ...api, inferredSchema: inferInputSchema(api), pathParams: extractPathParams(api.path) });
  }));

  r.put('/apis/:id', wrap((req, res) => {
    if (!find('apis', req.params.id)) throw bad('API 不存在', 404);
    const api = validateApi(req.body, req.params.id);
    res.json(update('apis', req.params.id, api));
  }));

  r.delete('/apis/:id', wrap((req, res) => {
    if (!remove('apis', req.params.id)) throw bad('API 不存在', 404);
    ensureApiReferencesClean(req.params.id);
    res.json({ ok: true });
  }));

  r.post('/apis/:id/duplicate', wrap((req, res) => {
    const api = find('apis', req.params.id);
    if (!api) throw bad('API 不存在', 404);
    let suffix = 1;
    let path = api.path + '-copy';
    while (all('apis').some((a) => a.method === api.method && a.path === path)) {
      suffix += 1;
      path = api.path + '-copy-' + suffix;
    }
    const copy = {
      ...api,
      id: undefined,
      name: api.name + ' 副本',
      path,
      toolName: api.toolName ? api.toolName + '_copy' : '',
      createdAt: undefined,
      updatedAt: undefined,
    };
    res.json(insert('apis', copy));
  }));

  r.post('/apis/:id/execute', wrap(async (req, res) => {
    const api = find('apis', req.params.id);
    if (!api) throw bad('API 不存在', 404);
    const { query = {}, body, params = {}, headers = {}, withAuth = false } = req.body || {};

    const started = Date.now();
    let auth = { ok: true, identity: { subject: 'debugger', type: 'debug' }, logs: [] };
    if (withAuth && api.authPluginId) {
      auth = await runAuth(find('authPlugins', api.authPluginId), {
        headers,
        query,
        body,
        method: api.method,
        path: api.path,
        api,
        config: api.authConfig || {},
      });
    }
    if (!auth.ok) {
      return res.json({
        ok: false,
        stage: 'auth',
        auth,
        status: auth.status || 401,
        message: auth.message,
        logs: auth.logs,
        ms: Date.now() - started,
      });
    }

    const result = await executeApi(api, {
      query,
      params,
      body,
      headers,
      method: api.method,
      path: api.path,
    });
    res.json({
      ok: result.status < 400,
      stage: 'execute',
      auth,
      status: result.status,
      body: result.body,
      logs: result.logs || [],
      upstreamStatus: result.upstreamStatus,
      ms: result.ms,
    });
  }));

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
    if (!String(req.body.code || '').includes('buildRequest')) throw bad('脚本必须实现 buildRequest(ctx) 函数');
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
    if (req.body.code !== undefined && !String(req.body.code).includes('buildRequest')) {
      throw bad('脚本必须实现 buildRequest(ctx) 函数');
    }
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
    if (!String(req.body.code || '').includes('authenticate')) throw bad('脚本必须实现 authenticate(ctx) 函数');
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
    if (req.body.code !== undefined && !String(req.body.code).includes('authenticate')) {
      throw bad('脚本必须实现 authenticate(ctx) 函数');
    }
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

  /* -------------------------------- docs --------------------------------- */

  r.get('/docs', wrap((req, res) => {
    res.json(all('docs').map(({ content, ...rest }) => ({
      ...rest,
      excerpt: String(content || '').replace(/[#>*`~\-]/g, '').slice(0, 120),
    })));
  }));

  r.post('/docs', wrap((req, res) => {
    const title = String(req.body.title || '').trim();
    if (!title) throw bad('文档标题不能为空');
    let slug = slugify(req.body.slug || title, 'doc-' + Math.random().toString(36).slice(2, 8));
    if (all('docs').some((d) => d.slug === slug)) slug = slug + '-' + Math.random().toString(36).slice(2, 5);
    res.json(insert('docs', {
      title,
      slug,
      summary: String(req.body.summary || ''),
      content: String(req.body.content || '# ' + title + '\n'),
      status: 'draft',
      publishedAt: null,
      updatedBy: 'MockBridge',
    }));
  }));

  r.get('/docs/:id', wrap((req, res) => {
    const d = find('docs', req.params.id);
    if (!d) throw bad('文档不存在', 404);
    res.json(d);
  }));

  r.put('/docs/:id', wrap((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc) throw bad('文档不存在', 404);
    const patch = {
      title: req.body.title !== undefined ? String(req.body.title).trim() : doc.title,
      slug: req.body.slug ? slugify(req.body.slug, doc.slug) : doc.slug,
      summary: req.body.summary !== undefined ? String(req.body.summary) : doc.summary,
      content: req.body.content !== undefined ? String(req.body.content) : doc.content,
      status: doc.status,
      updatedBy: 'MockBridge',
    };
    if (all('docs').some((d) => d.id !== doc.id && d.slug === patch.slug)) throw bad('文档 slug 已被占用');
    res.json(update('docs', doc.id, patch));
  }));

  r.delete('/docs/:id', wrap((req, res) => {
    if (!remove('docs', req.params.id)) throw bad('文档不存在', 404);
    res.json({ ok: true });
  }));

  r.post('/docs/:id/publish', wrap((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc) throw bad('文档不存在', 404);
    res.json(update('docs', doc.id, { status: 'published', publishedAt: new Date().toISOString() }));
  }));

  r.post('/docs/:id/unpublish', wrap((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc) throw bad('文档不存在', 404);
    res.json(update('docs', doc.id, { status: 'draft', publishedAt: null }));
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
  };

  r.get('/scripts/templates', (req, res) => res.json(templates));

  r.post('/scripts/test-connector', wrap(async (req, res) => {
    const { code, connectorId, request, config, apiId } = req.body || {};
    if (!code) throw bad('脚本不能为空');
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

  r.get('/logs', wrap((req, res) => {
    const { traceId, kind, status, path, method, apiId, sessionId, since } = req.query;
    const limit = Math.min(Math.max(Number(req.query.limit) || 80, 1), 300);

    let list = all('logs');
    if (traceId) list = list.filter((log) => log.traceId === traceId);
    if (kind) list = list.filter((log) => log.kind === kind);
    if (method) list = list.filter((log) => log.method === String(method).toUpperCase());
    if (apiId) list = list.filter((log) => log.apiId === apiId);
    if (sessionId) list = list.filter((log) => log.sessionId === sessionId);
    if (path) {
      const keyword = String(path).toLowerCase();
      list = list.filter((log) => String(log.path || '').toLowerCase().includes(keyword));
    }
    if (status) {
      if (status === 'error') list = list.filter((log) => Number(log.status) >= 400);
      else if (status === 'ok') list = list.filter((log) => Number(log.status) < 400);
      else list = list.filter((log) => Number(log.status) === Number(status));
    }
    if (since) {
      const from = new Date(String(since)).getTime();
      if (Number.isFinite(from)) list = list.filter((log) => new Date(log.at).getTime() >= from);
    }

    const items = list.slice(0, limit).map(({ request, response, upstreamLogs, ...rest }) => ({
      ...rest,
      hasDetail: Boolean(request || response || upstreamLogs),
    }));
    res.json(items);
  }));

  r.get('/logs/stats', wrap((req, res) => {
    const list = all('logs');
    const since24 = Date.now() - 24 * 3600 * 1000;
    const recent = list.filter((log) => new Date(log.at).getTime() >= since24);
    const byKind = recent.reduce((acc, log) => {
      acc[log.kind || 'unknown'] = (acc[log.kind || 'unknown'] || 0) + 1;
      return acc;
    }, {});
    const topPaths = Object.entries(
      recent.reduce((acc, log) => {
        const key = `${log.method || 'GET'} ${log.path || ''}`;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([path, count]) => ({ path, count }));
    res.json({
      total: list.length,
      last24h: recent.length,
      errors: list.filter((log) => Number(log.status) >= 400).length,
      errors24h: recent.filter((log) => Number(log.status) >= 400).length,
      byKind,
      topPaths,
      traceCount: new Set(list.map((log) => log.traceId).filter(Boolean)).size,
      recentErrors: list
        .filter((log) => Number(log.status) >= 400)
        .slice(0, 10)
        .map(({ request, response, ...rest }) => ({ ...rest, hasDetail: Boolean(request || response) })),
    });
  }));

  r.get('/logs/:id', wrap((req, res) => {
    const log = find('logs', req.params.id);
    if (!log) throw bad('调用日志不存在', 404);
    res.json(log);
  }));

  r.get('/traces/:traceId', wrap((req, res) => {
    const logs = all('logs')
      .filter((log) => log.traceId === req.params.traceId)
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    if (!logs.length) throw bad('traceId 不存在', 404);
    res.json({
      traceId: req.params.traceId,
      count: logs.length,
      startedAt: logs[0].at,
      endedAt: logs[logs.length - 1].at,
      logs,
    });
  }));

  r.delete('/logs', wrap((req, res) => {
    const db = getDb();
    db.logs.length = 0;
    persist();
    res.json({ ok: true });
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
    const db = getDb();
    if (db.logs.length > merged.logs.retention) {
      db.logs.length = merged.logs.retention;
      persist();
    }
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
    res.json(await sendSessionMessage(req.params.id, content, { traceId: req.traceId }));
  }));

  r.post('/reset-demo', wrap((req, res) => {
    resetDb();
    res.json({ ok: true });
  }));

  return r;
}