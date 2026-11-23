export const PLATFORM_API_VERSION = 'v1';
export const PLATFORM_API_BASE = '/platform/v1';

export const COMPATIBILITY_POLICY =
  'v1 内只做向后兼容的新增（新增字段、新增接口、新增 MCP 工具）；破坏性变更发布 v2，并在一个版本周期内保留 v1。客户端可通过请求头 X-Platform-Api-Version 声明版本。';

export const OBJECT_SPECS = {
  Api: {
    description: '对外提供的接口定义。Mock 与连接器两种来源共用同一对象。',
    fields: {
      id: 'string · 平台生成',
      name: 'string · 接口名称',
      description: 'string',
      method: 'GET | POST | PUT | PATCH | DELETE | ANY',
      path: 'string · 以 / 开头，对外地址为 /gw + path',
      type: 'mock | connector',
      enabled: 'boolean',
      tags: 'string[]',
      authPluginId: 'string | null · 入站认证插件',
      authConfig: 'object · 与插件默认配置合并',
      mock: '{ dataset, wrapper, delay, pagination, idField, errorRate }',
      connectorId: 'string | null',
      connectorConfig: 'object',
      toolName: 'string · MCP 工具名',
      toolDescription: 'string',
      mcpInputSchema: 'JSON Schema | null · 为空则自动推断',
      createdAt: 'ISO 时间',
      updatedAt: 'ISO 时间',
    },
    example: {
      name: '用户列表',
      method: 'GET',
      path: '/users',
      type: 'mock',
      enabled: true,
      authPluginId: 'auth_apikey',
      toolName: 'list_users',
      mock: { dataset: [{ id: 1, name: '陈思远' }], wrapper: 'standard', pagination: true },
    },
  },
  Connector: {
    description: '连接外部 HTTP 接口的脚本，实现 buildRequest(ctx)，可选 fetchToken / parseResponse。',
    fields: {
      id: 'string',
      name: 'string',
      description: 'string',
      code: 'string · JavaScript',
      config: 'object',
      enabled: 'boolean',
    },
    example: {
      name: '天气上游',
      code: "async function buildRequest(ctx) {\n  return { url: '/upstream/weather', method: 'GET', query: { city: '北京' } };\n}",
      config: {},
    },
  },
  AuthPlugin: {
    description: '认证 SPI 脚本，实现 authenticate(ctx)，返回 { ok, identity } 或 { ok:false, status, message }。',
    fields: {
      id: 'string',
      name: 'string',
      type: 'api | mcp',
      description: 'string',
      code: 'string · JavaScript',
      defaultConfig: 'object',
      enabled: 'boolean',
      system: 'boolean · 平台内置插件',
    },
    example: {
      name: 'API Key',
      type: 'api',
      code: "async function authenticate(ctx) {\n  return ctx.headers['x-api-key'] === 'demo-key-123'\n    ? { ok: true, identity: { subject: 'demo' } }\n    : { ok: false, status: 401, message: 'invalid key' };\n}",
      defaultConfig: { keys: 'demo-key-123' },
    },
  },
  McpServer: {
    description: '一组 API 的 MCP 端点。每个绑定的 API 生成一个工具，走 Streamable HTTP。',
    fields: {
      id: 'string',
      name: 'string',
      slug: 'string · 端点 /mcp/<slug>',
      description: 'string',
      apiIds: 'string[]',
      authPluginId: 'string | null · MCP 认证插件',
      authConfig: 'object',
      enabled: 'boolean',
    },
    example: {
      name: '用户中心 MCP',
      slug: 'user-center',
      apiIds: ['api_users', 'api_user_detail'],
      authPluginId: 'auth_mcp_token',
      authConfig: { token: 'mcp-demo-token' },
    },
  },
  Doc: {
    description: '在线 Markdown 文档，支持 Mermaid，草稿与上线两种状态。',
    fields: {
      id: 'string',
      title: 'string',
      slug: 'string · 公开地址 /p/<slug>',
      summary: 'string',
      content: 'string · Markdown',
      status: 'draft | published',
      publishedAt: 'ISO 时间 | null',
      updatedAt: 'ISO 时间',
    },
    example: {
      title: '快速开始',
      slug: 'quick-start',
      content: '# 快速开始',
      status: 'published',
    },
  },
  Skill: {
    description: '资源生成技能。内置技能可编辑，内容按版本保存；每个版本记录是否内置、是否预置，可重新启用历史版本。',
    fields: {
      id: 'string',
      key: 'string · 稳定标识，例如 mock-api',
      name: 'string',
      description: 'string',
      builtin: 'boolean · 是否平台内置',
      enabled: 'boolean',
      activeVersion: 'number · 当前启用版本',
      latestVersion: 'number',
      versions: '[{ version, content, note, builtin, preset, createdAt }]',
      activeContent: 'string · 当前版本内容',
    },
    example: {
      key: 'mock-api',
      name: 'Mock API 生成',
      builtin: true,
      activeVersion: 2,
      versions: [
        { version: 1, builtin: true, preset: true, note: '内置初始版本' },
        { version: 2, builtin: false, preset: false, note: '增加分页约定' },
      ],
    },
  },
  Session: {
    description: '资源生成会话。绑定技能与版本快照，持久化用户消息、生成的 JSON 动作、Agent 步骤、执行结果与资源引用。',
    fields: {
      id: 'string',
      title: 'string',
      skillId: 'string',
      skillName: 'string',
      skillVersion: 'number · 创建会话时的版本快照',
      messages: '[{ role, content, source, actions, steps, results, at }]',
      resources: '[{ type, id, name, endpoint, publicUrl }]',
      lastSource: 'agent | llm | builtin | builtin-fallback',
      createdAt: 'ISO 时间',
      updatedAt: 'ISO 时间',
    },
    example: {
      title: '生成发票查询接口',
      skillName: 'Mock API 生成',
      skillVersion: 1,
      lastSource: 'agent',
      resources: [{ type: 'api', id: 'api_x', name: '发票列表', endpoint: '/gw/invoices' }],
    },
  },
  Log: {
    description: '统一调用日志。每次请求生成 traceId，记录时间、方法/路径、状态、耗时、入参、出参、认证主体、Agent 工具调用等，持久化保存在平台。',
    fields: {
      id: 'string',
      traceId: 'string · 同一次请求链路共享',
      at: 'ISO 时间',
      kind: 'api | platform | mcp | agent | studio',
      method: 'string',
      path: 'string',
      status: 'number',
      duration: 'number · 毫秒',
      subject: 'string | null · 认证主体',
      request: '{ query, body, headers, pathParams } · 已脱敏/截断',
      response: '{ status, body, upstreamStatus } · 已脱敏/截断',
      note: 'string · 错误或说明',
      apiId: 'string',
      sessionId: 'string',
      mcpServer: 'string',
      toolName: 'string',
    },
    example: {
      traceId: 'tr_ab12cd34ef56',
      kind: 'agent',
      toolName: 'platform_create_api',
      status: 200,
      duration: 86,
      request: { arguments: { name: '发票列表', path: '/invoices' } },
      response: { ok: true, id: 'api_x', endpoint: '/gw/invoices' },
    },
  },
};

export const ENDPOINTS = [
  { group: '元信息', method: 'GET', path: '/meta', summary: '平台信息、端口与资源计数' },
  { group: '元信息', method: 'GET', path: '/spec', summary: '对象规范、接口清单、MCP 工具与版本策略' },
  { group: '元信息', method: 'GET', path: '/stats', summary: '运行统计与最近调用' },

  { group: 'API', method: 'GET', path: '/apis', summary: '列出接口（含 Mock 字段摘要与 MCP 引用）' },
  { group: 'API', method: 'POST', path: '/apis', summary: '创建接口' },
  { group: 'API', method: 'GET', path: '/apis/{id}', summary: '读取接口与推断的 MCP 入参 Schema' },
  { group: 'API', method: 'PUT', path: '/apis/{id}', summary: '整体更新接口' },
  { group: 'API', method: 'DELETE', path: '/apis/{id}', summary: '删除接口并解除 MCP 绑定' },
  { group: 'API', method: 'POST', path: '/apis/{id}/duplicate', summary: '复制接口' },
  { group: 'API', method: 'POST', path: '/apis/{id}/execute', summary: '跳过或校验入站认证后执行接口' },

  { group: '连接器', method: 'GET', path: '/connectors', summary: '列出连接器与使用方' },
  { group: '连接器', method: 'POST', path: '/connectors', summary: '创建连接器脚本' },
  { group: '连接器', method: 'GET', path: '/connectors/{id}', summary: '读取连接器' },
  { group: '连接器', method: 'PUT', path: '/connectors/{id}', summary: '更新连接器' },
  { group: '连接器', method: 'DELETE', path: '/connectors/{id}', summary: '删除连接器（被引用时拒绝）' },
  { group: '连接器', method: 'POST', path: '/connectors/{id}/test', summary: '用测试请求运行连接器' },

  { group: '认证', method: 'GET', path: '/auth-plugins?type=api|mcp', summary: '列出认证插件' },
  { group: '认证', method: 'POST', path: '/auth-plugins', summary: '创建认证插件' },
  { group: '认证', method: 'GET', path: '/auth-plugins/{id}', summary: '读取认证插件' },
  { group: '认证', method: 'PUT', path: '/auth-plugins/{id}', summary: '更新认证插件' },
  { group: '认证', method: 'DELETE', path: '/auth-plugins/{id}', summary: '删除认证插件（被引用时拒绝）' },
  { group: '认证', method: 'POST', path: '/auth-plugins/{id}/test', summary: '按测试上下文运行认证脚本' },

  { group: 'MCP', method: 'GET', path: '/mcp-servers', summary: '列出 MCP Server 与生成工具' },
  { group: 'MCP', method: 'POST', path: '/mcp-servers', summary: '创建 MCP Server' },
  { group: 'MCP', method: 'GET', path: '/mcp-servers/{id}', summary: '读取 MCP Server 与工具' },
  { group: 'MCP', method: 'PUT', path: '/mcp-servers/{id}', summary: '更新 MCP Server' },
  { group: 'MCP', method: 'DELETE', path: '/mcp-servers/{id}', summary: '删除 MCP Server' },
  { group: 'MCP', method: 'GET', path: '/mcp-servers/{id}/tools', summary: '预览生成的 MCP 工具定义' },
  { group: 'MCP', method: 'POST', path: '/mcp-servers/{id}/test', summary: '通过官方 MCP Client 检测连通性与调用工具' },

  { group: '文档', method: 'GET', path: '/docs', summary: '列出文档' },
  { group: '文档', method: 'POST', path: '/docs', summary: '创建草稿' },
  { group: '文档', method: 'GET', path: '/docs/{id}', summary: '读取文档' },
  { group: '文档', method: 'PUT', path: '/docs/{id}', summary: '更新文档' },
  { group: '文档', method: 'DELETE', path: '/docs/{id}', summary: '删除文档' },
  { group: '文档', method: 'POST', path: '/docs/{id}/publish', summary: '上线文档' },
  { group: '文档', method: 'POST', path: '/docs/{id}/unpublish', summary: '下线文档' },

  { group: '工具', method: 'POST', path: '/ai/mock', summary: 'AI / 内置生成器生成 Mock 数据' },
  { group: '工具', method: 'POST', path: '/ai/test', summary: '测试 OpenAI / Anthropic 协议连通性' },
  { group: '工具', method: 'POST', path: '/utils/jwt', summary: '签发 HS256 测试 Token' },

  { group: '技能', method: 'GET', path: '/skills', summary: '列出内置与自定义技能' },
  { group: '技能', method: 'POST', path: '/skills', summary: '创建自定义技能（版本 1）' },
  { group: '技能', method: 'GET', path: '/skills/{id}', summary: '读取技能与全部版本' },
  { group: '技能', method: 'PUT', path: '/skills/{id}', summary: '保存技能；内容变化时生成新版本' },
  { group: '技能', method: 'DELETE', path: '/skills/{id}', summary: '删除自定义技能' },
  { group: '技能', method: 'POST', path: '/skills/{id}/activate', summary: '启用指定历史版本' },
  { group: '技能', method: 'POST', path: '/skills/{id}/versions/{version}/preset', summary: '标记/取消预置版本' },
  { group: '技能', method: 'POST', path: '/skills/{id}/duplicate', summary: '复制技能' },

  { group: '会话', method: 'GET', path: '/studio/sessions', summary: '列出资源生成会话' },
  { group: '会话', method: 'POST', path: '/studio/sessions', summary: '创建会话（快照技能版本）' },
  { group: '会话', method: 'GET', path: '/studio/sessions/{id}', summary: '读取会话消息与资源' },
  { group: '会话', method: 'PUT', path: '/studio/sessions/{id}', summary: '重命名会话' },
  { group: '会话', method: 'DELETE', path: '/studio/sessions/{id}', summary: '删除会话' },
  { group: '会话', method: 'POST', path: '/studio/sessions/{id}/messages', summary: '发送消息，生成并执行资源动作' },

  { group: '工具', method: 'GET', path: '/settings', summary: '读取站点与大模型设置' },
  { group: '工具', method: 'PUT', path: '/settings', summary: '更新设置' },

  { group: '日志', method: 'GET', path: '/logs', summary: '查询调用日志（traceId / kind / status / path / since）' },
  { group: '日志', method: 'GET', path: '/logs/stats', summary: '日志统计与最近错误' },
  { group: '日志', method: 'GET', path: '/logs/{id}', summary: '读取单条调用日志详情（含出入参）' },
  { group: '日志', method: 'GET', path: '/traces/{traceId}', summary: '按 traceId 读取完整调用链路' },
  { group: '日志', method: 'DELETE', path: '/logs', summary: '清空调用日志' },
];

const idSchema = { type: 'string', description: '资源 ID' };

export const PLATFORM_MCP_TOOLS = [
  {
    name: 'platform_get_spec',
    description: '读取平台对象规范、接口清单、MCP 工具与版本兼容策略。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'platform_list_apis',
    description: '列出全部 API（含 Mock 数据摘要、认证与 MCP 引用）。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'platform_get_api',
    description: '按 ID 读取单个 API 的完整定义。',
    inputSchema: { type: 'object', properties: { id: idSchema }, required: ['id'] },
  },
  {
    name: 'platform_create_api',
    description:
      '创建 API。可直接传 mockData，或传 prompt 由 AI/内置生成器生成数据。创建后立即在 /gw + path 可用。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '接口名称' },
        path: { type: 'string', description: '以 / 开头，例如 /invoices' },
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'], default: 'GET' },
        type: { type: 'string', enum: ['mock', 'connector'], default: 'mock', description: '数据来源' },
        description: { type: 'string' },
        prompt: { type: 'string', description: '自然语言描述，用于生成 Mock 数据（type=mock）' },
        count: { type: 'integer', description: '生成条数，默认 8', minimum: 1, maximum: 100 },
        mockData: { type: 'array', items: { type: 'object' }, description: '直接给定的数据集（type=mock）' },
        wrapper: { type: 'string', enum: ['raw', 'standard'], default: 'standard' },
        connectorId: { type: 'string', description: 'type=connector 时必填' },
        connectorConfig: { type: 'object', description: '连接器接口级配置' },
        authPluginId: { type: 'string', description: '可选，API 认证插件 ID' },
        toolName: { type: 'string', description: 'MCP 工具名，例如 list_invoices' },
        toolDescription: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['name', 'path'],
    },
  },
  {
    name: 'platform_update_api',
    description: '更新 API 的指定字段；mockData 会替换整个数据集。',
    inputSchema: {
      type: 'object',
      properties: {
        id: idSchema,
        name: { type: 'string' },
        description: { type: 'string' },
        path: { type: 'string' },
        method: { type: 'string' },
        mockData: { type: 'array', items: { type: 'object' } },
        wrapper: { type: 'string', enum: ['raw', 'standard'] },
        authPluginId: { type: ['string', 'null'] },
        toolName: { type: 'string' },
        toolDescription: { type: 'string' },
        enabled: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'platform_test_api',
    description: '执行一个 API，返回状态码与响应体，用于创建后立即验证。',
    inputSchema: {
      type: 'object',
      properties: {
        id: idSchema,
        query: { type: 'object', description: '查询参数' },
        body: { type: 'object', description: '请求体（非 GET）' },
      },
      required: ['id'],
    },
  },
  {
    name: 'platform_delete_api',
    description: '删除 API，并从所有 MCP Server 中解除绑定。',
    inputSchema: { type: 'object', properties: { id: idSchema }, required: ['id'] },
  },
  {
    name: 'platform_list_mcp_servers',
    description: '列出 MCP Server、端点和生成工具。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'platform_create_mcp_server',
    description: '把一组 API 创建为 MCP Server，返回可连接的 /mcp/<slug> 端点。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        slug: { type: 'string', description: '小写字母/数字/-/_，省略时按名称生成' },
        description: { type: 'string' },
        apiIds: { type: 'array', items: { type: 'string' }, description: '要开放为工具的 API ID' },
        authPluginId: { type: 'string', description: 'MCP 认证插件 ID' },
        authConfig: { type: 'object', description: '认证配置，如 { token }' },
      },
      required: ['name', 'apiIds'],
    },
  },
  {
    name: 'platform_update_mcp_server',
    description: '更新 MCP Server 的名称、描述、绑定的 API、认证或启用状态。',
    inputSchema: {
      type: 'object',
      properties: {
        id: idSchema,
        name: { type: 'string' },
        description: { type: 'string' },
        apiIds: { type: 'array', items: { type: 'string' } },
        authPluginId: { type: ['string', 'null'] },
        authConfig: { type: 'object' },
        enabled: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'platform_get_mcp_server',
    description: '读取 MCP Server 详情：绑定的 API、认证配置与生成的工具。',
    inputSchema: { type: 'object', properties: { id: idSchema }, required: ['id'] },
  },
  {
    name: 'platform_list_connectors',
    description: '列出连接器脚本。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'platform_create_connector',
    description: '创建连接器脚本（buildRequest 必需，可选 fetchToken / parseResponse）。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        code: { type: 'string', description: 'JavaScript 源码' },
        config: { type: 'object' },
      },
      required: ['name', 'code'],
    },
  },
  {
    name: 'platform_list_auth_plugins',
    description: '列出认证插件（API 与 MCP 两种场景）。',
    inputSchema: {
      type: 'object',
      properties: { type: { type: 'string', enum: ['api', 'mcp'] } },
    },
  },
  {
    name: 'platform_create_auth_plugin',
    description: '创建认证插件脚本（实现 authenticate(ctx)）。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        type: { type: 'string', enum: ['api', 'mcp'] },
        description: { type: 'string' },
        code: { type: 'string' },
        defaultConfig: { type: 'object' },
      },
      required: ['name', 'type', 'code'],
    },
  },
  {
    name: 'platform_list_docs',
    description: '列出文档及其上线状态。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'platform_create_doc',
    description: '创建 Markdown 文档；publish=true 时直接上线。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string', description: 'Markdown，支持 Mermaid' },
        summary: { type: 'string' },
        slug: { type: 'string' },
        publish: { type: 'boolean' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'platform_publish_doc',
    description: '将文档上线，返回公开地址 /p/<slug>。',
    inputSchema: { type: 'object', properties: { id: idSchema }, required: ['id'] },
  },
  {
    name: 'platform_list_skills',
    description: '列出资源生成技能（内置/自定义）、当前启用版本与版本数量。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'platform_get_skill',
    description: '读取技能详情与全部版本，包括当前启用版本的完整内容。',
    inputSchema: { type: 'object', properties: { id: idSchema }, required: ['id'] },
  },
  {
    name: 'platform_create_skill',
    description:
      '创建自定义技能。content 必须是 Agent Loop 工具调用格式的提示词，说明可用的平台工具、参数约束、步骤与成功标准。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '技能名称' },
        key: { type: 'string', description: '可选稳定标识，例如 openapi-mock' },
        description: { type: 'string', description: '一句话说明适用场景' },
        content: { type: 'string', description: '技能提示词（Agent Loop 工具调用格式）' },
        tags: { type: 'array', items: { type: 'string' } },
        preset: { type: 'boolean', description: '是否标记为预置版本' },
      },
      required: ['name', 'content'],
    },
  },
  {
    name: 'platform_update_skill',
    description:
      '更新技能；content 变化时自动生成新版本，历史版本保留。修改内置技能时建议在 note 中写明变更原因。',
    inputSchema: {
      type: 'object',
      properties: {
        id: idSchema,
        name: { type: 'string' },
        description: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        enabled: { type: 'boolean' },
        note: { type: 'string', description: '新版本说明' },
        preset: { type: 'boolean', description: '新版本是否标记为预置' },
      },
      required: ['id'],
    },
  },
  {
    name: 'platform_run_skill',
    description:
      '用指定技能生成资源：自动创建会话、调用大模型（或内置技能）并执行 create_api / create_mcp_server / create_connector / create_auth_plugin / create_doc 等动作，返回生成结果。',
    inputSchema: {
      type: 'object',
      properties: {
        skillKey: { type: 'string', description: '技能标识，例如 mock-api、mcp-server、connector、auth-plugin、full-demo' },
        skillId: { type: 'string', description: '技能 ID，与 skillKey 二选一' },
        prompt: { type: 'string', description: '业务描述，例如：生成一个发票查询接口，包含 8 条数据' },
        title: { type: 'string', description: '会话标题，可选' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'platform_list_logs',
    description: '查询平台统一调用日志，可按 traceId、kind、状态、路径、时间过滤，用于排错分析。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: '返回条数，默认 50，最大 300', minimum: 1, maximum: 300 },
        traceId: { type: 'string', description: '按 traceId 精确过滤' },
        kind: { type: 'string', description: 'api / platform / mcp / agent / studio' },
        status: { type: 'string', description: 'error / ok 或具体状态码' },
        path: { type: 'string', description: '路径包含匹配' },
        since: { type: 'string', description: 'ISO 时间，只返回该时间之后的日志' },
      },
    },
  },
  {
    name: 'platform_get_log',
    description: '读取单条调用日志详情，包含脱敏后的请求参数与响应内容。',
    inputSchema: { type: 'object', properties: { id: idSchema }, required: ['id'] },
  },
  {
    name: 'platform_get_trace',
    description: '按 traceId 读取完整调用链路（按时间排序），用于定位一次请求经过的网关、平台 API、Agent 工具与 MCP 调用。',
    inputSchema: {
      type: 'object',
      properties: { traceId: { type: 'string', description: '请求头 x-trace-id 或日志中的 traceId' } },
      required: ['traceId'],
    },
  },
  {
    name: 'platform_log_stats',
    description: '读取日志统计：总量、24 小时调用/错误、按 kind 分布、高频路径与最近错误。',
    inputSchema: { type: 'object', properties: {} },
  },
];

export function buildPlatformSpec({ baseUrl }) {
  return {
    name: 'MockBridge',
    platformApiVersion: PLATFORM_API_VERSION,
    baseUrl,
    basePath: PLATFORM_API_BASE,
    gatewayBase: `${baseUrl}/gw`,
    compatibility: COMPATIBILITY_POLICY,
    versionNegotiation: {
      path: 'v1 在 URL 中声明；后续破坏性变更使用 /platform/v2',
      header: 'X-Platform-Api-Version: v1（可选，声明后服务端校验）',
      responseHeader: 'X-Platform-Api-Version',
      legacyAlias: '/admin 为兼容别名，UI 已全部使用 /platform/v1',
    },
    objects: OBJECT_SPECS,
    endpoints: ENDPOINTS,
    mcp: {
      endpoint: `${baseUrl}/mcp/platform`,
      transport: 'streamable-http',
      authPluginId: 'auth_platform',
      tools: PLATFORM_MCP_TOOLS,
      usage:
        'MCP 客户端以 Authorization: Bearer <平台 MCP Token> 连接；工具可直接创建 API、连接器、认证插件、MCP Server 与文档。',
    },
    examples: {
      createApiViaHttp: `curl -X POST ${baseUrl}${PLATFORM_API_BASE}/apis \\
  -H "content-type: application/json" \\
  -d '{"name":"发票列表","path":"/invoices","method":"GET","type":"mock","mock":{"dataset":[{"id":1,"amount":1200}],"wrapper":"standard"}}'`,
      createApiViaMcp:
        'platform_create_api({ "name": "发票列表", "path": "/invoices", "prompt": "生成 8 条发票数据，字段 invoiceNo,customer,amount,status,issuedAt" })',
      createMcpViaMcp:
        'platform_create_mcp_server({ "name": "财务 MCP", "slug": "finance", "apiIds": ["<上一步返回的 id>"], "authPluginId": "auth_mcp_token", "authConfig": { "token": "mcp-demo-token" } })',
    },
  };
}