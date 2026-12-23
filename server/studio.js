import { all, find, insert, update, remove, uid, addLog, getSettings } from './store.js';
import { chat, extractJSON, normalizeLLM } from './llm.js';
import { activeVersionOf, resolveSkill } from './skills.js';
import { generateMockData } from './ai.js';
import { PLATFORM_MCP_TOOLS, buildPlatformSpec } from './platform-spec.js';
import { logCall } from './platform/logging/index.js';
import { publicBaseUrl } from './base-path.js';
import { INTERNAL_AUTH_HEADER, INTERNAL_AUTH_TOKEN } from './internal-auth.js';
import { buildAiContext } from './modules/ai/index.js';

const PORT = process.env.MOCKBRIDGE_PORT || 28790;
const PUBLIC_BASE = publicBaseUrl();
const API_BASE = `http://127.0.0.1:${PORT}/platform/v1`;
const running = new Set();

const ACTION_GUIDE = `你必须只输出一个 JSON 对象，结构如下：
{
  "reply": "给用户的中文说明，1-3 句",
  "actions": [ 动作数组 ]
}

可用动作（字段尽量精简，不要编造平台不存在的字段）：
1. create_api
   { "type":"create_api", "name":"发票列表", "path":"/invoices", "method":"GET",
     "description":"...", "apiType":"mock|connector|script",
     "mockData":[...], "wrapper":"standard",
     "scriptCode":"async function handle(ctx) { ... }", "scriptConfig":{},
     "toolName":"list_invoices", "toolDescription":"...",
     "authPluginName":"API Key", "connectorName":"上游连接器" }
2. create_connector
   { "type":"create_connector", "name":"...", "description":"...", "code":"JavaScript 源码", "config":{} }
3. create_auth_plugin
   { "type":"create_auth_plugin", "name":"...", "pluginType":"api|mcp", "code":"...", "defaultConfig":{} }
4. create_mcp_server
   { "type":"create_mcp_server", "name":"...", "slug":"...", "description":"...",
     "apiIds":[], "apiNames":[], "includeCreatedApis":true,
     "authPluginId":"auth_mcp_token", "authConfig":{"token":"mcp-demo-token"} }
5. create_doc
   { "type":"create_doc", "title":"...", "content":"Markdown", "summary":"...", "publish":true }
6. update_api
   { "type":"update_api", "id":"...", "apiType":"mock|connector|script",
     "mockData":[...], "scriptCode":"...", "description":"..." }

规则：
- 动作会按数组顺序执行，最多 10 个。
- create_api 的 path 不要带 /gw 前缀；mockData 必须是完整 JSON 数组。
- 本轮创建的 API 可以在 create_mcp_server 中用 includeCreatedApis:true 绑定。
- 引用已有资源时使用 apiNames / authPluginName / connectorName，不要猜测不存在的 ID。
- 不要在 JSON 之外输出任何内容，不要使用 Markdown 代码块。`;

function papi(path, { method = 'GET', body, traceId } = {}) {
  const headers = {
    'content-type': 'application/json',
    [INTERNAL_AUTH_HEADER]: INTERNAL_AUTH_TOKEN,
  };
  if (traceId) headers['x-trace-id'] = traceId;
  return fetch(API_BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (res) => {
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
  });
}

function slugify(value, fallback = 'item') {
  const s = String(value || '')
    .toLowerCase()
    .replace(/[\s./]+/g, '-')
    .replace(/[^a-z0-9-_]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || fallback;
}

function shortSuffix() {
  return Math.random().toString(36).slice(2, 6);
}

function uniqueApiPath(base) {
  let path = '/' + slugify(base, 'demo-' + shortSuffix());
  if (all('apis').some((a) => a.path === path && a.method === 'GET')) {
    path = `${path}-${shortSuffix()}`;
  }
  return path;
}

function uniqueMcpSlug(base) {
  let slug = slugify(base, 'ai-' + shortSuffix());
  const reserved = new Set(['platform', 'admin', 'gw', 'upstream', 'public', 'health']);
  if (reserved.has(slug) || all('mcpServers').some((s) => s.slug === slug)) {
    slug = `${slug}-${shortSuffix()}`;
  }
  return slug.slice(0, 48);
}

function getAgentLimits() {
  const agent = getSettings().agent || {};
  const clamp = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    maxSteps: clamp(agent.maxSteps, 1, 100, 10),
    maxToolCallsPerStep: clamp(agent.maxToolCallsPerStep, 1, 50, 5),
    historyLimit: clamp(agent.historyLimit, 4, 100, 12),
    timeoutMs: clamp(agent.timeoutMs, 30000, 1800000, 120000),
  };
}

function agentGuide({ maxSteps, maxToolCallsPerStep }) {
  return `你现在以 Agent Loop 模式工作：可以调用平台工具，真实创建或更新资源。

规则：
- 工具调用会立即执行并返回 JSON 结果；根据结果决定下一步，不要编造资源 ID。
- 先按需调用 platform_list_apis / platform_list_connectors / platform_list_auth_plugins / platform_list_mcp_servers 了解现状。
- 修改既有资源前先调用对应 platform_get_*，不要凭名称猜测脚本内容；API、连接器和认证 SPI 都可用对应 platform_update_* 修改。
- 创建 MCP Server 时，业务 API 放入 apiIds，平台 API 放入 platformEndpointIds；MCP 认证默认 authPluginId = "auth_mcp_token"，authConfig.token = "mcp-demo-token"。
- 需要验证接口时调用 platform_test_api。
- 每次最多调用 ${maxToolCallsPerStep} 个工具，总步数最多 ${maxSteps} 步；不要删除资源，不要修改与任务无关的资源。
- 技能内容里如果写了“输出 JSON 动作”，在 Agent Loop 模式下忽略该格式，改为调用对应工具。
- 任务完成后再用 1-3 句中文总结创建了什么、访问地址在哪里，然后停止调用工具。`;
}

const AGENT_TOOL_NAMES = new Set([
  'platform_get_spec',
  'platform_list_apis',
  'platform_get_api',
  'platform_list_connectors',
  'platform_get_connector',
  'platform_update_connector',
  'platform_list_auth_plugins',
  'platform_get_auth_plugin',
  'platform_update_auth_plugin',
  'platform_list_mcp_servers',
  'platform_get_mcp_server',
  'platform_create_api',
  'platform_update_api',
  'platform_create_connector',
  'platform_create_auth_plugin',
  'platform_create_mcp_server',
  'platform_create_doc',
  'platform_test_api',
  'platform_list_skills',
  'platform_get_skill',
  'platform_create_skill',
  'platform_update_skill',
]);

const AGENT_TOOLS = PLATFORM_MCP_TOOLS.filter((tool) => AGENT_TOOL_NAMES.has(tool.name)).map((tool) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: tool.inputSchema,
}));

function catalog(session) {
  const apis = all('apis')
    .slice(0, 25)
    .map((a) => `${a.id} | ${a.name} | ${a.method} ${a.path} | ${a.type}`);
  const connectors = all('connectors').slice(0, 15).map((c) => `${c.id} | ${c.name}`);
  const auth = all('authPlugins').filter((p) => p.enabled !== false).map((p) => `${p.id} | ${p.name} | ${p.type}`);
  const servers = all('mcpServers').slice(0, 15).map((s) => `${s.id} | ${s.name} | /mcp/${s.slug}`);
  const created = (session.resources || []).map((r) => `${r.type}:${r.name}`);
  return [
    '已有 API：' + (apis.join('\n') || '（无）'),
    '已有连接器：' + (connectors.join('\n') || '（无）'),
    '已有认证插件：' + (auth.join('\n') || '（无）'),
    '已有 MCP Server：' + (servers.join('\n') || '（无）'),
    '本次会话已创建：' + (created.join('、') || '（无）'),
  ].join('\n');
}

function buildSystem(session, agentMode = false, limits = getAgentLimits(), aiContext = null) {
  const guide = agentMode
    ? agentGuide(limits)
    : `${ACTION_GUIDE}\n\n注意：本次为 JSON 计划回退模式。技能内容中关于调用工具的描述在此模式下不适用，请按上面的 JSON 动作格式输出。`;
  return [
    '你是 MockBridge 的资源生成助手。根据用户需求，在平台上创建/更新资源，并给出简短说明。',
    guide,
    aiContext?.text ? `本资源类型上下文：\n${aiContext.text}` : '',
    `当前技能：${session.skillName}（v${session.skillVersion}）\n${session.skillContent}`,
    '平台当前资源（供引用）：\n' + catalog(session),
  ].filter(Boolean).join('\n\n');
}

function historyOf(session, limit = 12) {
  return session.messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content)
    .slice(-limit)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
}

function ensureArray(value) {
  return Array.isArray(value) ? value : [];
}

function parsePlan(text) {
  const parsed = extractJSON(text);
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.actions)) {
    return {
      reply: String(parsed.reply || '').trim() || '已完成。',
      actions: parsed.actions.filter((a) => a && typeof a === 'object' && a.type).slice(0, 10),
    };
  }
  return { reply: String(text || '').trim() || '已完成。', actions: [] };
}

const WEATHER_CONNECTOR_CODE = `// 平台内置模拟上游连接器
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
  return {
    url: '/upstream/weather',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + ctx.token },
    query: { city: ctx.request.query.city || '北京' },
    timeout: 8000
  };
}

async function parseResponse(ctx, res) {
  if (res.status !== 200) return { error: '上游返回 ' + res.status, raw: res.text };
  return {
    city: res.data.city,
    temperature: res.data.temperature + '°C',
    weather: res.data.weather,
    observedAt: res.data.observed_at
  };
}`;

const API_KEY_AUTH_CODE = `async function authenticate(ctx) {
  const key = ctx.headers['x-api-key'] || ctx.query.apiKey;
  const expected = ctx.config.key || 'demo-key-123';
  if (!key) return { ok: false, status: 401, message: '缺少 x-api-key' };
  if (key !== expected) return { ok: false, status: 403, message: '密钥无效' };
  return { ok: true, identity: { subject: 'demo-client', type: 'apiKey' } };
}`;

const SCRIPT_API_CODE = `async function handle(ctx) {
  const keyword = String(ctx.request.query.keyword || '').trim();
  const rows = [
    { id: 1, name: '示例记录 A', status: 'active' },
    { id: 2, name: '示例记录 B', status: 'active' }
  ];
  log('keyword', keyword);
  return {
    keyword,
    count: rows.length,
    items: rows.filter((row) => !keyword || row.name.includes(keyword)),
    handledAt: new Date().toISOString()
  };
}`;

const RESOURCE_SLUGS = [
  [/设备|机器|device|equipment/i, 'devices'],
  [/用户|员工|成员|user|employee/i, 'users'],
  [/订单|order|trade/i, 'orders'],
  [/发票|invoice/i, 'invoices'],
  [/工单|任务|ticket|task/i, 'tickets'],
  [/商品|产品|product|goods/i, 'products'],
  [/文章|帖子|article|post/i, 'posts'],
  [/客户|customer|client/i, 'customers'],
  [/库存|inventory|stock/i, 'inventory'],
  [/部门|department/i, 'departments'],
];

function deriveApiName(content) {
  const first = String(content || '').split(/[，,。.\n；;]/)[0] || '';
  const cleaned = first
    .replace(/^(帮我|麻烦|请|生成一个|创建一个|新建一个|设计一个|做一个|来一个|生成|创建|一个)+/g, '')
    .replace(/(接口|列表|页面|数据|服务|的)+$/g, '')
    .trim();
  return (cleaned || 'AI 生成接口').slice(0, 24);
}

function derivePathBase(content) {
  const hit = RESOURCE_SLUGS.find(([re]) => re.test(content || ''));
  if (hit) return hit[1];
  const words = String(content || '').match(/[A-Za-z][A-Za-z0-9_-]{2,}/g) || [];
  const word = words.find((w) => !/^(api|mock|demo|mcp|json|http|https|the|and|for|with)$/i.test(w));
  return word ? word.toLowerCase() : 'demo-' + shortSuffix();
}

function fallbackPlan(session, content) {
  const suffix = shortSuffix();
  const titleSource = String(content || '').replace(/\s+/g, ' ').trim();
  const apiName = deriveApiName(content);
  const path = uniqueApiPath(derivePathBase(content));
  const dataset = generateMockData(content, 8).records;
  const toolName = 'list_' + slugify(path.replace('/', '')).replace(/-/g, '_').slice(0, 40);
  const mcpSlug = uniqueMcpSlug('ai-' + suffix);
  const apiAction = {
    type: 'create_api',
    name: apiName,
    path,
    method: 'GET',
    description: '由内置技能根据描述生成',
    mockData: dataset,
    wrapper: 'standard',
    toolName,
    toolDescription: `查询${apiName}`,
  };

  if (session.skillKey === 'mock-api') {
    return {
      reply: `已生成 Mock 接口 ${path}，共 ${dataset.length} 条示例数据，可直接通过 /gw${path} 调用。`,
      actions: [apiAction],
    };
  }

  if (session.skillKey === 'mcp-server') {
    const apis = all('apis').filter((a) => a.enabled !== false).slice(0, 3);
    return {
      reply: `已创建 MCP Server，绑定 ${apis.length} 个已有 API。`,
      actions: [
        {
          type: 'create_mcp_server',
          name: `AI MCP ${suffix}`,
          slug: mcpSlug,
          description: '由内置技能生成',
          apiIds: apis.map((a) => a.id),
          authPluginId: 'auth_mcp_token',
          authConfig: { token: 'mcp-demo-token' },
        },
      ],
    };
  }

  if (session.skillKey === 'connector') {
    return {
      reply: '已生成连接器脚本（内置模拟上游：OAuth token + Bearer 调用 + 响应转换）。',
      actions: [
        {
          type: 'create_connector',
          name: `AI 连接器 ${suffix}`,
          description: titleSource.slice(0, 80),
          code: WEATHER_CONNECTOR_CODE,
          config: {},
        },
      ],
    };
  }

  if (session.skillKey === 'script-api') {
    return {
      reply: `已生成脚本 API ${path}，可在编辑器中继续修改 handle(ctx)，保存后通过 /gw${path} 或 MCP 调用。`,
      actions: [
        {
          type: 'create_api',
          apiType: 'script',
          name: apiName,
          path,
          method: 'GET',
          description: titleSource.slice(0, 120),
          scriptCode: SCRIPT_API_CODE,
          scriptConfig: {},
          scriptWrapper: 'raw',
          toolName: 'run_' + slugify(path.replace('/', '')).replace(/-/g, '_').slice(0, 40),
          toolDescription: `执行${apiName}`,
        },
      ],
    };
  }

  if (session.skillKey === 'auth-plugin') {
    return {
      reply: '已生成 API Key 认证插件（x-api-key，默认密钥 demo-key-123）。',
      actions: [
        {
          type: 'create_auth_plugin',
          name: `AI 认证 ${suffix}`,
          pluginType: 'api',
          description: titleSource.slice(0, 80),
          code: API_KEY_AUTH_CODE,
          defaultConfig: { key: 'demo-key-123' },
        },
      ],
    };
  }

  if (session.skillKey === 'full-demo') {
    const docContent = [
      `# ${apiName}`,
      '',
      '由 MockBridge 内置技能生成的业务 Demo。',
      '',
      '## Mock API',
      '',
      `GET ${PUBLIC_BASE}/gw${path}`,
      '',
      '## MCP',
      '',
      `端点：/mcp/${mcpSlug}`,
      '',
      '```mermaid',
      'flowchart LR',
      '  A[调用方] --> B(Mock API)',
      '  C[AI Agent] --> D(MCP Server)',
      '  D --> B',
      '```',
    ].join('\n');
    return {
      reply: `已生成完整 Demo：Mock 接口 ${path}、MCP Server /mcp/${mcpSlug} 与一篇接入文档。`,
      actions: [
        apiAction,
        {
          type: 'create_mcp_server',
          name: `Demo MCP ${suffix}`,
          slug: mcpSlug,
          description: '由内置技能生成',
          includeCreatedApis: true,
          authPluginId: 'auth_mcp_token',
          authConfig: { token: 'mcp-demo-token' },
        },
        {
          type: 'create_doc',
          title: `${apiName} 接入说明`,
          content: docContent,
          summary: '由 AI 资源生成会话创建',
          publish: true,
        },
      ],
    };
  }

  return {
    reply: '当前技能需要配置大模型后才能生成复杂资源。请先在设置中配置 OpenAI 或 Anthropic 协议。',
    actions: [],
  };
}

function findByName(collection, name, created = []) {
  if (!name) return null;
  const key = String(name).trim();
  return (
    created.find((x) => x.name === key) ||
    all(collection).find((x) => x.name === key || x.id === key) ||
    null
  );
}

async function executeAction(action, ctx) {
  const type = String(action.type || '');

  if (type === 'create_api') {
    const connector =
      findByName('connectors', action.connectorName, ctx.connectors) ||
      (action.connectorId ? find('connectors', action.connectorId) : null);
    const authPlugin =
      findByName('authPlugins', action.authPluginName, ctx.authPlugins) ||
      (action.authPluginId ? find('authPlugins', action.authPluginId) : null);

    const apiType = ['mock', 'connector', 'script'].includes(action.apiType)
      ? action.apiType
      : action.connectorType === 'connector' || action.connectorName || action.connectorId
        ? 'connector'
        : 'mock';
    const isConnector = apiType === 'connector';
    const isScript = apiType === 'script';
    if (isConnector && !connector) {
      throw new Error(`连接器不存在: ${action.connectorName}`);
    }
    if (isScript && !String(action.scriptCode || action.code || '').trim()) {
      throw new Error('脚本 API 需要提供 scriptCode');
    }

    let dataset = isScript ? [] : ensureArray(action.mockData);
    let generated = 0;
    if (!isConnector && !isScript && !dataset.length) {
      const prompt = action.prompt || action.description || action.name || '生成示例数据';
      const result = generateMockData(prompt, Number(action.count) || 8);
      dataset = result.records;
      generated = dataset.length;
    }

    const payload = {
      name: action.name || 'AI 生成接口',
      description: action.description || '',
      method: String(action.method || 'GET').toUpperCase(),
      path: action.path,
      type: apiType,
      tags: ensureArray(action.tags),
      enabled: true,
      authPluginId: authPlugin ? authPlugin.id : null,
      authConfig: {},
      connectorId: isConnector ? connector.id : null,
      connectorConfig: action.connectorConfig || {},
      toolName: action.toolName || '',
      toolDescription: action.toolDescription || action.description || '',
      mcpInputSchema: null,
      mock: isConnector || isScript
        ? null
        : {
            dataset,
            wrapper: action.wrapper === 'raw' ? 'raw' : 'standard',
            delay: 0,
            pagination: true,
            idField: 'id',
          },
      script: isScript
        ? {
            code: action.scriptCode || action.code,
            config: action.scriptConfig || {},
            wrapper: action.scriptWrapper === 'standard' ? 'standard' : 'raw',
            timeoutMs: Math.max(500, Math.min(Number(action.scriptTimeoutMs) || 8000, 30000)),
          }
        : null,
    };
    const created = await papi('/apis', { method: 'POST', body: payload, traceId: ctx.traceId });
    ctx.apis.push(created);
    return {
      type,
      ok: true,
      id: created.id,
      name: created.name,
      path: created.path,
      method: created.method,
      endpoint: `/gw${created.path}`,
      apiType,
      records: dataset.length,
      generated,
    };
  }

  if (type === 'create_connector') {
    const created = await papi('/connectors', {
      method: 'POST',
      body: {
        name: action.name || 'AI 连接器',
        description: action.description || '',
        code: action.code,
        config: action.config || {},
        enabled: true,
      },
      traceId: ctx.traceId,
    });
    ctx.connectors.push(created);
    return { type, ok: true, id: created.id, name: created.name, summary: '连接器已创建' };
  }

  if (type === 'create_auth_plugin') {
    const created = await papi('/auth-plugins', {
      method: 'POST',
      body: {
        name: action.name || 'AI 认证插件',
        type: action.pluginType === 'mcp' ? 'mcp' : 'api',
        description: action.description || '',
        code: action.code,
        defaultConfig: action.defaultConfig || {},
        enabled: true,
      },
      traceId: ctx.traceId,
    });
    ctx.authPlugins.push(created);
    return { type, ok: true, id: created.id, name: created.name, summary: '认证插件已创建' };
  }

  if (type === 'create_mcp_server') {
    const ids = new Set(ensureArray(action.apiIds));
    const platformEndpointIds = ensureArray(action.platformEndpointIds);
    const name = (n) => {
      const found =
        all('apis').find((a) => a.name === n || a.id === n) ||
        ctx.apis.find((a) => a.name === n || a.id === n);
      if (found) ids.add(found.id);
    };
    ensureArray(action.apiNames).forEach(name);
    if (action.includeCreatedApis) ctx.apis.forEach((a) => ids.add(a.id));
    if (!ids.size && !platformEndpointIds.length) {
      all('apis')
        .filter((a) => a.enabled !== false)
        .slice(0, 3)
        .forEach((a) => ids.add(a.id));
    }

    const authPlugin =
      findByName('authPlugins', action.authPluginName, ctx.authPlugins) ||
      (action.authPluginId ? find('authPlugins', action.authPluginId) : null);

    const slug = action.slug ? uniqueMcpSlug(action.slug) : uniqueMcpSlug(action.name || 'mcp');
    const created = await papi('/mcp-servers', {
      method: 'POST',
      body: {
        name: action.name || 'AI MCP Server',
        slug,
        description: action.description || '',
        apiIds: [...ids],
        platformEndpointIds,
        authPluginId: authPlugin ? authPlugin.id : null,
        authConfig: action.authConfig || {},
        enabled: true,
      },
      traceId: ctx.traceId,
    });
    ctx.servers.push(created);
    return {
      type,
      ok: true,
      id: created.id,
      name: created.name,
      slug: created.slug,
      endpoint: `/mcp/${created.slug}`,
      tools: ids.size + platformEndpointIds.length,
    };
  }

  if (type === 'create_doc') {
    const created = await papi('/docs', {
      method: 'POST',
      body: {
        title: action.title || 'AI 生成文档',
        content: action.content || '# 文档',
        summary: action.summary || '',
        slug: action.slug || '',
      },
      traceId: ctx.traceId,
    });
    let doc = created;
    if (action.publish) {
      doc = await papi(`/docs/${encodeURIComponent(created.id)}/publish`, { method: 'POST', traceId: ctx.traceId });
    }
    ctx.docs.push(doc);
    return {
      type,
      ok: true,
      id: doc.id,
      name: doc.title,
      slug: doc.slug,
      published: doc.status === 'published',
      publicUrl: doc.status === 'published' ? `/p/${doc.slug}` : null,
    };
  }

  if (type === 'update_api') {
    const existing = await papi(`/apis/${encodeURIComponent(action.id)}`, { traceId: ctx.traceId });
    const mock = existing.mock ? { ...existing.mock } : null;
    if (mock && action.mockData !== undefined) mock.dataset = action.mockData;
    const nextType = ['mock', 'connector', 'script'].includes(action.apiType)
      ? action.apiType
      : existing.type;
    const script = existing.script
      ? { ...existing.script, config: { ...(existing.script.config || {}) } }
      : { code: '', config: {}, wrapper: 'raw', timeoutMs: 8000 };
    if (action.scriptCode !== undefined) script.code = action.scriptCode;
    if (action.scriptConfig !== undefined) script.config = action.scriptConfig;
    if (action.scriptWrapper !== undefined) script.wrapper = action.scriptWrapper;
    if (action.scriptTimeoutMs !== undefined) script.timeoutMs = action.scriptTimeoutMs;
    const updated = await papi(`/apis/${encodeURIComponent(action.id)}`, {
      method: 'PUT',
      body: {
        name: action.name !== undefined ? action.name : existing.name,
        description: action.description !== undefined ? action.description : existing.description,
        method: action.method !== undefined ? action.method : existing.method,
        path: action.path !== undefined ? action.path : existing.path,
        type: nextType,
        tags: action.tags !== undefined ? action.tags : existing.tags,
        enabled: existing.enabled,
        authPluginId: existing.authPluginId,
        authConfig: existing.authConfig,
        connectorId: existing.connectorId,
        connectorConfig: existing.connectorConfig,
        toolName: action.toolName !== undefined ? action.toolName : existing.toolName,
        toolDescription: action.toolDescription !== undefined ? action.toolDescription : existing.toolDescription,
        mcpInputSchema: existing.mcpInputSchema || null,
        mock: nextType === 'mock' ? mock : null,
        script: nextType === 'script' ? script : null,
      },
      traceId: ctx.traceId,
    });
    return { type, ok: true, id: updated.id, name: updated.name, summary: '接口已更新' };
  }

  throw new Error(`不支持的动作类型: ${type}`);
}

async function executeActions(actions, session, traceId = null) {
  const ctx = { apis: [], connectors: [], authPlugins: [], servers: [], docs: [], traceId };
  const results = [];
  for (const action of actions.slice(0, 10)) {
    try {
      const result = await executeAction(action, ctx);
      results.push(result);
    } catch (err) {
      results.push({ type: action.type, ok: false, name: action.name || action.title, error: err.message });
    }
  }
  return { results, ctx };
}

async function executeAgentTool(name, args = {}, ctx = {}) {
  if (name === 'platform_list_apis') {
    return {
      ok: true,
      apis: all('apis')
        .slice(0, 50)
        .map((a) => ({
          id: a.id,
          name: a.name,
          method: a.method,
          path: a.path,
          type: a.type,
          toolName: a.toolName,
          authPluginId: a.authPluginId,
        })),
    };
  }

  if (name === 'platform_list_connectors') {
    return {
      ok: true,
      connectors: all('connectors').map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        enabled: c.enabled !== false,
      })),
    };
  }

  if (name === 'platform_get_connector') {
    return { ok: true, ...(await papi(`/connectors/${encodeURIComponent(args.id)}`, { traceId: ctx.traceId })) };
  }

  if (name === 'platform_update_connector') {
    const existing = await papi(`/connectors/${encodeURIComponent(args.id)}`, { traceId: ctx.traceId });
    const updated = await papi(`/connectors/${encodeURIComponent(args.id)}`, {
      method: 'PUT',
      body: {
        name: args.name !== undefined ? args.name : existing.name,
        description: args.description !== undefined ? args.description : existing.description,
        code: args.code !== undefined ? args.code : existing.code,
        config: args.config !== undefined ? args.config : existing.config,
        enabled: args.enabled !== undefined ? args.enabled : existing.enabled,
      },
      traceId: ctx.traceId,
    });
    return { ok: true, type: 'update_connector', ...updated };
  }

  if (name === 'platform_list_auth_plugins') {
    return {
      ok: true,
      authPlugins: all('authPlugins').map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        enabled: p.enabled !== false,
      })),
    };
  }

  if (name === 'platform_get_auth_plugin') {
    return { ok: true, ...(await papi(`/auth-plugins/${encodeURIComponent(args.id)}`, { traceId: ctx.traceId })) };
  }

  if (name === 'platform_update_auth_plugin') {
    const existing = await papi(`/auth-plugins/${encodeURIComponent(args.id)}`, { traceId: ctx.traceId });
    const updated = await papi(`/auth-plugins/${encodeURIComponent(args.id)}`, {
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
      traceId: ctx.traceId,
    });
    return { ok: true, type: 'update_auth_plugin', ...updated };
  }

  if (name === 'platform_list_mcp_servers') {
    return {
      ok: true,
      mcpServers: all('mcpServers').map((s) => ({
        id: s.id,
        name: s.name,
        slug: s.slug,
        apiIds: s.apiIds,
        authPluginId: s.authPluginId,
        enabled: s.enabled !== false,
      })),
    };
  }

  if (name === 'platform_get_spec') {
    const spec = buildPlatformSpec({ baseUrl: PUBLIC_BASE });
    return {
      ok: true,
      platformApiVersion: spec.platformApiVersion,
      basePath: spec.basePath,
      gatewayBase: spec.gatewayBase,
      objects: Object.fromEntries(
        Object.entries(spec.objects).map(([key, value]) => [
          key,
          { description: value.description, fields: Object.keys(value.fields) },
        ])
      ),
      endpoints: spec.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path} — ${endpoint.summary}`),
      tools: spec.mcp.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        params: Object.keys(tool.inputSchema?.properties || {}),
      })),
      examples: spec.examples,
    };
  }

  if (name === 'platform_get_api') {
    const api = all('apis').find((item) => item.id === args.id);
    if (!api) throw new Error('API 不存在');
    const dataset = api.mock?.dataset || [];
    return {
      ok: true,
      id: api.id,
      name: api.name,
      description: api.description,
      method: api.method,
      path: api.path,
      type: api.type,
      enabled: api.enabled,
      authPluginId: api.authPluginId,
      toolName: api.toolName,
      toolDescription: api.toolDescription,
      connectorId: api.connectorId,
      script: api.script
        ? {
            code: api.script.code,
            config: api.script.config,
            wrapper: api.script.wrapper,
            timeoutMs: api.script.timeoutMs,
          }
        : null,
      mock: api.mock
        ? {
            wrapper: api.mock.wrapper,
            pagination: api.mock.pagination,
            records: dataset.length,
            fields: Object.keys(dataset[0] || {}),
            sample: dataset.slice(0, 2),
          }
        : null,
      mcpInputSchema: api.mcpInputSchema || null,
    };
  }

  if (name === 'platform_get_mcp_server') {
    const server = all('mcpServers').find((item) => item.id === args.id);
    if (!server) throw new Error('MCP Server 不存在');
    const apis = (server.apiIds || [])
      .map((id) => all('apis').find((api) => api.id === id))
      .filter(Boolean)
      .map((api) => ({
        id: api.id,
        name: api.name,
        method: api.method,
        path: api.path,
        toolName: api.toolName,
      }));
    return {
      ok: true,
      id: server.id,
      name: server.name,
      slug: server.slug,
      description: server.description,
      endpoint: `/mcp/${server.slug}`,
      authPluginId: server.authPluginId,
      authConfig: server.authConfig,
      enabled: server.enabled !== false,
      apis,
      platformEndpointIds: server.platformEndpointIds || [],
      platformTools: (server.platformEndpointIds || []).length,
    };
  }

  if (name === 'platform_list_skills') {
    return {
      ok: true,
      skills: all('skills').map((skill) => {
        const active =
          skill.versions.find((v) => v.version === skill.activeVersion) ||
          skill.versions[skill.versions.length - 1];
        return {
          id: skill.id,
          key: skill.key,
          name: skill.name,
          description: skill.description,
          builtin: Boolean(skill.builtin),
          enabled: skill.enabled !== false,
          activeVersion: skill.activeVersion,
          latestVersion: skill.latestVersion,
          versionCount: skill.versions.length,
          preset: Boolean(active && active.preset),
        };
      }),
    };
  }

  if (name === 'platform_get_skill') {
    const skill = find('skills', args.id);
    if (!skill) throw new Error('技能不存在');
    const active =
      skill.versions.find((v) => v.version === skill.activeVersion) ||
      skill.versions[skill.versions.length - 1];
    return {
      ok: true,
      id: skill.id,
      key: skill.key,
      name: skill.name,
      description: skill.description,
      tags: skill.tags,
      builtin: Boolean(skill.builtin),
      enabled: skill.enabled !== false,
      activeVersion: skill.activeVersion,
      latestVersion: skill.latestVersion,
      activeContent: active ? active.content : '',
      versions: skill.versions.map((v) => ({
        version: v.version,
        note: v.note,
        builtin: Boolean(v.builtin),
        preset: Boolean(v.preset),
        createdAt: v.createdAt,
      })),
    };
  }

  if (name === 'platform_create_skill') {
    const created = await papi('/skills', {
      method: 'POST',
      body: {
        name: args.name,
        key: args.key,
        description: args.description || '',
        content: args.content,
        tags: args.tags || [],
        preset: Boolean(args.preset),
      },
      traceId: ctx.traceId,
    });
    return {
      ok: true,
      type: 'create_skill',
      id: created.id,
      name: created.name,
      key: created.key,
      activeVersion: created.activeVersion,
      versionCount: created.versions?.length || 1,
    };
  }

  if (name === 'platform_update_skill') {
    const updated = await papi(`/skills/${encodeURIComponent(args.id)}`, {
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
      traceId: ctx.traceId,
    });
    return {
      ok: true,
      type: 'update_skill',
      id: updated.id,
      name: updated.name,
      key: updated.key,
      activeVersion: updated.activeVersion,
      latestVersion: updated.latestVersion,
      versionCount: updated.versions?.length || 0,
    };
  }

  if (name === 'platform_create_api') {
    const rest = { ...args };
    const apiType = rest.type;
    delete rest.type;
    if (apiType) rest.apiType = apiType;
    return executeAction({ ...rest, type: 'create_api' }, ctx);
  }

  if (name === 'platform_update_api') {
    return executeAction({ ...args, type: 'update_api' }, ctx);
  }

  if (name === 'platform_create_connector') {
    return executeAction({ ...args, type: 'create_connector' }, ctx);
  }

  if (name === 'platform_create_auth_plugin') {
    const pluginType = args.pluginType || (args.type === 'mcp' ? 'mcp' : 'api');
    const rest = { ...args };
    delete rest.type;
    delete rest.pluginType;
    return executeAction({ ...rest, type: 'create_auth_plugin', pluginType }, ctx);
  }

  if (name === 'platform_create_mcp_server') {
    const apiIds =
      Array.isArray(args.apiIds) && args.apiIds.length
        ? args.apiIds
        : ctx.apis.map((a) => a.id);
    let authPluginId = args.authPluginId;
    let authConfig = args.authConfig;
    if (!authPluginId && find('authPlugins', 'auth_mcp_token')) {
      authPluginId = 'auth_mcp_token';
      authConfig = authConfig || { token: 'mcp-demo-token' };
    }
    return executeAction(
      {
        ...args,
        apiIds,
        platformEndpointIds: Array.isArray(args.platformEndpointIds) ? args.platformEndpointIds : [],
        authPluginId,
        authConfig,
        includeCreatedApis: args.includeCreatedApis !== false,
        type: 'create_mcp_server',
      },
      ctx
    );
  }

  if (name === 'platform_create_doc') {
    return executeAction({ ...args, type: 'create_doc' }, ctx);
  }

  if (name === 'platform_test_api') {
    const result = await papi(`/apis/${encodeURIComponent(args.id)}/execute`, {
      method: 'POST',
      body: { query: args.query || {}, body: args.body, withAuth: false },
      traceId: ctx.traceId,
    });
    return { ok: result.ok !== false, type: 'test_api', ...result };
  }

  throw new Error('未知工具: ' + name);
}

/**
 * Agent Loop：模型原生工具调用 → 执行平台工具 → 结果回灌 → 继续，直到不再调用工具。
 * 每一步、每次工具调用都会写入会话，便于排查。
 */
export async function runAgentLoop({
  session,
  messages,
  config,
  maxSteps,
  maxToolCallsPerStep,
  timeoutMs,
  traceId = null,
  noPersistLogs = false,
  aiContext = null,
}) {
  const defaults = getAgentLimits();
  const stepLimit = Math.min(100, Math.max(1, Number(maxSteps) || defaults.maxSteps));
  const toolLimit = Math.min(50, Math.max(1, Number(maxToolCallsPerStep) || defaults.maxToolCallsPerStep));
  const requestTimeout = Math.min(1800000, Math.max(30000, Number(timeoutMs) || defaults.timeoutMs));
  const ctx = { apis: [], connectors: [], authPlugins: [], servers: [], docs: [], traceId };
  const persistLog = noPersistLogs ? () => {} : logCall;
  const steps = [];
  const internal = messages.map((m) => ({ role: m.role, content: m.content }));
  let finalText = '';
  let lastText = '';
  let notice = null;
  let interrupted = false;
  let maxReached = false;
  let meta = {};
  const started = Date.now();

  for (let stepIndex = 0; stepIndex < stepLimit; stepIndex += 1) {
    let response;
    try {
      response = await chat(internal, {
        system: buildSystem(session, true, {
          maxSteps: stepLimit,
          maxToolCallsPerStep: toolLimit,
        }, aiContext),
        tools: AGENT_TOOLS,
        temperature: 0.2,
        maxTokens: 4096,
        timeout: requestTimeout,
        config,
      });
    } catch (err) {
      if (steps.length === 0) throw err;
      interrupted = true;
      notice = `Agent Loop 在第 ${stepIndex + 1} 步中断：${err.message}。已创建部分资源，可继续发消息。`;
      break;
    }

    meta = { protocol: response.protocol, model: response.model };
    const calls = Array.isArray(response.toolCalls) ? response.toolCalls : [];
    const step = { index: stepIndex + 1, text: response.text || '', calls: [] };
    steps.push(step);
    if (response.text) lastText = response.text;
    internal.push({ role: 'assistant', content: response.text || '', toolCalls: calls });

    if (!calls.length) {
      const plan = parsePlan(response.text);
      if (plan.actions.length) {
        notice = notice || '模型未使用工具调用，已执行其返回的 JSON 计划。';
        for (const action of plan.actions.slice(0, 10)) {
          const startedAction = Date.now();
          let output;
          try {
            output = await executeAction(action, ctx);
          } catch (err) {
            output = { ok: false, type: action.type, error: err.message };
          }
          const ok = output.ok !== false;
          step.calls.push({
            name: action.type,
            args: action,
            ok,
            result: output,
            ms: Date.now() - startedAction,
          });
          persistLog({
            kind: 'agent',
            traceId,
            sessionId: session.id,
            skillName: session.skillName,
            toolName: action.type,
            status: ok ? 200 : 500,
            duration: Date.now() - startedAction,
            request: { arguments: action },
            response: output,
            note: 'JSON 计划回退',
          });
        }
        finalText = plan.reply || '已完成。';
        break;
      }
      finalText = response.text || '';
      break;
    }

    const executed = calls.slice(0, toolLimit);
    const skipped = calls.slice(toolLimit);
    if (skipped.length) notice = `单步工具调用超过 ${toolLimit} 个，已跳过部分调用。`;

    for (const call of executed) {
      const startedCall = Date.now();
      let output;
      try {
        output = await executeAgentTool(call.name, call.args || {}, ctx);
      } catch (err) {
        output = { ok: false, type: 'error', error: err.message };
      }
      const ok = output.ok !== false;
      const callRecord = {
        name: call.name,
        args: call.args || {},
        ok,
        result: output,
        ms: Date.now() - startedCall,
      };
      step.calls.push(callRecord);
      persistLog({
        kind: 'agent',
        traceId,
        sessionId: session.id,
        skillName: session.skillName,
        toolName: call.name,
        status: ok ? 200 : 500,
        duration: callRecord.ms,
        subject: session.skillName,
        request: { arguments: callRecord.args },
        response: output,
        note: output?.summary || output?.error || null,
      });
      internal.push({
        role: 'tool',
        toolCallId: call.id,
        name: call.name,
        content: JSON.stringify(output).slice(0, 12000),
        isError: !ok,
      });
    }

    for (const call of skipped) {
      const output = { ok: false, error: `单步最多执行 ${toolLimit} 个工具调用，已跳过` };
      step.calls.push({ name: call.name, args: call.args || {}, ok: false, result: output, ms: 0 });
      persistLog({
        kind: 'agent',
        traceId,
        sessionId: session.id,
        skillName: session.skillName,
        toolName: call.name,
        status: 500,
        duration: 0,
        request: { arguments: call.args || {} },
        response: output,
        note: output.error,
      });
      internal.push({
        role: 'tool',
        toolCallId: call.id,
        name: call.name,
        content: JSON.stringify(output),
        isError: true,
      });
    }

    if (stepIndex === stepLimit - 1) {
      maxReached = true;
      notice =
        notice ||
        `已达到最大步骤（${stepLimit}），可在「配置中心 → Agent Loop」调高上限后继续发消息。`;
    }
  }

  const results = [];
  for (const step of steps) {
    for (const call of step.calls || []) {
      if (call.ok && typeof call.result?.type === 'string' && call.result.type.startsWith('create_')) {
        results.push(call.result);
      }
    }
  }

  if (!finalText) {
    if (interrupted || maxReached) {
      finalText = results.length
        ? `已完成 ${results.length} 个资源创建。${notice || ''}`
        : notice || 'Agent 未能完成本次任务。';
    } else {
      finalText = results.length ? `已完成 ${results.length} 个资源创建。` : lastText || '已完成。';
    }
  }

  const toolCallCount = steps.reduce((n, step) => n + (step.calls?.length || 0), 0);
  return {
    ctx,
    steps,
    results,
    finalText,
    notice,
    interrupted,
    maxReached,
    meta: {
      ...meta,
      steps: steps.length,
      toolCalls: toolCallCount,
      maxSteps: stepLimit,
      maxToolCallsPerStep: toolLimit,
      ms: Date.now() - started,
    },
  };
}

function resourcesFrom(results) {
  const map = new Map();
  for (const r of results) {
    if (!r.ok || !r.id) continue;
    const type = r.type === 'create_api' ? 'api'
      : r.type === 'create_connector' ? 'connector'
      : r.type === 'create_auth_plugin' ? 'auth-plugin'
      : r.type === 'create_mcp_server' ? 'mcp-server'
      : r.type === 'create_doc' ? 'doc'
      : r.type === 'create_skill' || r.type === 'update_skill' ? 'skill'
      : null;
    if (!type) continue;
    map.set(`${type}:${r.id}`, {
      type,
      id: r.id,
      name: r.name,
      path: r.path,
      endpoint: r.endpoint,
      slug: r.slug,
      publicUrl: r.publicUrl,
      ok: true,
    });
  }
  return [...map.values()];
}

/* ------------------------------- sessions ------------------------------- */

export function listSessions() {
  return all('sessions').map((s) => {
    const last = [...(s.messages || [])].reverse().find((m) => m.content);
    return {
      id: s.id,
      title: s.title,
      skillId: s.skillId,
      skillKey: s.skillKey,
      skillName: s.skillName,
      skillVersion: s.skillVersion,
      messageCount: (s.messages || []).length,
      resourceCount: (s.resources || []).length,
      lastSource: s.lastSource || null,
      preview: last ? String(last.content).slice(0, 80) : '',
      updatedAt: s.updatedAt,
      createdAt: s.createdAt,
    };
  });
}

export function getSession(id) {
  const session = find('sessions', id);
  if (!session) throw new Error('会话不存在');
  return session;
}

export function createSession({ skillId, skillKey, title } = {}) {
  const skill = resolveSkill({ skillId, skillKey });
  if (!skill) throw new Error('技能不存在');
  if (skill.enabled === false) throw new Error('技能已停用');
  const active = activeVersionOf(skill);
  if (!active) throw new Error('技能没有可用版本');
  const trimmed = String(title || '').trim();
  const session = {
    id: uid('sess'),
    title: trimmed || skill.name,
    titleAuto: !trimmed,
    skillId: skill.id,
    skillKey: skill.key,
    skillName: skill.name,
    skillVersion: active.version,
    skillContent: active.content,
    messages: [],
    resources: [],
    lastSource: null,
  };
  return insert('sessions', session);
}

export function renameSession(id, title) {
  const session = find('sessions', id);
  if (!session) throw new Error('会话不存在');
  const next = String(title || '').trim();
  if (!next) throw new Error('标题不能为空');
  return update('sessions', id, { title: next, titleAuto: false });
}

export function deleteSession(id) {
  return remove('sessions', id);
}

/**
 * 发送一条消息：调用大模型（或内置技能），执行动作，持久化消息与资源。
 */
export async function sendSessionMessage(id, content, options = {}) {
  const session = find('sessions', id);
  if (!session) throw new Error('会话不存在');
  const text = String(content || '').trim();
  if (!text) throw new Error('消息不能为空');
  if (running.has(id)) throw new Error('该会话正在生成中，请稍候');

  running.add(id);
  try {
    const userMessage = {
      id: uid('msg'),
      role: 'user',
      content: text,
      at: new Date().toISOString(),
      traceId: options.traceId || null,
    };
    const messages = [...session.messages, userMessage];
    const limits = getAgentLimits();
    const history = historyOf({ ...session, messages }, limits.historyLimit);
    const contextKind =
      session.skillKey === 'connector'
        ? 'connector'
        : session.skillKey === 'auth-plugin'
          ? 'auth'
          : session.skillKey === 'mock-api'
            ? 'mock'
            : 'script';
    const aiContext = buildAiContext({
      kind: contextKind,
      prompt: text,
      docIds: options.contextDocIds || [],
    });

    const configured = normalizeLLM(getSettings().llm || {});
    const llmReady = Boolean(configured.baseUrl && configured.model);

    let agent = null;
    let plan = null;
    let source = 'builtin';
    let meta = {};
    let notice = null;
    let results = [];

    if (llmReady) {
      try {
        agent = await runAgentLoop({
          session,
          messages: history,
          config: getSettings().llm,
          maxSteps: limits.maxSteps,
          maxToolCallsPerStep: limits.maxToolCallsPerStep,
          timeoutMs: limits.timeoutMs,
          traceId: options.traceId || null,
          aiContext,
        });
        source = agent.interrupted ? 'agent-partial' : 'agent';
        notice = agent.notice || null;
        meta = agent.meta || {};
        results = agent.results || [];
      } catch (err) {
        // 首步就失败，退回到一次性 JSON 计划，再失败则用内置技能
        try {
          const legacy = await chat(history, {
            system: buildSystem(session, false, limits, aiContext),
            temperature: 0.3,
            maxTokens: 4096,
            timeout: limits.timeoutMs,
            config: getSettings().llm,
          });
          plan = parsePlan(legacy.text);
          source = 'llm';
          meta = { protocol: legacy.protocol, model: legacy.model, ms: legacy.ms };
        } catch (err2) {
          plan = fallbackPlan(session, text);
          source = 'builtin-fallback';
          notice =
            'Agent Loop 调用失败：' +
            err.message +
            (err2 && err2.message ? '；一次性规划也失败：' + err2.message : '') +
            '，已使用内置技能生成。';
          meta = { protocol: configured.protocol, model: configured.model, error: err.message };
        }
      }
    } else {
      plan = fallbackPlan(session, text);
      source = 'builtin';
      notice = '未配置大模型，本次使用内置技能生成。';
    }

    if (plan) {
      const executed = await executeActions(plan.actions || [], session, options.traceId || null);
      results = executed.results;
    }

    const failedCalls = (agent?.steps || []).reduce(
      (count, step) => count + (step.calls || []).filter((call) => !call.ok).length,
      0
    );
    const toolCalls = agent?.meta?.toolCalls || 0;

    const contentOut = agent
      ? agent.finalText || (results.length ? `已创建 ${results.length} 个资源。` : 'Agent 已完成。')
      : plan.reply || '';

    const resources = [...new Map(
      [...(session.resources || []), ...resourcesFrom(results)].map((r) => [`${r.type}:${r.id}`, r])
    ).values()];

    const assistantMessage = {
      id: uid('msg'),
      role: 'assistant',
      content: contentOut,
      actions: plan?.actions || [],
      results,
      steps: agent?.steps || null,
      source,
      notice,
      meta,
      context: aiContext
        ? {
            kind: aiContext.kind,
            docs: aiContext.docs,
            checks: aiContext.checks,
          }
        : null,
      traceId: options.traceId || null,
      at: new Date().toISOString(),
    };

    let title = session.title;
    let titleAuto = session.titleAuto;
    if (titleAuto && messages.filter((m) => m.role === 'user').length === 1) {
      title = text.replace(/\s+/g, ' ').slice(0, 30);
      titleAuto = false;
    }

    const updated = update('sessions', id, {
      messages: [...messages, assistantMessage],
      resources,
      lastSource: source,
      title,
      titleAuto,
    });

    addLog({
      kind: 'studio',
      traceId: options.traceId || null,
      sessionId: id,
      skillName: session.skillName,
      status: agent?.interrupted || failedCalls ? 500 : 200,
      duration: meta?.ms,
      note: `${source} · ${results.length} 个资源 · ${toolCalls} 次工具 · ${failedCalls} 次失败`,
    });

    return updated;
  } finally {
    running.delete(id);
  }
}
