import { createDefaultSkills } from './skill-defaults.js';
import { createDefaultRoles } from './platform/security/permissions.js';

const now = new Date().toISOString();

const users = [
  { id: 1, name: '陈思远', email: 'chensiyuan@example.com', phone: '13801234567', department: '产品研发中心', role: '前端工程师', status: 'active', lastLoginAt: '2026-11-22 09:41:20' },
  { id: 2, name: '林知夏', email: 'linzhixia@example.com', phone: '13912345678', department: '产品研发中心', role: '后端工程师', status: 'active', lastLoginAt: '2026-11-22 10:02:11' },
  { id: 3, name: '周砚舟', email: 'zhouyanzhou@example.com', phone: '13723456789', department: '数据平台部', role: '数据工程师', status: 'active', lastLoginAt: '2026-11-21 18:20:45' },
  { id: 4, name: '苏晚晴', email: 'suwanqing@example.com', phone: '13634567890', department: '客户成功部', role: '客户成功经理', status: 'active', lastLoginAt: '2026-11-22 08:15:09' },
  { id: 5, name: '许墨白', email: 'xumobai@example.com', phone: '13545678901', department: '产品研发中心', role: '架构师', status: 'active', lastLoginAt: '2026-11-20 14:33:52' },
  { id: 6, name: '沈清和', email: 'shenqinghe@example.com', phone: '13456789012', department: '设计体验部', role: '交互设计师', status: 'active', lastLoginAt: '2026-11-22 11:08:30' },
  { id: 7, name: '顾昭', email: 'guzhao@example.com', phone: '13367890123', department: '销售中心', role: '大客户经理', status: 'disabled', lastLoginAt: '2026-10-30 16:44:12' },
  { id: 8, name: '叶清欢', email: 'yeqinghuan@example.com', phone: '13278901234', department: '产品研发中心', role: '测试工程师', status: 'active', lastLoginAt: '2026-11-22 09:12:44' },
  { id: 9, name: '江叙白', email: 'jiangxubai@example.com', phone: '13189012345', department: '运维保障部', role: 'SRE 工程师', status: 'active', lastLoginAt: '2026-11-21 23:59:01' },
  { id: 10, name: '温以宁', email: 'wenyining@example.com', phone: '13090123456', department: '财务共享中心', role: '财务分析师', status: 'active', lastLoginAt: '2026-11-19 15:26:37' },
  { id: 11, name: '陆时衍', email: 'lushiyan@example.com', phone: '18801234567', department: '数据平台部', role: '算法工程师', status: 'active', lastLoginAt: '2026-11-22 10:48:15' },
  { id: 12, name: '白露', email: 'bailu@example.com', phone: '18912345678', department: '人力资源部', role: 'HRBP', status: 'active', lastLoginAt: '2026-11-21 17:03:29' },
];

const orders = [
  { orderNo: 'SO20261122001', customer: '杭州云启科技有限公司', amount: 128600.0, status: 'paid', channel: '直销', createdAt: '2026-11-22 09:20:11' },
  { orderNo: 'SO20261122002', customer: '深圳前海智联科技有限公司', amount: 86400.5, status: 'pending', channel: '渠道', createdAt: '2026-11-22 10:05:42' },
  { orderNo: 'SO20261121007', customer: '上海临港数字科技有限公司', amount: 245000.0, status: 'paid', channel: '直销', createdAt: '2026-11-21 16:33:08' },
  { orderNo: 'SO20261121005', customer: '北京中科星河信息技术有限公司', amount: 56800.0, status: 'refunded', channel: '线上商城', createdAt: '2026-11-21 11:12:30' },
  { orderNo: 'SO20261120012', customer: '成都天府软件服务有限公司', amount: 42000.0, status: 'paid', channel: '渠道', createdAt: '2026-11-20 14:48:55' },
  { orderNo: 'SO20261120008', customer: '苏州工业园智能制造有限公司', amount: 173500.8, status: 'shipped', channel: '直销', createdAt: '2026-11-20 09:02:19' },
  { orderNo: 'SO20261119003', customer: '广州南沙跨境贸易有限公司', amount: 9900.0, status: 'cancelled', channel: '线上商城', createdAt: '2026-11-19 20:37:41' },
  { orderNo: 'SO20261119001', customer: '南京江北新区数据服务有限公司', amount: 67200.0, status: 'paid', channel: '渠道', createdAt: '2026-11-19 08:55:06' },
];

const apiKeyAuthCode = `// 认证插件：API Key
// 契约：实现 authenticate(ctx)，返回 { ok, identity } 或 { ok:false, status, message }
// ctx 字段：headers / query / body / method / path / api / config / log

async function authenticate(ctx) {
  const raw = ctx.headers['x-api-key']
    || ctx.query.apiKey
    || (ctx.headers.authorization || '').replace(/^Bearer\\s+/i, '');

  const allowed = String(ctx.config.keys || 'demo-key-123')
    .split(',').map(s => s.trim()).filter(Boolean);

  log('收到 API Key:', raw ? raw.slice(0, 6) + '***' : '(空)');

  if (!raw) {
    return { ok: false, status: 401, message: '缺少 API Key，请通过 x-api-key 请求头传入' };
  }
  if (!allowed.includes(raw)) {
    return { ok: false, status: 403, message: 'API Key 无效' };
  }
  return {
    ok: true,
    identity: { subject: 'key:' + raw.slice(0, 6), type: 'apiKey', scopes: ['read'] }
  };
}`;

const jwtAuthCode = `// 认证插件：JWT (HS256)
// 在"配置"中填写 secret，客户端携带 Authorization: Bearer <jwt>
// 可用 utils.hmacSha256 / utils.base64UrlEncode 自行签发测试 Token

async function authenticate(ctx) {
  const auth = ctx.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, message: '缺少 Bearer Token' };

  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, status: 401, message: 'JWT 结构不合法' };

  const secret = ctx.config.secret || 'mockbridge-secret';
  const expected = utils.hmacSha256(parts[0] + '.' + parts[1], secret, 'base64url');
  if (expected !== parts[2]) {
    return { ok: false, status: 401, message: 'JWT 签名校验失败' };
  }

  let payload;
  try { payload = JSON.parse(utils.base64UrlDecode(parts[1])); }
  catch (e) { return { ok: false, status: 401, message: 'JWT payload 解析失败' }; }

  if (payload.exp && Date.now() / 1000 > payload.exp) {
    return { ok: false, status: 401, message: 'Token 已过期' };
  }

  log('校验通过，subject =', payload.sub || '(未设置)');
  return {
    ok: true,
    identity: { subject: payload.sub || 'jwt-user', type: 'jwt', scopes: payload.scopes || [] }
  };
}`;

const mcpTokenAuthCode = `// MCP 认证插件：固定 Token
// 客户端配置（Claude Desktop / Cursor / mcp-inspector）：
//   headers: { "Authorization": "Bearer mcp-demo-token" }
// 也可通过 x-mcp-token 请求头或 token 查询参数传入

async function authenticate(ctx) {
  const auth = ctx.headers.authorization || '';
  const token = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : (ctx.headers['x-mcp-token'] || ctx.query.token || '');

  const expected = ctx.config.token || 'mcp-demo-token';
  log('MCP 认证: server =', ctx.server && ctx.server.slug, '| token =', token ? '***' : '(空)');

  if (!token) {
    return { ok: false, status: 401, message: '缺少 MCP 访问令牌' };
  }
  if (token !== expected) {
    return { ok: false, status: 403, message: 'MCP 访问令牌无效' };
  }
  return { ok: true, identity: { subject: 'mcp-client', type: 'mcpToken' } };
}`;

const weatherConnectorCode = `// 连接器：模拟外部天气系统（演示 OAuth 取 token + Bearer 调用）
// 契约：buildRequest(ctx) 必需；fetchToken / parseResponse 可选
// 平台支持相对地址：http.request 会自动以平台地址为基准补全
// ctx.request 为入站请求；ctx.token 为 fetchToken 的缓存结果；ctx.config 为连接器配置

async function fetchToken(ctx) {
  const res = await http.request({
    url: '/upstream/oauth/token',
    method: 'POST',
    body: {
      appKey: ctx.config.appKey || 'demo-app',
      appSecret: ctx.config.appSecret || 'demo-secret'
    },
    timeout: 6000
  });
  if (res.status !== 200) {
    throw new Error('获取 access_token 失败: HTTP ' + res.status);
  }
  log('获取 access_token 成功，expires_in =', res.data.expires_in);
  return { token: res.data.access_token, ttl: res.data.expires_in };
}

async function buildRequest(ctx) {
  const city = String(ctx.request.query.city || ctx.config.defaultCity || '北京');
  log('查询城市:', city, '| token 前缀:', (ctx.token || '').slice(0, 8) + '...');
  return {
    url: '/upstream/weather',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + ctx.token },
    query: { city: city },
    timeout: 8000
  };
}

async function parseResponse(ctx, res) {
  if (res.status !== 200) {
    return { error: '上游返回 HTTP ' + res.status, raw: res.text };
  }
  return {
    city: res.data.city,
    temperature: res.data.temperature + '°C',
    humidity: res.data.humidity + '%',
    windSpeed: res.data.wind_speed + ' km/h',
    weather: res.data.weather,
    observedAt: res.data.observed_at,
    source: 'MockBridge 内置模拟上游'
  };
}`;

const postConnectorCode = `// 连接器：JSONPlaceholder 文章列表（演示 token 缓存）
// fetchToken 返回值会被平台缓存，ttl 单位为秒

async function fetchToken(ctx) {
  log('模拟向鉴权中心换取 access_token ...');
  return { token: 'demo-token-' + Date.now(), ttl: 60 };
}

async function buildRequest(ctx) {
  const limit = Number(ctx.request.query.limit || 5);
  log('使用 token:', ctx.token ? '已注入' : '无');
  return {
    url: 'https://jsonplaceholder.typicode.com/posts',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + (ctx.token || 'none') },
    query: { _limit: Math.max(1, Math.min(limit, 20)) },
    timeout: 8000
  };
}

async function parseResponse(ctx, res) {
  if (!Array.isArray(res.data)) {
    return { error: '上游返回 HTTP ' + res.status, raw: res.text };
  }
  return {
    count: res.data.length,
    items: res.data.map(item => ({ id: item.id, title: item.title }))
  };
}`;

const quickStartDoc = `# MockBridge 快速开始

MockBridge 是面向 **快速 Demo 与联调** 的集成 Mock 平台：Mock API、在线脚本 API、外部接口连接器、MCP Server、统一认证与在线脚本，一处置办。

## 能力全景

\`\`\`mermaid
flowchart LR
  A[前端 / 测试脚本] -->|HTTP| B(API 网关)
  Agent[AI Agent / MCP Client] -->|Streamable HTTP| M(MCP Server)
  B --> AUTH1{API 认证 SPI}
  M --> AUTH2{MCP 认证 SPI}
  AUTH1 --> C{Mock 引擎}
  AUTH1 --> S{脚本 API}
  AUTH1 --> D(连接器脚本)
  C --> E[(Mock 数据集)]
  S -->|HTTP| G[外部系统 API]
  D -->|HTTP| F[外部系统 API]
  subgraph 统一运行时
    AUTH1
    AUTH2
    C
    S
    D
  end
\`\`\`

## 三步跑通一个接口

1. 在 **API 管理** 中新建接口，填写路径（如 \`/users\`）与方法；
2. 选择接口类型：Mock、脚本或连接器；
3. Mock 可直接用 AI 生成、Excel 导入或粘贴 JSON；脚本用 \`handle(ctx)\` 编写逻辑；连接器负责第三方认证与字段映射；
4. 复制调用地址，带上认证凭据即可访问。

\`\`\`bash
curl "http://localhost:28790/gw/users?__page=1&__size=3" \\
  -H "x-api-key: demo-key-123"
\`\`\`

> 默认 HTTP 端口：\`28790\`；管理台开发端口：\`5173\`。

## 响应包裹约定

| 模式 | 说明 | 示例 |
| --- | --- | --- |
| raw | 直接返回数据 | \`[{"id":1}]\` |
| standard | 统一包裹 | \`{"code":0,"message":"success","data":[...]}\` |

分页参数支持 \`__page\` / \`__size\`，错误注入使用 \`__status=500\`，延迟注入使用 \`__delay=800\`。

## 认证怎么接

平台把认证抽象为 **在线脚本 SPI**：认证脚本只需实现 \`authenticate(ctx)\`，返回 \`{ ok, identity }\` 即可。不同接口、不同 MCP Server 可各自选择认证插件，互不影响。修改脚本后即时生效，无需重启。

\`\`\`javascript
async function authenticate(ctx) {
  const token = ctx.headers['x-api-key'];
  return token === 'demo-key-123'
    ? { ok: true, identity: { subject: 'demo' } }
    : { ok: false, status: 401, message: '凭据无效' };
}
\`\`\`

## 把接口开放为 MCP

1. 创建一个 **MCP Server**，勾选要开放的一组 API；
2. 选择 MCP 认证插件；
3. 用任意 MCP 客户端连接 \`http://localhost:28790/mcp/<slug>\`。

\`\`\`json
{
  "mcpServers": {
    "user-center": {
      "type": "http",
      "url": "http://localhost:28790/mcp/user-center",
      "headers": { "Authorization": "Bearer mcp-demo-token" }
    }
  }
}
\`\`\`

## 在线脚本调试

脚本 API、连接器、认证与 MCP 认证全部支持 **在线编辑 + 调试**。编辑器可载入模板，保存后构造测试上下文执行并查看日志、返回值与耗时。

脚本 API 可通过 \`http.request\` 使用绝对 URL 同步调用外部 HTTP API。外部鉴权信息应放在脚本配置中，不要硬编码。SSE 边收边推暂未支持，当前会等待外部响应完整返回。

## 平台自身也是开放对象

管理台背后就是 \`/platform/v1\` 的 HTTP API，UI 全部走这套规范。AI 还可以连接平台能力 MCP \`/mcp/platform\`，直接查询、创建和修改 API、脚本、连接器、认证 SPI 与 MCP Server。对象规范、版本策略与工具清单见「平台 API 与 MCP 规范」文档。
`;

const connectorGuideDoc = `# 连接器脚本开发指南

连接器的职责是把「平台请求」翻译成「上游请求」，再把「上游响应」翻译回「平台响应」。

## 生命周期

\`\`\`mermaid
flowchart LR
  R[入站请求] --> T{fetchToken?}
  T -->|有| TK[获取 / 复用 token]
  T -->|无| B[buildRequest]
  TK --> B
  B --> H[http.request]
  H --> P{parseResponse?}
  P -->|有| O[转换结果]
  P -->|无| O2[直接返回]
\`\`\`

## 可实现的函数

| 函数 | 是否必需 | 说明 |
| --- | --- | --- |
| \`buildRequest(ctx)\` | 必需 | 返回 \`{ url, method, headers, query, body, timeout }\` |
| \`fetchToken(ctx)\` | 可选 | 返回 \`{ token, ttl }\`，平台按 ttl 缓存 |
| \`parseResponse(ctx, res)\` | 可选 | 入参 \`{ status, headers, data, text }\` |

## ctx 上下文

- \`ctx.request\`：入站请求，含 \`method / path / query / body / headers / params\`
- \`ctx.config\`：连接器配置（JSON，可在连接器详情页修改）
- \`ctx.token\`：\`fetchToken\` 的结果
- \`ctx.log(...)\`：写入调试日志

## 平台注入的工具

- \`http.request({ url, method, headers, query, body, timeout })\`
- \`utils.hmacSha256 / sha256 / base64Encode / base64UrlEncode / uuid / timestamp\`
- \`crypto.randomUUID\`

> 脚本运行在 Node VM 沙箱中，不能访问文件系统与进程。
`;

const scriptApiGuideDoc = `# 脚本 API 开发指南

脚本 API 适合放置轻量业务逻辑：参数校验、数据转换、组合计算，或同步调用外部 HTTP API。它和 Mock、连接器共用同一套 API 对象、认证、网关和 MCP 工具定义。

## handle(ctx)

\`\`\`javascript
async function handle(ctx) {
  const keyword = ctx.request.query.keyword || '';
  return {
    keyword,
    items: [
      { id: 1, name: '示例记录 A' },
      { id: 2, name: '示例记录 B' }
    ].filter((row) => row.name.includes(keyword))
  };
}
\`\`\`

## 上下文

- \`ctx.request\`：\`method / path / requestPath / params / query / body / headers\`
- \`ctx.config\`：API 编辑页中的脚本配置
- \`ctx.api\`：当前 API 对象
- \`log(...)\` / \`console.log(...)\`：写入调用日志

## 调用外部 HTTP API

使用绝对 URL 同步调用外部接口，外部鉴权信息放配置，不硬编码：

\`\`\`javascript
async function handle(ctx) {
  const upstream = await http.request({
    url: 'https://api.example.com/v1/items',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + ctx.config.upstreamToken },
    query: { keyword: ctx.request.query.keyword || '' },
    timeout: 8000
  });
  return {
    status: upstream.status,
    body: upstream.data || upstream.text
  };
}
\`\`\`

## 响应控制

返回任意 JSON 会作为响应体；也可以返回：

\`\`\`json
{
  "status": 200,
  "headers": { "x-upstream-status": "200" },
  "body": { "data": [] }
}
\`\`\`

## 边界

当前支持同步等待外部 HTTP 响应。SSE 边收边推需要脚本执行器、网关和客户端链路共同改造，暂列后续版本。
`;

const mcpDoc = `# MCP 接入说明

## 端点

每个 MCP Server 暴露一个独立的 Streamable HTTP 端点：

\`\`\`
http://localhost:28790/mcp/<server-slug>
\`\`\`

## 工具从哪来

MCP Server 绑定一个 API 集合：每个 API 对应一个 MCP Tool。

- 工具名：优先使用 API 上配置的 \`toolName\`，否则由名称生成；
- 入参 Schema：Mock 由数据集字段推断，脚本与连接器可使用自定义 Schema（路径参数为必填）；
- 工具调用：平台内部执行该 API（Mock、脚本或连接器），把 JSON 结果作为 \`text\` 内容返回。

## 认证

MCP 认证同样走 **SPI 脚本**，在 Server 详情页选择插件即可：

\`\`\`javascript
async function authenticate(ctx) {
  const token = (ctx.headers.authorization || '').replace('Bearer ', '');
  return token === ctx.config.token
    ? { ok: true, identity: { subject: 'agent' } }
    : { ok: false, status: 401, message: 'unauthorized' };
}
\`\`\`

## Claude Desktop 配置示例

\`\`\`json
{
  "mcpServers": {
    "user-center": {
      "type": "http",
      "url": "http://localhost:28790/mcp/user-center",
      "headers": { "Authorization": "Bearer mcp-demo-token" }
    }
  }
}
\`\`\`
`;

const platformDoc = `# 平台 API 与 MCP 规范

平台自身也按同一套对象规范开放：**UI、HTTP API、MCP 工具**共用一种资源模型与一套执行逻辑。这样 AI 可以直接通过平台生成 API、再生成 MCP，而不需要了解内部实现。

## 版本

- 平台 API 固定在 \`/platform/v1\`，管理台 UI 全部使用该路径；
- \`/admin\` 是兼容别名，返回 \`Deprecation\` 响应头；
- v1 内只做向后兼容的新增；破坏性变更发布 \`/platform/v2\`；
- 需要时发送 \`X-Platform-Api-Version: v1\`，服务端会校验并回写版本头。

## 对象

| 对象 | 关键字段 | 说明 |
| --- | --- | --- |
| Api | id, name, method, path, type(mock/script/connector), authPluginId, mock, script, connectorId, toolName | 三类接口共用 |
| Connector | id, name, code, config | 实现 buildRequest 等入口 |
| AuthPlugin | id, name, type(api/mcp), code, defaultConfig | 认证 SPI |
| McpServer | id, name, slug, apiIds, authPluginId | /mcp/&lt;slug&gt; |
| Doc | id, title, slug, content, status | Markdown 文档 |
| Skill | id, key, name, builtin, activeVersion, latestVersion, versions | 资源生成技能，版本带内置/预置标记 |
| Session | id, title, skillId, skillVersion, messages, resources | 资源生成会话，持久化消息与动作结果 |

完整字段由 \`GET /platform/v1/spec\` 返回（机器可读，包含全部端点与 MCP 工具）。

## 技能与生成会话

资源生成由技能驱动：内置技能覆盖 Mock API、脚本 API、MCP Server、连接器、认证插件、一键 Demo 与技能生成器。

- 技能内容变化时生成新版本，历史版本保留；
- 每个版本记录是否内置、是否预置，可随时启用任意历史版本；
- 生成会话固定技能版本快照，消息、动作与创建的资源全部持久化；
- 平台能力 MCP 提供 \`platform_list_skills\` 与 \`platform_run_skill\`，Agent 可直接运行技能生成资源。

## 用 MCP 生成 API 与 MCP

连接平台能力端点：

\`\`\`json
{
  "mcpServers": {
    "mockbridge-platform": {
      "type": "http",
      "url": "http://localhost:28790/mcp/platform",
      "headers": { "Authorization": "Bearer platform-demo-token" }
    }
  }
}
\`\`\`

然后让 Agent 依次调用：

1. \`platform_create_api\` — 传 \`name\`、\`path\`、\`type\`；Mock 可传 \`prompt\` 生成数据，脚本传 \`scriptCode\`，连接器传 \`connectorId\`；
2. \`platform_test_api\` — 立刻验证返回；
3. \`platform_create_mcp_server\` — 把 API id 放进 \`apiIds\`，得到 \`/mcp/<slug>\` 端点；
4. \`platform_create_doc\`（\`publish: true\`）— 顺手生成一篇接入文档。

连接器与认证 SPI 同样可通过 \`platform_get_*\` / \`platform_update_*\` 查询和修改脚本内容。

## 为什么先定规范

- AI 只需要理解 5 类对象和十余个工具，就能组合出完整 Demo；
- UI 与 API 共用同一份对象定义，避免“界面能改、接口不能改”的分叉；
- 版本兼容只做路径主版本 + 兼容新增，保持简单。

> 平台 MCP 的令牌由认证插件 \`auth_platform\` 管理，可在「认证 SPI」中修改；默认仅供内网 Demo 使用。
`;

export function seedData() {
  return {
    schemaVersion: 2,
    apis: [
      {
        id: 'api_users',
        name: '用户列表',
        description: '分页查询员工用户，支持按部门 / 状态过滤。',
        method: 'GET',
        path: '/users',
        type: 'mock',
        tags: ['用户中心', '示例'],
        enabled: true,
        authPluginId: 'auth_apikey',
        authConfig: { keys: 'demo-key-123' },
        toolName: 'list_users',
        toolDescription: '分页查询员工用户列表，可按部门、状态过滤',
        mock: {
          dataset: users,
          wrapper: 'standard',
          delay: 0,
          pagination: true,
          idField: 'id',
        },
        connectorId: null,
        connectorConfig: {},
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'api_user_detail',
        name: '用户详情',
        description: '按用户 ID 查询单个用户。',
        method: 'GET',
        path: '/users/:id',
        type: 'mock',
        tags: ['用户中心', '示例'],
        enabled: true,
        authPluginId: 'auth_apikey',
        authConfig: { keys: 'demo-key-123' },
        toolName: 'get_user',
        toolDescription: '按用户 ID 查询单个员工用户详情',
        mock: {
          dataset: users,
          wrapper: 'standard',
          delay: 0,
          pagination: false,
          idField: 'id',
        },
        connectorId: null,
        connectorConfig: {},
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'api_orders',
        name: '订单列表',
        description: '演示无认证的 Mock 接口，直接返回订单数组。',
        method: 'GET',
        path: '/orders',
        type: 'mock',
        tags: ['交易', '示例'],
        enabled: true,
        authPluginId: null,
        authConfig: {},
        toolName: 'list_orders',
        toolDescription: '查询最近的销售订单列表',
        mock: {
          dataset: orders,
          wrapper: 'raw',
          delay: 120,
          pagination: false,
          idField: 'orderNo',
        },
        connectorId: null,
        connectorConfig: {},
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'api_device_health',
        name: '设备健康检查',
        description: '在线脚本示例：读取设备编号并返回运行状态、检查时间与诊断建议。',
        method: 'GET',
        path: '/device-health',
        type: 'script',
        tags: ['脚本', '示例'],
        enabled: true,
        authPluginId: null,
        authConfig: {},
        toolName: 'check_device_health',
        toolDescription: '按设备编号生成设备健康检查结果',
        mcpInputSchema: {
          type: 'object',
          properties: {
            deviceNo: { type: 'string', description: '设备编号，例如 DEV-1001' },
          },
        },
        mock: null,
        script: {
          code: `async function handle(ctx) {
  const deviceNo = ctx.request.query.deviceNo || 'DEV-1001';
  const seed = Array.from(deviceNo).reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const status = seed % 5 === 0 ? 'warning' : 'healthy';
  log('check device', deviceNo, status);
  return {
    deviceNo,
    status,
    checkedAt: new Date().toISOString(),
    metrics: {
      temperature: 36 + (seed % 8),
      vibration: Number((0.12 + (seed % 7) / 100).toFixed(2)),
      uptimeHours: 1200 + (seed % 500)
    },
    advice: status === 'healthy' ? '运行正常，无需处理' : '建议检查散热与轴承状态'
  };
}`,
          config: {},
          wrapper: 'raw',
          timeoutMs: 8000,
        },
        connectorId: null,
        connectorConfig: {},
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'api_weather',
        name: '天气实况',
        description: '通过连接器调用内置模拟上游，演示 OAuth 取 token、缓存与天气查询。',
        method: 'GET',
        path: '/weather',
        type: 'connector',
        tags: ['连接器', '示例'],
        enabled: true,
        authPluginId: null,
        authConfig: {},
        toolName: 'get_weather',
        toolDescription: '查询指定城市的实时天气（支持北京/上海/深圳/杭州/成都）',
        mcpInputSchema: {
          type: 'object',
          properties: {
            city: { type: 'string', description: '城市名称，支持：北京、上海、深圳、杭州、成都，默认北京' },
          },
        },
        mock: null,
        connectorId: 'conn_weather',
        connectorConfig: { defaultCity: '北京' },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'api_posts',
        name: '文章列表',
        description: '通过连接器调用 JSONPlaceholder，演示 token 缓存与响应转换。',
        method: 'GET',
        path: '/posts',
        type: 'connector',
        tags: ['连接器', '示例'],
        enabled: true,
        authPluginId: null,
        authConfig: {},
        toolName: 'list_posts',
        toolDescription: '获取示例文章列表，可指定条数',
        mcpInputSchema: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: '返回条数，1-20，默认 5', minimum: 1, maximum: 20 },
          },
        },
        mock: null,
        connectorId: 'conn_posts',
        connectorConfig: {},
        createdAt: now,
        updatedAt: now,
      },
    ],
    connectors: [
      {
        id: 'conn_weather',
        name: '模拟天气上游',
        description: '内置模拟外部系统：先取 access_token，再携带 Bearer 调用受保护接口。',
        enabled: true,
        code: weatherConnectorCode,
        config: {},
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'conn_posts',
        name: 'JSONPlaceholder 文章',
        description: '演示 fetchToken 缓存、Bearer Token 注入与响应裁剪。',
        enabled: true,
        code: postConnectorCode,
        config: {},
        createdAt: now,
        updatedAt: now,
      },
    ],
    authPlugins: [
      {
        id: 'auth_apikey',
        name: 'API Key',
        type: 'api',
        description: '从 x-api-key / apiKey 参数 / Bearer 头中读取密钥并校验白名单。',
        enabled: true,
        code: apiKeyAuthCode,
        defaultConfig: { keys: 'demo-key-123' },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'auth_jwt',
        name: 'JWT 验签 (HS256)',
        type: 'api',
        description: '校验 HS256 签名的 JWT，并检查 exp 过期时间。',
        enabled: true,
        code: jwtAuthCode,
        defaultConfig: { secret: 'mockbridge-secret' },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'auth_mcp_token',
        name: 'MCP Access Token',
        type: 'mcp',
        description: 'MCP 客户端 Bearer Token 校验，适合内网 Agent 快速接入。',
        enabled: true,
        code: mcpTokenAuthCode,
        defaultConfig: { token: 'mcp-demo-token' },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'auth_platform',
        name: 'Platform Access Token',
        type: 'mcp',
        description: '平台内置能力 MCP（/mcp/platform）的访问令牌，供 AI 生成 API 与 MCP 使用。',
        enabled: true,
        system: true,
        code: mcpTokenAuthCode,
        defaultConfig: { token: 'platform-demo-token' },
        createdAt: now,
        updatedAt: now,
      },
    ],
    mcpServers: [
      {
        id: 'mcp_user_center',
        name: '用户中心 MCP',
        slug: 'user-center',
        description: '把用户与订单服务开放给 AI Agent：查询用户、用户详情、订单列表。',
        apiIds: ['api_users', 'api_user_detail', 'api_orders'],
        authPluginId: 'auth_mcp_token',
        authConfig: { token: 'mcp-demo-token' },
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    docs: [
      {
        id: 'doc_quickstart',
        title: '快速开始',
        slug: 'quick-start',
        summary: '平台能力全景、三步创建一个 Mock 接口、认证与 MCP 接入速览。',
        content: quickStartDoc,
        status: 'published',
        updatedBy: 'MockBridge',
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc_connector',
        title: '连接器脚本开发指南',
        slug: 'connector-guide',
        summary: '连接器生命周期、函数契约、注入工具与调试方式。',
        content: connectorGuideDoc,
        status: 'draft',
        updatedBy: 'MockBridge',
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc_script_api',
        title: '脚本 API 开发指南',
        slug: 'script-api-guide',
        summary: 'handle(ctx) 契约、外部 HTTP API 调用、响应控制与 SSE 边界。',
        content: scriptApiGuideDoc,
        status: 'published',
        updatedBy: 'MockBridge',
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc_mcp',
        title: 'MCP 接入说明',
        slug: 'mcp-guide',
        summary: '端点、工具生成规则、认证 SPI 与 Claude Desktop 配置。',
        content: mcpDoc,
        status: 'published',
        updatedBy: 'MockBridge',
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc_platform',
        title: '平台 API 与 MCP 规范',
        slug: 'platform-api',
        summary: '平台对象规范、/platform/v1 版本策略，以及用 AI 直接生成 API 与 MCP 的方式。',
        content: platformDoc,
        status: 'published',
        updatedBy: 'MockBridge',
        publishedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
    docVersions: [],
    docFolders: [],
    docTags: [],
    docPermissions: [],
    users: [],
    roles: createDefaultRoles(),
    skills: createDefaultSkills(),
    sessions: [],
    apiExamples: [],
    logs: [],
    settings: {
      siteName: 'MockBridge',
      llm: {
        protocol: 'openai',
        baseUrl: '',
        model: '',
        apiKey: '',
        maxTokens: 2048,
        temperature: 0.4,
        apiVersion: '2023-06-01',
      },
      agent: {
        maxSteps: 10,
        maxToolCallsPerStep: 5,
        historyLimit: 12,
        timeoutMs: 120000,
      },
      logs: {
        retention: 1000,
      },
    },
  };
}
