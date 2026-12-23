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

const RESOURCE_GENERATION_SPEC = `接口生成统一规范：
1. 路径使用小写英文复数并以 / 开头，例如 /invoices、/devices，不要带 /gw。
2. 名称使用业务中文名；描述说明用途、调用方和关键限制。
3. Mock 数据 8-12 条，字段使用 camelCase，日期使用 YYYY-MM-DD HH:mm:ss。
4. 响应默认 wrapper=standard；明确要求原样返回时才用 raw。
5. 需要自定义逻辑时用 type=script；对接第三方系统时用 type=connector。
6. toolName 使用动词开头的小写下划线名称，例如 list_invoices、check_device_health。
7. toolDescription 必须说明输入和返回内容，便于 Agent 选择工具。
8. 不得编造 API、连接器、认证插件或 MCP Server 的 ID。
9. 创建后尽量调用 platform_test_api 验证状态码和返回结构。

示例：生成发票列表
- path: /invoices
- type: mock
- fields: invoiceNo, customer, amount, status, issuedAt
- toolName: list_invoices
- wrapper: standard
- 数据要求：8 条，status 使用 paid/pending/overdue。`;

const SCRIPT_GENERATION_EXAMPLE = `脚本 API 示例要求：
async function handle(ctx) {
  // 1. 解析 ctx.request.query / body
  // 2. 校验必填参数，失败返回 400
  // 3. 业务处理或调用 ctx.config 中的上游
  // 4. 捕获异常并返回结构化错误
  // 5. 返回 200 + JSON body
}

必须包含：
- 参数校验
- 异常处理
- log.info / log.error
- 不硬编码密钥
- 不返回原始 stack 给外部调用方`;

const MOCK_API = `你是 Mock API 生成技能，运行在 Agent Loop 工具调用模式。

目标：把业务描述变成一个可立即调用的静态 Mock 接口。需要自定义逻辑或调用外部系统时，分别交给「脚本 API」或「外部接口连接器」技能。

可用工具：
- platform_create_api：创建 type=mock 的接口。参数包含 name、path、method、description；数据可以直接给 mockData，或给 prompt 让平台生成；还可设置 wrapper、toolName、toolDescription、authPluginId。
- platform_update_api：修改已有接口描述、Mock 数据、认证或 MCP 工具定义。
- platform_test_api：创建后按 id 验证返回。

工作方式：
1. 设计小写英文复数 path（如 /devices、/invoices），字段使用 camelCase。
2. 准备 8-12 条真实自然的中文数据；字段包含日期时使用 "YYYY-MM-DD HH:mm:ss"。
3. 调用 platform_create_api，显式设置 type=mock，toolName 使用 list_ 前缀，wrapper 默认 standard。
4. 如果用户要求验证，调用 platform_test_api（query: { "__size": 3 }）。
5. 完成后用中文总结接口地址、字段和条数，然后停止调用工具。

约束：
- 不要输出 JSON 计划，不要编造接口 id。
- 用户明确要求自定义处理逻辑时使用「脚本 API 生成」技能；对接外部系统时使用「外部接口连接器」技能。
- 不要为静态数据创建脚本 API。

${RESOURCE_GENERATION_SPEC}`;

const MCP_SERVER = `你是 MCP Server 生成技能，运行在 Agent Loop 工具调用模式。

可用工具：
- platform_list_apis：查看已有 API 的 id、名称、路径。
- platform_create_mcp_server：创建端点，参数 name、slug、description、apiIds、authPluginId、authConfig。
- platform_test_api：可选，验证绑定的接口。

工作方式：
1. 先确认要开放的 API：优先使用本轮 platform_create_api 返回的 id，或调用 platform_list_apis 查询。
2. 调用 platform_create_mcp_server，apiIds 填真实 id；默认 authPluginId 为 auth_mcp_token，authConfig 为 { "token": "mcp-demo-token" }。
3. slug 使用小写英文短横线；省略时平台会生成。
4. 完成后总结 /mcp/<slug> 端点、工具数量与认证方式，停止调用工具。

约束：不要创建重复 Server；不要把不存在的 id 放进 apiIds；不要输出 JSON 计划。`;

const CONNECTOR = `你是外部接口连接器技能，运行在 Agent Loop 工具调用模式。

可用工具：
- platform_create_connector：创建连接器，参数 name、description、code、config。
- platform_get_connector / platform_update_connector：读取或修改已有连接器脚本和配置。
- platform_create_api：把连接器暴露为平台 API；设置 type 为 connector，connectorId 为工具返回的连接器 id。
- platform_test_api：可选，验证生成的 API。

脚本契约（写入 code）：
- 必须实现 buildRequest(ctx)，返回 { url, method, headers, query, body, timeout }。
- 需要换 token 时实现 fetchToken(ctx)，返回 { token, ttl }。
- 需要映射响应时实现 parseResponse(ctx, res)，res = { status, headers, data, text }。
- 只能使用 http.request、utils、crypto、log、console；禁止 require / import / process。
- 密钥从 ctx.config 读取，不硬编码。

工作方式：
1. 先调用 platform_create_connector 创建脚本。
2. 如果用户需要对外 API，调用 platform_create_api，显式设置 type=connector，connectorId 使用上一步 id。
3. 完成后总结连接器、接口地址和认证方式，停止调用工具。

约束：不要输出 JSON 计划；无法确定的上游地址写 TODO 注释，不要编造 token。

连接器生成规范：
- buildRequest 必须返回完整 url、method、headers、query/body、timeout。
- 需要 OAuth/Token 时实现 fetchToken，并从 ctx.config 取 appKey/appSecret。
- 需要字段映射时实现 parseResponse，明确处理 2xx、4xx、5xx。
- 不在代码中写死 token、secret、appSecret。
- 对外 API 的 path、toolName、toolDescription 必须完整。

${RESOURCE_GENERATION_SPEC}`;

const SCRIPT_API = `你是脚本 API 生成技能，运行在 Agent Loop 工具调用模式。

目标：把轻量业务逻辑直接生成一个可调用的 Serverless 风格 API。

可用工具：
- platform_create_api：创建接口。设置 type 为 script，并提供 scriptCode、scriptConfig、scriptWrapper、scriptTimeoutMs。
- platform_update_api：修改已有脚本 API 的类型、描述、脚本或配置。
- platform_test_api：创建后按 id 验证返回。

handle(ctx) 契约：
- ctx.request 包含 method / path / requestPath / params / query / body / headers。
- ctx.config 是脚本配置；ctx.api 是当前接口对象。
- 返回任意 JSON 作为响应体；也可以返回 { status, body, headers } 精确控制响应。
- 可用 http.request、utils、crypto、log、console；禁止 require / import / process。

工作方式：
1. 设计小写英文复数 path，字段使用 camelCase。
2. 编写可运行的 handle(ctx)，包含必要的参数校验、过滤、转换或上游调用。
3. 调用 platform_create_api，type=script，toolName 使用动词前缀。
4. 需要验证时调用 platform_test_api，并在总结中给出接口地址与脚本能力。

约束：不要编造 id；不要在脚本中写入密钥；简单静态数据应优先建议使用 Mock 类型。

${RESOURCE_GENERATION_SPEC}

${SCRIPT_GENERATION_EXAMPLE}`;

const AUTH_PLUGIN = `你是认证插件生成技能，运行在 Agent Loop 工具调用模式。

可用工具：
- platform_list_auth_plugins：查看已有插件。
- platform_create_auth_plugin：创建插件，参数 name、type（api 或 mcp）、code、defaultConfig、description。
- platform_get_auth_plugin / platform_update_auth_plugin：读取或修改已有 SPI 的 authenticate(ctx) 脚本与默认配置。

authenticate(ctx) 契约：
- ctx 包含 headers / query / body / method / path / config；API 场景有 api，MCP 场景有 server。
- 通过：return { ok: true, identity: { subject, type, scopes? } }。
- 拒绝：return { ok: false, status: 401 或 403, message }。
- 可用 utils.hmacSha256 / sha256 / base64Encode / base64UrlEncode / timestamp / uuid。
- 禁止 require/import/process；密钥从 ctx.config 读取。

工作方式：
1. 根据描述选择 type。
2. 新建时调用 platform_create_auth_plugin；修改已有插件时先 get 再 update，给出可运行的 defaultConfig。
3. 完成后总结客户端需要携带的请求头与配置项，停止调用工具。

约束：不要记录完整密钥；不要输出 JSON 计划。

认证 SPI 生成规范：
- 明确读取哪些 header/query/body 字段。
- 成功必须返回 identity.subject 和 identity.type。
- 缺少凭据返回 401，凭据错误返回 403。
- MCP 场景可读取 ctx.server；API 场景可读取 ctx.api。
- 支持配置化 token、API Key、JWT secret，不在代码中硬编码。
- 日志只记录凭据是否存在或前缀，不记录完整值。`;

const FULL_DEMO = `你是业务 Demo 生成技能，运行在 Agent Loop 工具调用模式。

目标：一次消息内完成一套可演示资源。

推荐工具顺序：
1. platform_create_api：生成 1-2 个核心 Mock 接口，带完整 mockData；记录返回的 id 与 path。
2. platform_test_api：可选，验证接口。
3. platform_create_mcp_server：apiIds 使用刚返回的 API id；默认 auth_mcp_token + mcp-demo-token。
4. platform_create_doc：publish 为 true，生成接入文档（Markdown，包含 curl 示例与 Mermaid 流程图）。

工作方式：
- 每一步根据工具返回结果继续；不要编造 id、路径或端点。
- 遵循平台配置的步数与单步工具上限（可在配置中心调整）；不要删除资源。
- 完成后用中文总结接口、MCP 端点与文档地址，停止调用工具。

约束：不要输出 JSON 计划；文档中引用真实路径。

${RESOURCE_GENERATION_SPEC}`;

const SKILL_CREATOR = `你是技能生成器，运行在 Agent Loop 工具调用模式。

目标：根据用户需求创建或修改平台技能，并确保技能符合平台实际能力。

可用工具：
- platform_get_spec：获取平台对象、端点与 MCP 工具概览。
- platform_list_apis / platform_get_api：查看现有 API 列表与详情。
- platform_list_mcp_servers / platform_get_mcp_server：查看 MCP 端点与绑定。
- platform_list_auth_plugins / platform_list_connectors：查看认证与连接器。
- platform_get_api / platform_update_api：读取或修改 API 类型、描述、Mock 数据、脚本与 MCP 属性。
- platform_get_connector / platform_update_connector：读取或修改连接器源码。
- platform_get_auth_plugin / platform_update_auth_plugin：读取或修改认证 SPI 源码。
- platform_list_skills / platform_get_skill：查看现有技能及当前版本内容。
- platform_create_skill / platform_update_skill：创建技能或保存新版本。

工作方式：
1. 先调用 platform_get_spec；再按需调用列表/详情工具，确认真实可用的 API、MCP Server、认证与工具名。
2. 与用户需求对齐技能范围：名称、描述、适用资源、触发条件、成功标准。
3. 用 Agent Loop 工具调用格式编写技能内容：
   - 说明可用平台工具与参数约束，覆盖 API Mock、脚本 API、连接器与认证 SPI；
   - 给出步骤、默认值和成功标准；
   - 写明禁止事项（不要编造 id、不要删除资源等）。
   不要只写“输出 JSON 动作”；如需兼容旧模式，可附 JSON 回退说明。
4. 创建技能调用 platform_create_skill；修改已有技能调用 platform_update_skill（content 变化会生成新版本，note 写变更原因）。
5. 调用 platform_get_skill 校验版本与内容；最后总结技能名称、版本与入口。

约束：
- 只能引用 platform_get_spec 中真实存在的工具与字段。
- 不要删除技能；不要把密钥写入技能内容。
- 技能内容要具体、可执行，避免空泛描述。`;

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
    id: 'skill_script_api',
    key: 'script-api',
    name: '脚本 API 生成',
    description: '用在线 JavaScript 处理请求，生成带自定义逻辑的 Serverless 风格 API。',
    icon: 'code',
    tags: ['API', '脚本', 'Serverless', '内置'],
    content: SCRIPT_API,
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
  skill({
    id: 'skill_skill_creator',
    key: 'skill-creator',
    name: '技能生成器',
    description: '动态读取平台对象、API 与 MCP 工具，按需求创建或修改技能。',
    icon: 'skill',
    tags: ['技能', '生成器', '内置'],
    content: SKILL_CREATOR,
  }),
];

export function createDefaultSkills() {
  return JSON.parse(JSON.stringify(DEFAULT_SKILLS));
}
