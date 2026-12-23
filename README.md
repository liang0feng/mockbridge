# MockBridge · 集成 Mock 工具平台

为快速 Demo 与联调而生的工具台：**Mock API、外部接口连接器、MCP Server、统一认证 SPI、在线脚本、文档中心**，以及平台自身的 API 与 MCP。

> 核心理念：对象先定规范，UI / HTTP API / MCP 工具共用一份定义。AI 可以直接通过平台 MCP 生成 API、再生成 MCP。

## 能力

- **Mock API**：JSON 数据集、AI 生成、Excel / CSV 导入；分页、过滤、包裹、延迟与错误注入。
- **管理台登录**：页面与 `/platform/v1` 管理 API 使用灵基 OAuth 2.0；`/gw`、`/mcp` 等开放能力继续使用各自的认证插件。
- **连接器**：在线脚本实现 `buildRequest`，可选 `fetchToken`（带缓存）与 `parseResponse`；支持相对地址与平台注入的 HTTP / 加解密工具。
- **统一认证 SPI**：认证写成 `authenticate(ctx)` 脚本，API 与 MCP 各自选择插件，互不影响；内置 API Key、JWT(HS256)、MCP Token 与平台 Token。
- **双协议大模型**：同时支持 OpenAI Chat Completions 与 Anthropic Messages，可在线测试连通性；Mock 数据与资源生成共用同一配置。
- **公共配置中心**：站点、AI 协议、Agent Loop 步数/工具上限/历史消息/超时、日志保留统一管理；侧边栏按能力域分组。
- **二期文档中心**：文本在线编辑，PDF/DOCX/PPTX 上传预览，文件下载与版本历史，支持历史版本恢复和清理。
- **二期权限管理**：OAuth 登录用户自动落库并按 userinfo 同步手机号、用户名；内置角色权限、用户角色分配与接口级 RBAC。
- **技能与生成会话**：6 个内置技能驱动资源生成；Agent Loop 通过 OpenAI/Anthropic 原生工具调用多步执行平台工具（步数与工具上限可在公共配置中心调整，默认 10 步 / 5 个工具），每一步与工具结果持久化；技能可编辑并保留版本（内置/预置标记、历史版本随时启用）。
- **统一调用日志**：每次请求生成 `traceId`，网关、平台 API、MCP、Agent 工具与会话执行统一落盘；记录时间、方法/路径、状态、耗时、脱敏后的出入参，并提供日志平台 API 与 MCP 排错工具。
- **API 详情与测试用例**：调试结果可保存为测试用例，详情页展示示例请求/响应并即时生成 Bash/PowerShell curl。
- **MCP Server**：一组 API = 一个 `/mcp/<slug>` 端点；Streamable HTTP、无状态、认证可插拔；内置连通性检查走官方 MCP Client。
- **平台能力 MCP**：`/mcp/platform` 暴露 27 个工具，AI 可直接创建 API、连接器、认证插件、MCP Server、文档、技能，运行技能，并查询调用日志与 trace 链路做排错。
- **在线文档**：Markdown + Mermaid 流程图，草稿 / 上线；Vditor 编辑与预览，资源本地化，不依赖 CDN。
- **版本兼容**：平台 API 固定 `/platform/v1`，v1 内只做兼容新增，破坏性变更进 v2；`/admin` 为兼容别名。

## 快速开始

```powershell
npm install
npm run dev
```

- 管理台：`http://localhost:5173/mockbridge/`（开发）
- 登录页：`http://localhost:5173/mockbridge/login.html`
- API 网关：`http://localhost:28790/mockbridge/gw`
- MCP 端点：`http://localhost:28790/mockbridge/mcp/<slug>`
- 平台 API：`http://localhost:28790/mockbridge/platform/v1`
- 平台能力 MCP：`http://localhost:28790/mockbridge/mcp/platform`（`Bearer platform-demo-token`）

环境变量：

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `MOCKBRIDGE_PORT` | 后端 / 网关 / MCP 端口 | `28790` |
| `MOCKBRIDGE_DATA_DIR` | 运行数据目录（`mockbridge.db` 与文档文件），可用于隔离测试实例 | `server/data` |
| `PORT` | 仅 Vite 开发服务器使用（预览环境会注入） | `5173` |
| `MOCKBRIDGE_BASE_PATH` | 站点部署根路径 | `/mockbridge` |
| `MOCKBRIDGE_PUBLIC_BASE_URL` | 对外访问地址，用于页面展示和链接生成 | `http://localhost:28790/mockbridge` |
| `LINGEE_OAUTH_BASE_URL` | 灵基 OAuth 服务地址 | `https://app.lingee.com/work` |
| `LINGEE_CLIENT_ID` | 灵基应用 `client_id` | 无 |
| `LINGEE_CLIENT_SECRET` | 灵基应用 `client_secret`，仅服务端读取 | 无 |
| `LINGEE_REDIRECT_URI` | 普通浏览器 OAuth 回调，必须与开放平台登记值完全一致 | 无 |
| `LINGEE_WEBVIEW_CLIENT_ID` | 灵基宿主 WebView 授权使用的 `client_id`；未设置时回退到普通浏览器客户端 | `LINGEE_CLIENT_ID` |
| `LINGEE_WEBVIEW_CLIENT_SECRET` | WebView 独立客户端密钥；公共客户端可留空 | 无 |
| `LINGEE_WEBVIEW_REDIRECT_URI` | 原生 WebView 完成授权后回到概览页的地址 | 对外根路径 |
| `LINGEE_SCOPES` | 授权 scope | `openid profile` |
| `LINGEE_RESPONSE_MODE` | OAuth 授权响应模式，服务端固定使用 query | `query` |
| `MOCKBRIDGE_AUTH_SESSION_TTL` | 本地会话最长有效期（秒） | `7200` |
| `MOCKBRIDGE_AUTH_DISABLED` | 显式设为 `1` 时关闭管理台认证，仅用于本地开发 | 未设置 |
| `MOCKBRIDGE_COOKIE_SECURE` | `1` 强制添加 `Secure`，`0` 强制关闭；生产环境默认开启 | 生产开启 |
| `MOCKBRIDGE_COOKIE_SAMESITE` | Cookie SameSite 策略；跨站 iframe/WebView 使用 `none` | `lax` |
| `MOCKBRIDGE_SUPER_ADMIN_PHONE` | 超级管理员手机号，按 OAuth userinfo `phone` 精确匹配；支持逗号分隔多个 | 空 |
| `MOCKBRIDGE_DEFAULT_USER_ROLE` | 新用户默认角色 key | `viewer` |
| `MOCKBRIDGE_DOC_FILES_DIR` | 文档版本文件目录 | `${MOCKBRIDGE_DATA_DIR}/files/docs` |
| `MOCKBRIDGE_DOC_MAX_FILE_MB` | 单文件上传大小上限 | `50` |
| `MOCKBRIDGE_DOC_MAX_VERSIONS` | 单文档版本数上限 | `100` |
| `MOCKBRIDGE_DOC_ALLOW_PUBLIC_PREVIEW` | 是否允许已发布二进制文档公开预览 | `0` |
| `MOCKBRIDGE_LOG_MAX_BODY_BYTES` | 单条日志请求/响应体最大捕获字节数 | `65536` |

文档上传同时受 `MOCKBRIDGE_DOC_MAX_FILE_MB` 和反向代理请求体上限控制。Nginx 的 `client_max_body_size` 应不小于文档上限，建议配置为 `100m`，否则会在请求到达应用前返回 `413 Request Entity Too Large`。
| `MOCKBRIDGE_AI_CONTEXT_MAX_CHARS` | AI 上下文总字符预算 | `24000` |

### 多环境配置

项目自带以下环境文件：

| 文件 | 用途 |
| --- | --- |
| `.env.example` | 全部变量的说明模板，不包含真实密钥 |
| `.env.development` | 本地开发默认值，默认关闭管理台认证便于预览 |
| `.env.production` | 生产非敏感默认值，密钥留空 |
| `.env.test` | 自动化检查使用的隔离默认值 |
| `.env.local` | 所有环境通用本地覆盖，已被 Git 忽略 |
| `.env.<mode>.local` | 指定环境的本地覆盖，已被 Git 忽略 |

加载优先级从低到高：

```text
.env
.env.local
.env.<mode>
.env.<mode>.local
进程环境变量 / 部署平台注入变量
```

`mode` 默认取 `NODE_ENV`；也可以显式设置 `MOCKBRIDGE_ENV=development|test|production`。`npm run build` 由 Vite 传入 `production`，`npm start` 默认使用生产模式，`npm run dev` 默认使用开发模式。

真实 `client_secret` 请放在 `.env.development.local` 或 `.env.production.local`，不要提交到仓库。

普通浏览器登录和灵基宿主内嵌登录必须使用各自授权请求中的 OAuth 客户端兑换 code。若灵基 WebView 打开 `/mockbridge/?code=...` 时提示 `Client mismatch`，说明宿主授权使用的 `client_id` 与 `LINGEE_CLIENT_ID` 不同，应配置 `LINGEE_WEBVIEW_CLIENT_ID`，机密客户端还需配置 `LINGEE_WEBVIEW_CLIENT_SECRET`。

检查实际生效的 OAuth 配置（不输出密钥）：

```powershell
$env:NODE_ENV = "production"
npm run oauth:config
```

OAuth 成功后的跳转会携带 `#bridge_session=...`。前端将令牌保存在内存/`sessionStorage`，后续请求通过 `x-mockbridge-session` 请求头携带，因此即使 iframe 第三方 Cookie 被拦截，也能建立管理台会话。

完整复用标准见：

[灵基 OAuth 双场景接入标准](docs/standards/2026-11-29-lingee-oauth-browser-webview-standard.md)

本地只预览前端、不接灵基 OAuth 时直接使用：

```powershell
npm run dev
```

正式环境必须配置 OAuth。未配置时管理 API 返回 `503 OAUTH_NOT_CONFIGURED`，不会自动放开管理权限。

生产预览：

```powershell
npm run build
npm start
```

`npm start` 由 Express 直接托管 `web-dist` 与全部 API。

## 内置示例

| 地址 | 说明 |
| --- | --- |
| `GET /gw/users?__page=1&__size=3` + `x-api-key: demo-key-123` | Mock 用户列表，API Key 认证 |
| `GET /gw/users/3` + `x-api-key` | 路径参数 + 详情 |
| `GET /gw/orders` | 无认证 Mock 订单 |
| `GET /gw/device-health?deviceNo=DEV-1001` | 脚本 API：`handle(ctx)` 生成设备健康检查结果 |
| `GET /gw/weather?city=杭州` | 连接器：取 OAuth token（缓存）→ 调用内置模拟上游 |
| `GET /gw/posts?limit=2` | 连接器：调用外网 JSONPlaceholder |
| MCP `user-center` | 3 个工具，Bearer `mcp-demo-token` |
| MCP `platform` | 平台能力 MCP，Bearer `platform-demo-token` |

内置模拟上游位于 `/upstream`，用于稳定演示连接器的 token / Bearer / 响应转换，不依赖外网。

## 平台对象规范

`GET /platform/v1/spec` 返回机器可读的规范（对象字段、端点、MCP 工具、版本策略与示例）。核心对象：

| 对象 | 关键字段 |
| --- | --- |
| `Api` | id, name, method, path, type(mock/script/connector), authPluginId, mock, script, connectorId, toolName |
| `Connector` | id, name, code, config |
| `AuthPlugin` | id, name, type(api/mcp), code, defaultConfig |
| `McpServer` | id, name, slug, apiIds, authPluginId, authConfig |
| `Doc` | id, title, slug, content, status |
| `Skill` | id, key, name, builtin, enabled, activeVersion, latestVersion, versions（含内置/预置标记） |
| `Session` | id, title, skillId, skillVersion, messages, resources, lastSource |
| `Log` | id, traceId, kind, method, path, status, duration, request, response |

版本策略：

- 路径主版本 `/platform/v1`；
- 兼容新增不升版本；破坏性变更发布 `/platform/v2`，v1 保留一个版本周期；
- 请求头 `X-Platform-Api-Version: v1` 可选，服务端会校验并回写同名字段；
- 管理台 UI 已全部使用 `/platform/v1`，`/admin` 仅作兼容别名。

## 用 AI 生成 API 与 MCP

把平台能力 MCP 加进客户端：

```json
{
  "mcpServers": {
    "mockbridge-platform": {
      "type": "http",
      "url": "http://localhost:28790/mcp/platform",
      "headers": { "Authorization": "Bearer platform-demo-token" }
    }
  }
}
```

给 Agent 的提示词示例：

```text
连接 MockBridge 平台 MCP，依次调用：
1. platform_get_spec 读取对象规范
2. platform_create_api 创建 /invoices：type=mock，生成 8 条发票数据
3. platform_test_api 验证
4. platform_create_mcp_server：name=财务 MCP，slug=finance，绑定刚创建的 API
5. platform_create_doc（publish=true）生成接入文档
```

也可以直接运行技能：

```text
platform_run_skill({ "skillKey": "full-demo", "prompt": "生成一个设备巡检 Demo：设备列表、MCP Server 和接入文档" })
platform_run_skill({ "skillKey": "script-api", "prompt": "生成一个设备健康检查脚本 API，通过 http.request 调用外部诊断服务" })
```

命令行验证：

```powershell
node scripts/platform-check.js
```

它会真实走 MCP 握手、创建 Mock API、创建脚本 API 并调用外部 HTTP 接口、测试、创建 MCP Server、读取连接器/认证 SPI 后清理资源。另有以下检查：

- `node scripts/mcp-check.js`：检查业务 MCP 的握手、工具列表与调用；
- `node scripts/llm-check.js`：本地模拟服务，验证 OpenAI 与 Anthropic 两种协议的请求/响应格式；
- `node scripts/agent-check.js`：本地模拟工具调用，验证 OpenAI / Anthropic 两种协议的 Agent Loop；
- `node scripts/e2e-agent-check.js`：临时实例 + 模拟大模型，走真实 HTTP 会话，验证资源创建、traceId 链路与日志重启后持久化；
- `node scripts/log-check.js`：通过平台 MCP 查询日志统计、trace 链路与单条详情；
- `node scripts/skill-check.js`：通过平台 MCP 调用 `platform_run_skill`，生成资源后自动清理；
- `node scripts/mock-llm.js`：启动本地模拟大模型（8901），无 API Key 也能演示 Agent Loop。

## 公共配置中心

左侧一级菜单「配置中心」统一管理全局参数，保存后对新请求 / 新会话生效：

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| Agent Loop 最大步骤 | 10 | 达到上限会在消息中提示，可在配置中心调高后继续 |
| 单步最多工具调用 | 5 | 超出部分跳过，并把错误回灌给模型 |
| 携带历史消息数 | 12 | 每次 Agent Loop 携带的最近会话消息条数 |
| 单次模型调用超时 | 120000 ms | 范围 30s - 30min |
| 最大输出 Token 数 | 2048 tokens | 单次响应输出上限，范围 64 - 1000000；不是上下文窗口，实际上限受模型/供应商限制 |
| 日志保留 | 1000 条 | 范围 100 - 5000，降低后立即裁剪 |
| AI 协议 / 模型 / Key | — | OpenAI 兼容或 Anthropic，可测试连接 |

侧边栏已整合为「概览 / 接口与集成 / AI 生成 / 平台运维 / 文档中心 / 配置中心」。
工作区支持同时打开多个页面，通过顶部页签切换、关闭；页签会保存在当前浏览器会话中。

## AI 配置与资源生成

**公共配置中心 → AI 大模型** 支持两种协议，并可在保存前测试连接：

| 协议 | 请求地址 | 认证头 |
| --- | --- | --- |
| OpenAI 兼容 | `{baseUrl}/chat/completions`（baseUrl 通常以 `/v1` 结尾） | `Authorization: Bearer <key>` |
| Anthropic | `{baseUrl}/messages`（baseUrl 可写 `https://api.anthropic.com/v1`） | `x-api-key` + `anthropic-version` |

- 测试接口：`POST /platform/v1/ai/test`，返回实际请求地址、耗时与模型回复（或错误）。
- 未配置或调用失败时，Mock 生成与资源生成都会回退到内置生成器/技能，并在结果中标注。

**资源生成** 页面（`/studio`）：

- 生成会话：绑定技能与版本快照，消息、JSON 动作、执行结果与资源引用全部持久化；支持重命名、删除、恢复查看。
- 技能库：左侧一级菜单「技能库」（或「资源生成 → 技能库」）内置 6 个技能（Mock API / MCP Server / 连接器 / 认证插件 / 一键业务 Demo / 技能生成器）；编辑内容时生成新版本，不覆盖历史；版本可标记“内置 / 预置”，并可随时启用任意历史版本。内置技能自 v2 起按 Agent Loop 工具调用格式编写，旧版 v1 保留在版本历史中。
- 技能生成器：通过 `platform_get_spec` 动态读取对象、端点与 MCP 工具，再按需读取现有 API / MCP Server / 技能详情，根据需求调用 `platform_create_skill` 创建技能，或 `platform_update_skill` 生成新版本。
- Agent Loop：一次会话消息内，模型通过原生工具调用多次执行 `platform_create_api` / `platform_create_mcp_server` / `platform_create_connector` / `platform_create_auth_plugin` / `platform_create_doc` 等平台工具，读取工具结果后继续决策；默认最多 10 步、每步 5 个工具，可在「公共配置中心 → Agent Loop」调整。首步失败会回退一次性规划，再回退内置技能。
- 所有技能与已创建的会话都通过 `/platform/v1/skills`、`/platform/v1/studio/sessions` 暴露，平台能力 MCP 提供 `platform_list_skills`、`platform_run_skill`。

### 统一调用日志与排错

每次 HTTP 请求都会在响应头返回 `x-trace-id`。网关、平台 API、MCP 工具、Agent 工具调用共享同一个 traceId（内部调用通过 `x-trace-id` 透传），日志持久化在 SQLite 数据库 `server/data/mockbridge.db`，保留最近 1000 条。

- UI「调用日志」：按 traceId / 类型 / 状态 / 路径过滤，查看完整链路时间线、请求参数、响应体、上游脚本日志。
- 平台 API：`GET /logs`、`GET /logs/stats`、`GET /logs/{id}`、`GET /traces/{traceId}`。
- 平台 MCP：`platform_list_logs`、`platform_get_log`、`platform_get_trace`、`platform_log_stats`，大模型可先看统计与错误，再按 traceId 定位链路。
- 入参/出参会自动脱敏 `authorization`、`apiKey`、`token`、`secret`、`password` 等字段，并做长度与数组截断。

## 管理台登录认证

- 浏览器登录入口：`GET /oauth/login?returnTo=/apis`
- 授权回调：`GET /oauth/callback`，交换令牌并获取 `userinfo` 后建立 HttpOnly 会话
- 会话状态：`GET /oauth/session`
- 退出登录：`POST /oauth/logout`
- 管理写接口需要会话 Cookie 与 `x-csrf-token`

`client_secret`、`code`、`access_token` 只存在于服务端流程中，不写入前端、URL 或调用日志。当前灵基接口不提供刷新令牌和已确认的撤销接口，因此退出登录只清除本平台会话。

本地完整契约检查：

```powershell
npm run env:check
npm run auth:check
```

## 脚本契约

### 认证（API / MCP 共用）

```js
async function authenticate(ctx) {
  // ctx: headers, query, body, method, path, config, api | server
  const token = ctx.headers['x-api-key'];
  if (token !== ctx.config.key) {
    return { ok: false, status: 401, message: '凭据无效' };
  }
  return { ok: true, identity: { subject: 'demo' } };
}
```

### 连接器

| 函数 | 必需 | 说明 |
| --- | --- | --- |
| `buildRequest(ctx)` | 是 | 返回 `{ url, method, headers, query, body, timeout }` |
| `fetchToken(ctx)` | 否 | 返回 `{ token, ttl }`，平台按 ttl 缓存并注入 `ctx.token` |
| `parseResponse(ctx, res)` | 否 | `res = { status, headers, data, text }` |

注入工具：`http.request`、`utils.sha256/hmacSha256/base64*/uuid/timestamp`、`crypto`、`log`。相对 URL 会以平台地址补全。

### Mock 约定

- 数据集：对象数组；`GET /path/:id` 按主键字段匹配；
- 同名查询参数等值过滤，`keyword` 全字段模糊搜索；
- `__page` / `__size` 分页，`__delay` 延迟，`__status` 注入状态码；
- `wrapper`：`raw` 原样返回或 `standard` 返回 `{ code, message, data, pagination }`。

## 目录

```text
server/
  index.js          Express 入口、端口、版本中间件、静态托管
  routes.js         平台 API（/platform/v1，兼容 /admin）
  gateway.js        /gw 网关：匹配、认证、日志
  executor.js       Mock / 连接器统一执行
  auth.js           认证 SPI 运行器
  sandbox.js        Node VM 沙箱与注入工具
  mock.js           Mock 引擎
  connector.js      连接器引擎与 token 缓存
  mcp.js            业务 MCP（/mcp/<slug>）
  platform-mcp.js   平台能力 MCP（/mcp/platform）
  platform-spec.js  对象规范 / 端点 / 工具 / 版本策略（单一事实来源）
  llm.js            OpenAI / Anthropic 双协议适配与连通性测试
  skills.js         技能与版本管理
  skill-defaults.js 内置技能定义
  studio.js         资源生成会话、Agent Loop、动作执行与结果持久化
  logging.js        traceId、请求/响应脱敏、统一调用日志中间件
  documents.js      文档版本、文件存储、上传下载与预览
  rbac.js           OAuth 用户同步、角色权限与接口授权
  api-examples.js   API 测试用例与敏感字段占位
  ai-context.js     AI 运行时契约、场景样例与文档上下文
  script-validator.js 生成脚本语法/入口/禁止 API 校验
  ai.js             AI / 内置 Mock 数据生成
  upstream.js       内置模拟外部系统
  seed.js           演示数据
  base/             SQLite、ID、时间、配置等基础能力
  common/           通用 HTTP 与错误
  platform/         auth、security、user、role、logging
  modules/          document、api、ai 等业务模块
  http/routes/      按资源拆分的平台路由
  data/mockbridge.db  SQLite 运行时数据（首次启动生成）
src/                 React + Ant Design 管理台（全部走 /platform/v1）
scripts/             MCP 检查、Vditor 资源分发
```

## 数据与重置

运行时数据保存在 SQLite 数据库 `server/data/mockbridge.db`，首次启动自动建表并写入演示数据。架构规范见 [模块化分层与 SQLite 规范](docs/architecture/2026-11-30-modular-layering-and-sqlite.md)。

- UI：「配置中心 → 重置为演示数据」
- HTTP：`POST /platform/v1/reset-demo`

## 已知边界

- 脚本沙箱基于 Node `vm`，**不是安全边界**，仅适合内部 Demo；不要将管理台或脚本编辑能力暴露到公网。
- 单进程 + SQLite 存储，适合中小规模内部使用；大规模多实例部署仍建议拆分数据库和对象存储。
- MCP 为无状态模式；不支持需要会话恢复的长连接。
- 平台 API 默认不做管理端鉴权；对外部署请加网关 / SSO，并修改 `auth_platform` 默认令牌。
- 连接器外部请求受部署网络影响；演示用的天气连接器已改为内置模拟上游。
