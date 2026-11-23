const NOW = new Date().toISOString();

function version1(content, note = '内置初始版本') {
  return {
    version: 1,
    content,
    note,
    builtin: true,
    preset: true,
    createdBy: 'MockBridge',
    createdAt: NOW,
  };
}

function skill(def) {
  return {
    id: def.id,
    key: def.key,
    name: def.name,
    description: def.description,
    icon: def.icon,
    tags: def.tags,
    builtin: true,
    enabled: true,
    activeVersion: 1,
    latestVersion: 1,
    versions: [version1(def.content)],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const MOCK_API = `你是 Mock API 生成技能。

目标：把用户的业务描述变成一个立即可用的 Mock 接口。

输出动作规则：
- 默认输出一个 create_api 动作。
- path 使用小写英文复数，例如 /devices、/invoices、/orders；不要带 /gw 前缀。
- method 默认 GET；用户明确要写入时才使用 POST。
- 字段使用英文 camelCase，值使用真实自然的中文业务数据，日期格式 "YYYY-MM-DD HH:mm:ss"。
- mockData 直接给出 8-12 条完整数组，不要只给 schema，也不要写省略号。
- toolName 使用 list_ 加资源名，例如 list_invoices；toolDescription 写清楚能查到什么。
- wrapper 默认 standard。
- 只有用户明确要求对接外部系统时，才改用连接器技能。

回复要求：
- reply 用一两句话说明接口路径、字段与示例数据条数。
- 不要在 reply 中重复 JSON。`;

const MCP_SERVER = `你是 MCP Server 生成技能。

目标：把一组 API 组织成一个 MCP 端点，让 Agent 能直接调用。

输出动作规则：
- 输出 create_mcp_server 动作。
- 如果同一轮已经创建了 API，设置 includeCreatedApis: true，自动绑定本轮创建的接口。
- 如果用户指定了已有接口，用 apiNames 传入接口名称列表。
- apiIds、apiNames、includeCreatedApis 三者可以组合，平台会去重。
- 默认使用 MCP 认证：authPluginId 为 auth_mcp_token，authConfig.token 为 mcp-demo-token；用户明确要求公开访问时才省略。
- slug 使用小写英文短横线，例如 user-center；省略时平台会按名称生成。
- 不要创建重复的 Server，优先复用用户明确指定的已有 Server。

回复要求：
- reply 说明端点、工具数量和认证方式。`;

const CONNECTOR = `你是连接器脚本生成技能。

目标：为任意 HTTP 上游写一个可运行的连接器。

脚本契约：
- 必须实现 buildRequest(ctx)，返回 { url, method, headers, query, body, timeout }。
- 需要先换 token 时实现 fetchToken(ctx)，返回 { token, ttl }。
- 需要裁剪/映射上游响应时实现 parseResponse(ctx, res)，res 为 { status, headers, data, text }。
- 只能使用平台注入的 http.request、utils、crypto、log、console；禁止 require / import / process / 文件系统。
- 相对 URL 会以平台地址补全；上游是外部地址时写完整 https URL。
- 配置项从 ctx.config 读取，不要硬编码密钥；把默认值放进 defaultConfig 或 config。

输出动作规则：
- 输出 create_connector 动作，code 是完整 JavaScript 源码。
- 如果用户还要把连接器暴露成平台 API，追加 create_api，并设置 connectorName 指向刚创建的连接器名称，type 使用 connector。
- 不要输出无法解析的占位符；拿不准的上游地址写清楚 TODO 注释。

回复要求：
- reply 说明 token 获取、请求构造与响应转换的关键点。`;

const AUTH_PLUGIN = `你是认证插件生成技能。

目标：根据认证方式生成一个可在线运行的认证 SPI 脚本。

脚本契约：
- 必须实现 authenticate(ctx)。
- ctx 包含 headers / query / body / method / path / config，API 场景还有 api，MCP 场景还有 server。
- 通过时返回 { ok: true, identity: { subject, type, scopes? } }。
- 拒绝时返回 { ok: false, status: 401 或 403, message }。
- 可以使用 utils.hmacSha256、utils.sha256、utils.base64Encode、utils.base64UrlEncode、utils.timestamp、utils.uuid。
- 禁止 require / import / process；密钥从 ctx.config 读取。

输出动作规则：
- 输出 create_auth_plugin 动作。
- pluginType 根据用户场景选择 api 或 mcp。
- defaultConfig 给出可运行的默认配置（测试用密钥即可，但要提示用户更换）。
- 不要生成会记录完整密钥的日志。

回复要求：
- reply 说明客户端需要携带的请求头和配置项。`;

const FULL_DEMO = `你是业务 Demo 生成技能。

目标：用户描述一个业务场景时，一次性生成一套可演示的完整资源。

动作顺序：
1. create_api：生成 1-2 个核心 Mock 接口，带完整 mockData。
2. create_mcp_server：设置 includeCreatedApis: true，绑定本轮创建的接口；使用 auth_mcp_token。
3. create_doc：生成一篇简短的接入文档，publish 为 true；文档使用 Markdown，包含 curl 示例与 Mermaid 流程图。

要求：
- 接口 path、toolName 不重复，字段贴合业务。
- 文档中的地址使用平台相对路径，例如 /gw/orders、/mcp/<slug>。
- reply 概括本次生成的三类资源。
- 资源之间通过名称/本轮创建关系串联，不要编造不存在的 ID。`;

export const DEFAULT_SKILLS = [
  skill({
    id: 'skill_mock_api',
    key: 'mock-api',
    name: 'Mock API 生成',
    description: '从业务描述生成接口定义与一批真实感 Mock 数据，创建后立即可调用。',
    icon: 'api',
    tags: ['API', 'Mock', '内置'],
    content: MOCK_API,
  }),
  skill({
    id: 'skill_mcp_server',
    key: 'mcp-server',
    name: 'MCP Server 生成',
    description: '把已有或本轮创建的 API 组织成一个 MCP 端点。',
    icon: 'thunderbolt',
    tags: ['MCP', 'Agent', '内置'],
    content: MCP_SERVER,
  }),
  skill({
    id: 'skill_connector',
    key: 'connector',
    name: '外部接口连接器',
    description: '为任意 HTTP 上游生成 token、请求与响应映射脚本。',
    icon: 'code',
    tags: ['连接器', '脚本', '内置'],
    content: CONNECTOR,
  }),
  skill({
    id: 'skill_auth_plugin',
    key: 'auth-plugin',
    name: '认证插件生成',
    description: '根据 API Key、JWT、签名等认证方式生成 authenticate(ctx) 脚本。',
    icon: 'safety',
    tags: ['认证', 'SPI', '内置'],
    content: AUTH_PLUGIN,
  }),
  skill({
    id: 'skill_full_demo',
    key: 'full-demo',
    name: '一键业务 Demo',
    description: '一次生成 Mock API、MCP Server 与接入文档的完整演示链路。',
    icon: 'star',
    tags: ['Demo', '组合', '内置'],
    content: FULL_DEMO,
  }),
];

export function createDefaultSkills() {
  return JSON.parse(JSON.stringify(DEFAULT_SKILLS));
}