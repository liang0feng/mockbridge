# MockBridge · 集成 Mock 工具平台

为快速 Demo 与联调而生的工具台：**Mock API、外部接口连接器、MCP Server、统一认证 SPI、在线脚本、文档中心**，以及平台自身的 API 与 MCP。

> 核心理念：对象先定规范，UI / HTTP API / MCP 工具共用一份定义。AI 可以直接通过平台 MCP 生成 API、再生成 MCP。

## 能力

- **Mock API**：JSON 数据集、AI 生成、Excel / CSV 导入；分页、过滤、包裹、延迟与错误注入。
- **连接器**：在线脚本实现 `buildRequest`，可选 `fetchToken`（带缓存）与 `parseResponse`；支持相对地址与平台注入的 HTTP / 加解密工具。
- **统一认证 SPI**：认证写成 `authenticate(ctx)` 脚本，API 与 MCP 各自选择插件，互不影响；内置 API Key、JWT(HS256)、MCP Token 与平台 Token。
- **双协议大模型**：同时支持 OpenAI Chat Completions 与 Anthropic Messages，可在线测试连通性；Mock 数据与资源生成共用同一配置。
- **公共配置中心**：站点、AI 协议、Agent Loop 步数/工具上限/历史消息/超时、日志保留统一管理；侧边栏按能力域分组。
- **技能与生成会话**：6 个内置技能驱动资源生成；Agent Loop 通过 OpenAI/Anthropic 原生工具调用多步执行平台工具（步数与工具上限可在公共配置中心调整，默认 10 步 / 5 个工具），每一步与工具结果持久化；技能可编辑并保留版本（内置/预置标记、历史版本随时启用）。
- **统一调用日志**：每次请求生成 `traceId`，网关、平台 API、MCP、Agent 工具与会话执行统一落盘；记录时间、方法/路径、状态、耗时、脱敏后的出入参，并提供日志平台 API 与 MCP 排错工具。
- **MCP Server**：一组 API = 一个 `/mcp/<slug>` 端点；Streamable HTTP、无状态、认证可插拔；内置连通性检查走官方 MCP Client。
- **平台能力 MCP**：`/mcp/platform` 暴露 27 个工具，AI 可直接创建 API、连接器、认证插件、MCP Server、文档、技能，运行技能，并查询调用日志与 trace 链路做排错。
- **在线文档**：Markdown + Mermaid 流程图，草稿 / 上线；Vditor 编辑与预览，资源本地化，不依赖 CDN。
- **版本兼容**：平台 API 固定 `/platform/v1`，v1 内只做兼容新增，破坏性变更进 v2；`/admin` 为兼容别名。

## 快速开始

```powershell
npm install
npm run dev
```

- 管理台：`http://localhost:5173`（开发）
- API 网关：`http://localhost:8790/gw`
- MCP 端点：`http://localhost:8790/mcp/<slug>`
- 平台 API：`http://localhost:8790/platform/v1`
- 平台能力 MCP：`http://localhost:8790/mcp/platform`（`Bearer platform-demo-token`）

环境变量：

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `MOCKBRIDGE_PORT` | 后端 / 网关 / MCP 端口 | `8790` |
| `MOCKBRIDGE_DATA_DIR` | 运行数据目录（`db.json`），可用于隔离测试实例 | `server/data` |
| `PORT` | 仅 Vite 开发服务器使用（预览环境会注入） | `5173` |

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
| `GET /gw/weather?city=杭州` | 连接器：取 OAuth token（缓存）→ 调用内置模拟上游 |
| `GET /gw/posts?limit=2` | 连接器：调用外网 JSONPlaceholder |
| MCP `user-center` | 3 个工具，Bearer `mcp-demo-token` |
| MCP `platform` | 平台能力 MCP，Bearer `platform-demo-token` |

内置模拟上游位于 `/upstream`，用于稳定演示连接器的 token / Bearer / 响应转换，不依赖外网。

## 平台对象规范

`GET /platform/v1/spec` 返回机器可读的规范（对象字段、60 个端点、27 个 MCP 工具、版本策略与示例）。核心对象：

| 对象 | 关键字段 |
| --- | --- |
| `Api` | id, name, method, path, type(mock/connector), authPluginId, mock, connectorId, toolName |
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
      "url": "http://localhost:8790/mcp/platform",
      "headers": { "Authorization": "Bearer platform-demo-token" }
    }
  }
}
```

给 Agent 的提示词示例：

```text
连接 MockBridge 平台 MCP，依次调用：
1. platform_get_spec 读取对象规范
2. platform_create_api 创建 /invoices：生成 8 条发票数据
3. platform_test_api 验证
4. platform_create_mcp_server：name=财务 MCP，slug=finance，绑定刚创建的 API
5. platform_create_doc（publish=true）生成接入文档
```

也可以直接运行技能：

```text
platform_run_skill({ "skillKey": "full-demo", "prompt": "生成一个设备巡检 Demo：设备列表、MCP Server 和接入文档" })
```

命令行验证：

```powershell
node scripts/platform-check.js
```

它会真实走 MCP 握手、创建 API、测试、创建 MCP Server 并读取规范。另有三项检查：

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
| 单次模型调用超时 | 120000 ms | 范围 30s - 300s |
| 日志保留 | 1000 条 | 范围 100 - 5000，降低后立即裁剪 |
| AI 协议 / 模型 / Key | — | OpenAI 兼容或 Anthropic，可测试连接 |

侧边栏已整合为「概览 / 接口与集成 / AI 生成 / 平台运维 / 文档中心 / 配置中心」。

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

每次 HTTP 请求都会在响应头返回 `x-trace-id`。网关、平台 API、MCP 工具、Agent 工具调用共享同一个 traceId（内部调用通过 `x-trace-id` 透传），日志持久化在 `server/data/db.json`，保留最近 1000 条。

- UI「调用日志」：按 traceId / 类型 / 状态 / 路径过滤，查看完整链路时间线、请求参数、响应体、上游脚本日志。
- 平台 API：`GET /logs`、`GET /logs/stats`、`GET /logs/{id}`、`GET /traces/{traceId}`。
- 平台 MCP：`platform_list_logs`、`platform_get_log`、`platform_get_trace`、`platform_log_stats`，大模型可先看统计与错误，再按 traceId 定位链路。
- 入参/出参会自动脱敏 `authorization`、`apiKey`、`token`、`secret`、`password` 等字段，并做长度与数组截断。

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
  ai.js             AI / 内置 Mock 数据生成
  upstream.js       内置模拟外部系统
  seed.js           演示数据
  data/db.json      运行时数据（首次启动生成）
src/                 React + Ant Design 管理台（全部走 /platform/v1）
scripts/             MCP 检查、Vditor 资源分发
```

## 数据与重置

运行时数据保存在 `server/data/db.json`，无需数据库，首次启动自动写入演示数据。

- UI：「配置中心 → 重置为演示数据」
- HTTP：`POST /platform/v1/reset-demo`

## 已知边界

- 脚本沙箱基于 Node `vm`，**不是安全边界**，仅适合内部 Demo；不要将管理台或脚本编辑能力暴露到公网。
- 单进程 + JSON 文件存储，适合演示，不适合并发生产写入。
- MCP 为无状态模式；不支持需要会话恢复的长连接。
- 平台 API 默认不做管理端鉴权；对外部署请加网关 / SSO，并修改 `auth_platform` 默认令牌。
- 连接器外部请求受部署网络影响；演示用的天气连接器已改为内置模拟上游。