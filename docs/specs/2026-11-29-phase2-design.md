# MockBridge 二期需求分析与详细设计

## 1. 文档信息

| 项目 | 内容 |
| --- | --- |
| 项目 | MockBridge 集成 Mock 工具平台 |
| 阶段 | 二期 |
| 文档类型 | 需求分析、详细设计 |
| 日期 | 2026-11-29 |
| 状态 | 待评审 |
| 适用范围 | 文档中心、权限管理、统一日志、API 详情、AI 脚本生成增强 |
| 兼容基线 | 现有静态页面、`/gw`、`/mcp`、`/platform/v1` 均保持兼容 |

> 存储部分已被 [模块化分层与 SQLite 规范](../architecture/2026-11-30-modular-layering-and-sqlite.md) 取代：运行时数据使用 SQLite，不再使用 JSON 文件。本文其余业务需求与接口设计继续有效。

本文基于用户提供的二期需求、当前仓库实现和一期运行方式整理。设计目标是让二期能力可以直接落到现有 Node/Express + React/Ant Design 架构中，同时明确哪些能力需要新增模块、哪些能力需要拆到后续阶段。

## 2. 当前系统基线

### 2.1 现有架构

| 层 | 当前实现 | 二期影响 |
| --- | --- | --- |
| 前端 | React、React Router、Ant Design、Vditor、Monaco | 新增权限管理、文档版本、API 详情、AI 上下文面板 |
| 后端 | Node、Express、`/platform/v1` 管理 API | 新增文档、用户、角色、示例、日志接口 |
| 存储 | 单个 `server/data/db.json`，单进程同步写入 | 新增元数据集合；文件内容必须落到独立文件目录 |
| 管理认证 | 灵基 OAuth 2.0，登录态保存在进程内 Map | 登录后增加用户落库、手机号同步、角色与权限装配 |
| 网关 | `/gw` 匹配 API 后执行 Mock、脚本或连接器 | 日志下沉到统一执行入口，覆盖全部执行入口 |
| 脚本 | Node `vm` 沙箱，注入 `http`、`utils`、`crypto`、`log` | 增加脚本业务日志结构化落盘 |
| AI | 技能版本、Agent Loop、平台 MCP 工具 | 增加运行环境上下文、文档上下文、场景示例、生成后校验与修复 |

### 2.2 当前能力与二期差距

| 需求域 | 当前能力 | 主要缺口 |
| --- | --- | --- |
| 文档中心 | 只有 Markdown 文档，支持 Vditor 编辑、草稿/上线、公开页 | 缺少文件格式矩阵、二进制文件、版本历史和历史版本清理 |
| 权限管理 | OAuth 能识别登录用户，但没有本地用户集合、角色和权限项 | 缺少用户管理、角色管理、用户角色分配、接口级授权 |
| 日志 | 已有 traceId、网关和平台 API 日志、脚本日志作为父日志字段展示 | 缺少统一执行切面、完整请求/响应头、独立脚本业务日志查询 |
| API 能力 | API 编辑页可调试，但测试请求和响应不保存 | 缺少测试用例、示例请求/响应、详情页和 curl 即时生成 |
| AI 能力 | 技能提示词较通用，Agent 能调用平台工具 | 缺少运行时契约、文档上下文、场景代码样例、输出校验与自动修复 |

### 2.3 现有约束

1. 当前数据层是单进程 JSON 文件存储，不适合把 PDF、DOCX、PPTX 二进制直接写入 `db.json`。
2. 当前 `docs` 集合只保存 Markdown 正文，没有版本号、文件 MIME、校验和和存储位置。
3. 当前 `logs` 集合有统一 traceId，但日志写入点分散，脚本 `log()` 只是执行结果的一部分。
4. 当前管理端 OAuth 会话在内存中，进程重启后用户需要重新登录，这是可接受的；但用户与角色数据必须持久化。
5. 所有二期接口应优先采用新增字段、新增端点、新增 MCP 工具的方式进入 `/platform/v1`，避免破坏一期客户端。
6. 文件预览必须遵守“简单文本可编辑，复杂格式只预览”的边界，不在二期实现浏览器内完整 Office 编辑。

## 3. 需求分析

### 3.1 二期目标

1. 把文档中心升级为支持文本编辑、复杂文件预览、文件上传下载和版本历史的统一文档资产中心。
2. 在 OAuth 身份之上建立平台内用户、角色和权限模型，实现最小权限管理。
3. 建立覆盖网关、平台 API、MCP、Agent 和脚本的统一日志切面，使脚本业务日志可检索、可定位。
4. 提供可保存、可复用的 API 测试用例，并基于测试用例生成接口详情示例与 curl 命令。
5. 用“运行环境 + 资源契约 + 文档上下文 + 场景样例 + 校验修复”替代简单提示词，提高 AI 生成脚本的可运行性和契约一致性。

### 3.2 非目标

1. 不在二期实现 DOCX、PPTX 的在线结构化编辑，只做预览、上传、下载和版本管理。
2. 不在二期引入完整 WOPI/OnlyOffice 协作编辑服务。
3. 旧二进制格式 `.doc`、`.ppt` 非二期必须能力，不提供在线预览承诺；二期 Office 预览范围为 `.docx` 和 `.pptx`。
4. 不把脚本沙箱升级为真正的安全隔离环境；沙箱仍然只适合内部工具平台。
5. 不把 JSON 文件存储替换为数据库或对象存储；数据量和并发达到阈值后另立三期存储演进。
6. 不默认把用户与角色写操作开放给平台 MCP，避免 AI 或外部 Agent 进行权限提升。

### 3.3 用户角色

| 角色 | 典型职责 | 需要的核心权限 |
| --- | --- | --- |
| 平台管理员 | 管理用户、角色、全局配置、日志和所有资源 | 全量权限 |
| 开发人员 | 创建 API、连接器、MCP、脚本和文档 | 资源读写、AI 生成、日志查看 |
| 测试人员 | 调试 API、保存测试用例、查看日志 | API 读、API 调试、API 示例写、日志读 |
| 文档维护人员 | 上传文档、维护版本、发布文档 | 文档读写、文档版本清理、发布 |
| 只读用户 | 查看概览、接口、文档和日志 | 各模块只读权限 |

### 3.4 功能需求

#### 3.4.1 文档中心

| 编号 | 需求 | 验收要点 |
| --- | --- | --- |
| DOC-01 | 支持 `md`、`txt`、`json`、`yaml/yml`、`xml`、`ini/conf/config`、`properties` 等文本格式的编辑与预览 | 保存后重新打开内容和格式正常；JSON 可格式化；Markdown 保留 Mermaid |
| DOC-02 | 支持 `pdf`、`docx`、`pptx` 的预览 | 管理员可预览；无法预览时给出明确原因，不出现白屏 |
| DOC-03 | 支持复杂文件上传新增、更新、下载、删除 | 每次上传或替换都生成版本；删除后公开入口失效但历史记录可追溯 |
| DOC-04 | 所有文档保存、上传、替换、删除都记录版本 | 版本号单调递增，记录操作人、时间、校验和、文件大小、操作类型 |
| DOC-05 | 支持历史版本查看、下载、恢复和清除 | 当前版本不可清除；清除需要权限确认并留下审计日志 |
| DOC-06 | 保留现有文档草稿/上线能力 | 一期 Markdown 文档继续兼容读取，首次保存时生成 v1 版本 |

格式能力矩阵：

| 格式 | 编辑 | 预览 | 上传/更新 | 下载 | 版本 |
| --- | --- | --- | --- | --- | --- |
| Markdown | 是 | 是，Vditor/Mermaid | 可选 | 是 | 是 |
| 纯文本类 | 是 | 是，代码/文本预览 | 可选 | 是 | 是 |
| JSON/YAML/XML/配置 | 是 | 是，语法高亮 | 可选 | 是 | 是 |
| PDF | 否 | 是，PDF.js | 是 | 是 | 是 |
| DOCX | 否 | 是，客户端渲染 | 是 | 是 | 是 |
| PPTX | 否 | 客户端渲染或转 PDF 预览 | 是 | 是 | 是 |

默认策略：

- `docx` 使用轻量客户端预览。
- `pdf` 使用 PDF.js。
- `pptx` 优先使用轻量渲染器；无法覆盖的版式可通过可选 LibreOffice 转 PDF 预览。
- `.doc`、`.ppt` 旧二进制格式非二期范围。若用户上传，接口返回 `UNSUPPORTED_DOC_FORMAT`，界面提示转换为 `.docx` 或 `.pptx` 后再上传。

#### 3.4.2 权限管理

| 编号 | 需求 | 验收要点 |
| --- | --- | --- |
| IAM-01 | 初次登录自动创建用户 | 以 OAuth `sub` 作为稳定身份键；重复登录不重复创建 |
| IAM-02 | 保存用户手机号、用户名和显示名 | 从 OAuth userinfo 的 `phone`、`username`、`display_name` 自动同步；非空值覆盖旧值 |
| IAM-03 | 角色定义 | 可创建、编辑、停用角色；角色包含权限项集合 |
| IAM-04 | 角色分配权限项 | 权限项由平台内置目录提供，角色只能选择合法权限 |
| IAM-05 | 用户分配角色 | 管理员可给用户分配一个或多个角色 |
| IAM-06 | 权限校验 | 管理端页面和 `/platform/v1` 写操作均按权限校验；无权限返回 403 |
| IAM-07 | 首个管理员引导 | 在环境变量配置文件设置超级管理员手机号；登录 userinfo 的 `phone` 与之匹配时自动分配 `super-admin` |
| IAM-08 | 权限审计 | 用户、角色、权限变更写入统一日志，`kind=audit` |

推荐内置角色：

| 角色 | 说明 | 默认权限 |
| --- | --- | --- |
| `super-admin` | 超级管理员 | 全部权限，不可删除 |
| `platform-admin` | 平台管理员 | 用户、角色、日志、配置、资源读 |
| `developer` | 开发人员 | API、连接器、MCP、认证、技能、文档、AI 生成 |
| `tester` | 测试人员 | API 读/调试、测试用例写、日志读 |
| `doc-manager` | 文档管理员 | 文档读写、版本清理、发布 |
| `viewer` | 只读用户 | 概览、API、MCP、文档、日志只读 |

权限项建议采用“资源 + 动作”编码：

```text
overview:read
api:read
api:write
api:debug
api:example:write
connector:read
connector:write
auth-plugin:read
auth-plugin:write
mcp-server:read
mcp-server:write
doc:read
doc:write
doc:version:delete
doc:publish
log:read
log:delete
skill:read
skill:write
session:read
session:write
setting:read
setting:write
user:read
user:write
role:read
role:write
audit:read
```

#### 3.4.3 统一日志

| 编号 | 需求 | 验收要点 |
| --- | --- | --- |
| LOG-01 | 统一日志切面覆盖网关、平台 API、MCP、Agent、脚本执行 | 同一 traceId 下能看到完整链路 |
| LOG-02 | 记录请求头、请求体、响应头、响应体 | 敏感字段脱敏，超长内容和数组截断 |
| LOG-03 | 记录脚本 `log()` / `console.*()` 业务日志 | 日志可按 traceId、API、脚本、级别查询 |
| LOG-04 | 保持一期日志查询能力 | 原 `/logs`、`/traces`、`/logs/stats` 不破坏 |
| LOG-05 | 日志保留与清理 | 统一保留策略；脚本日志和审计日志有明确保留范围 |
| LOG-06 | 日志详情可定位问题 | 展示入口、执行阶段、耗时、状态、上游状态、脚本异常栈摘要 |

日志类型建议：

| kind | 说明 |
| --- | --- |
| `api` | `/gw` 业务接口执行 |
| `platform` | `/platform/v1` 管理接口 |
| `mcp` | MCP 工具调用 |
| `agent` | Agent Loop 单次工具调用 |
| `studio` | 生成会话整体执行 |
| `script` | 脚本业务日志，来自 `log()` / `console.*()` |
| `audit` | 用户、角色、文档版本清理等管理审计 |

#### 3.4.4 API 详情与测试用例

| 编号 | 需求 | 验收要点 |
| --- | --- | --- |
| API-01 | API 详情页展示示例请求头、请求体、响应头、响应体 | 响应示例只能来源于已保存测试用例 |
| API-02 | 调试结果可保存为测试用例 | 保存名称、请求参数、请求头、请求体、响应快照、保存人 |
| API-03 | 详情页按当前请求参数即时生成 curl | 修改请求头或请求体后 curl 同步变化 |
| API-04 | 支持多测试用例 | 可设置默认示例、重命名、删除和重新执行 |
| API-05 | 不泄露敏感数据 | 保存和展示时脱敏 `Authorization`、`token`、`secret` 等字段；curl 对敏感值使用占位符 |
| API-06 | 兼容现有调试台 | 原 `/apis/:id/execute` 继续可用，新增示例保存入口 |

#### 3.4.5 AI 脚本生成

| 编号 | 需求 | 验收要点 |
| --- | --- | --- |
| AI-01 | 提示词包含真实运行环境 | 明确 `ctx`、返回值、超时、注入工具、禁止项 |
| AI-02 | 提示词包含文档中心相关内容 | 用户可显式选择文档；系统可自动选择匹配文档并限制长度 |
| AI-03 | 提示词包含常见场景代码示例 | 至少覆盖日志、请求解析、HTTP 请求、认证、响应、错误处理 |
| AI-04 | 生成脚本经过静态校验和试运行 | 语法、入口函数、禁止 API、返回值契约校验 |
| AI-05 | 失败自动修复一次 | 校验错误回灌模型进行修复；仍失败则返回可理解错误 |
| AI-06 | 不编造资源 ID 和字段 | 使用平台真实工具、真实对象规范和当前资源目录 |
| AI-07 | 结果可追溯 | 会话消息记录使用的文档、上下文摘要、模型、耗时和校验结果 |

### 3.5 非功能需求

| 类别 | 要求 |
| --- | --- |
| 兼容性 | `/platform/v1` 内只做兼容新增；现有 UI 和 API 字段保留 |
| 安全性 | RBAC 默认拒绝；敏感头脱敏；上传文件校验扩展名、MIME 和 magic bytes；防路径穿越 |
| 性能 | 文本编辑响应 P95 小于 300ms；文件上传 50MB 以内不阻塞事件循环；版本列表分页 |
| 容量 | 默认单文件 50MB，单文档版本 100 个，可通过环境变量调整 |
| 可靠性 | 文件先写临时目录再原子移动；元数据与文件写入失败可回滚 |
| 可维护性 | 文档、权限、日志、示例分别封装 service；前端按页面模块拆分 |
| 可测试性 | 空库初始化、权限矩阵、文件版本、日志切面、curl 生成均需自动化测试 |
| 可观测性 | 所有新增写操作写入审计日志；关键失败包含 traceId |

## 4. 方案选择

### 4.1 文档版本存储

| 方案 | 说明 | 优点 | 缺点 |
| --- | --- | --- | --- |
| A. 继续在 `docs` 内嵌 `versions[]` | 版本内容继续写入 `db.json` | 改动最小 | 二进制不可入库；db.json 快速膨胀；并发写风险 |
| B. `docs` 元数据 + `docVersions` 元数据 + 文件目录 | 文本和文件内容都放文件系统，数据库只存元数据 | 与现架构兼容；可支持大文件；易做校验和、下载、清理 | 需要文件目录备份 |
| C. 外部对象存储 + 文档服务 | 引入 MinIO/S3 和独立文档服务 | 扩展性最好 | 二期过重，部署复杂 |

推荐：方案 B。二期先以本地文件目录实现存储接口，保留将来替换为对象存储的可能。

### 4.2 复杂格式预览

| 方案 | 说明 | 优点 | 缺点 |
| --- | --- | --- | --- |
| A. 全部客户端渲染 | PDF.js、docx-preview、pptx 渲染器 | 无需服务端转换；部署轻 | PPTX 版式覆盖有限 |
| B. 客户端优先 + 服务端转换兜底 | 轻量格式客户端渲染，无法覆盖的 PPTX 转 PDF | 覆盖更完整 | 需要可选 LibreOffice |
| C. OnlyOffice/WOPI | 完整在线预览编辑 | 能力强 | 部署重；与“仅预览复杂格式”范围不匹配 |

推荐：方案 B。前端通过统一 `PreviewAdapter` 选择渲染器；服务端提供可选 `/docs/:id/preview`，部署没有转换器时返回明确的 `PREVIEW_UNAVAILABLE`。

### 4.3 权限来源

| 方案 | 说明 | 优点 | 缺点 |
| --- | --- | --- | --- |
| A. 复用外部系统角色 | 完全按 OAuth claims 判断 | 无需本地管理 | 无法在平台内精细分配权限 |
| B. 本地 RBAC | OAuth 负责身份，平台维护用户、角色、权限 | 满足需求；可审计；实现可控 | 需要用户和角色管理 |
| C. 外部 IAM 对接 | 接企业统一权限中心 | 长期一致性好 | 二期缺少明确接口 |

推荐：方案 B。OAuth 只解决“是谁”，平台 RBAC 解决“能做什么”。

### 4.4 AI 生成增强

| 方案 | 说明 | 优点 | 缺点 |
| --- | --- | --- | --- |
| A. 仅扩写提示词 | 把规范写进技能文本 | 实现快 | 容易漂移，无法验证 |
| B. 上下文装配 + 校验修复 | 运行时契约、样例、文档、资源上下文按需拼装 | 可维护；可测试；可追踪 | 需要新增上下文模块 |
| C. 微调专用模型 | 用平台样本训练 | 长期效果可能更好 | 成本高，二期不现实 |

推荐：方案 B。提示词仍由技能版本管理，但系统提示词由代码按资源类型动态装配。

## 5. 总体设计

### 5.1 逻辑架构

```mermaid
flowchart LR
  UI[React 管理台] --> API[/platform/v1]
  GW[/gw] --> EXEC[executeApi 统一执行入口]
  MCP[/mcp/:slug] --> EXEC
  API --> EXEC
  API --> DOC[DocumentService]
  API --> IAM[RbacService]
  API --> EXAMPLE[ApiExampleService]
  API --> LOG[LogService]
  EXEC --> SCRIPT[Script Runtime]
  EXEC --> MOCK[Mock Engine]
  EXEC --> CONN[Connector Engine]
  SCRIPT --> LOG
  DOC --> META[(db.json)]
  DOC --> FILES[(data/files)]
  IAM --> META
  EXAMPLE --> META
  LOG --> META
  AI[AiContextService] --> DOC
  AI --> SKILL[Skill/Agent Loop]
  SKILL --> API
```

### 5.2 新增或调整模块

| 模块 | 责任 |
| --- | --- |
| `server/documents.js` | 文档元数据、版本、文件存储、预览适配、公开访问 |
| `server/rbac.js` | 权限目录、角色解析、用户授权、权限中间件 |
| `server/user-provision.js` | OAuth 登录用户落库、手机号同步、默认角色 |
| `server/log-context.js` | trace 上下文、请求/响应捕获、脚本业务日志缓冲 |
| `server/api-examples.js` | 测试用例保存、执行结果快照、示例查询 |
| `server/ai-context.js` | 运行时契约、场景样例、文档上下文、上下文预算 |
| `src/pages/AccessUsers.jsx` | 用户管理 |
| `src/pages/AccessRoles.jsx` | 角色与权限分配 |
| `src/pages/ApiDetail.jsx` | API 详情、示例、curl |
| `src/pages/DocViewer.jsx` | 多格式文档查看与版本抽屉 |
| `src/components/DocVersionList.jsx` | 文档版本列表、恢复、清理 |
| `src/components/ApiExamplePanel.jsx` | 测试用例与请求/响应示例 |

## 6. 数据设计

### 6.1 存储集合

`COLLECTIONS` 新增：

```text
users
roles
docVersions
apiExamples
```

权限项不单独建集合，使用代码内置 `PERMISSION_CATALOG`，避免权限目录被误改。需要审计时只记录角色绑定了哪些权限。

### 6.2 Document

```json
{
  "id": "doc_xxx",
  "title": "接口联调说明",
  "slug": "api-guide",
  "summary": "供联调使用的接口说明",
  "format": "md",
  "editMode": "editable",
  "status": "draft",
  "allowPublicPreview": false,
  "currentVersionId": "ver_xxx",
  "latestVersionNo": 3,
  "mimeType": "text/markdown",
  "size": 8320,
  "checksum": "sha256:...",
  "createdBy": "usr_xxx",
  "updatedBy": "usr_xxx",
  "publishedAt": null,
  "deletedAt": null,
  "createdAt": "2026-11-29T10:00:00.000Z",
  "updatedAt": "2026-11-29T10:10:00.000Z"
}
```

字段规则：

| 字段 | 说明 |
| --- | --- |
| `format` | 小写扩展名，例如 `md`、`json`、`pdf`、`docx`、`pptx` |
| `editMode` | `editable` 或 `preview-only` |
| `status` | 保留 `draft` 或 `published`；软删除使用 `deletedAt`，不新增不可兼容状态值 |
| `allowPublicPreview` | 是否允许已发布二进制文档通过公开页预览，默认 `false` |
| `currentVersionId` | 当前展示版本 |
| `latestVersionNo` | 最新版本号，恢复历史版本时仍递增 |
| `checksum` | SHA-256，用于去重和完整性校验 |

### 6.3 DocumentVersion

```json
{
  "id": "ver_xxx",
  "docId": "doc_xxx",
  "versionNo": 3,
  "action": "save",
  "fileName": "api-guide.md",
  "mimeType": "text/markdown",
  "size": 8320,
  "checksum": "sha256:...",
  "storageKey": "docs/doc_xxx/ver_xxx.md",
  "createdBy": "usr_xxx",
  "createdAt": "2026-11-29T10:10:00.000Z",
  "note": "补充认证说明",
  "sourceVersionNo": null
}
```

`action` 枚举：

```text
create
save
upload
replace
delete
restore
```

规则：

1. 相同文档内容且校验和一致的重复保存默认不创建新版本，接口返回当前版本并标记 `unchanged=true`。
2. 恢复历史版本不会修改旧版本，而是以旧版本内容创建一个新的 `restore` 版本。
3. 删除文档时创建 `delete` 版本，文档设置 `deletedAt`，公开访问立即失效。
4. 清除历史版本只删除版本记录和对应文件；当前版本永远不可删除。
5. 文件版本写入采用“临时文件 -> 校验 -> 原子重命名 -> 更新元数据”的顺序。

### 6.4 User

```json
{
  "id": "usr_xxx",
  "provider": "lingee",
  "subject": "oauth-sub",
  "username": "zhangsan",
  "displayName": "张三",
  "phone": "13800000000",
  "phoneSource": "oauth",
  "email": "zhangsan@example.com",
  "avatar": "",
  "tenantId": "tenant-xxx",
  "status": "active",
  "roleIds": ["role_viewer"],
  "lastLoginAt": "2026-11-29T10:00:00.000Z",
  "profileSyncedAt": "2026-11-29T10:00:00.000Z",
  "createdAt": "2026-11-29T10:00:00.000Z",
  "updatedAt": "2026-11-29T10:00:00.000Z"
}
```

用户唯一键：`provider + subject`。

OAuth userinfo 字段映射：

| userinfo 字段 | 本地字段 | 说明 |
| --- | --- | --- |
| `sub` | `subject` | 稳定用户标识，必填 |
| `phone` | `phone` | 手机号，二期主字段 |
| `username` | `username` | 用户名 |
| `display_name` | `displayName` | 显示名 |
| `tenant_id` | `tenantId` | 租户标识，可选 |
| `email` | `email` | 邮箱，可选 |

手机号同步优先级：

```text
userinfo.phone
userinfo.phone_number
userinfo.mobile
userinfo.mobile_phone
tokenData.phone
```

同步规则：

1. OAuth 登录成功并取得 userinfo 后，立即按 `provider + subject` 查询或创建用户。
2. OAuth userinfo 是 `phone`、`username`、`displayName` 的权威来源；每次登录同步非空值，并更新 `profileSyncedAt`。
3. OAuth 返回空字段时不覆盖本地已有非空值，避免临时接口异常把用户资料清空。
4. 手机号做标准化：去除空格和连字符，保留 `+` 前缀，允许国内手机号和国际号码。
5. 用户管理页默认只展示手机号和用户名，不提供手工覆盖，避免与 OAuth 下次登录同步冲突。
6. 手机号缺失时用户仍可创建，但不参与超级管理员匹配，并写入告警日志。

超级管理员引导配置：

```dotenv
# 支持单个手机号，也支持英文逗号分隔多个手机号。
MOCKBRIDGE_SUPER_ADMIN_PHONE=13800000000
```

引导规则：

1. 拿到 userinfo 并标准化 `phone` 后，与环境变量中的手机号列表做精确匹配。
2. 匹配成功时确保用户拥有 `super-admin` 角色，分配动作幂等。
3. 不按 username、displayName 或 tenantId 匹配超级管理员，避免同名或展示名变化导致误授权。
4. 未匹配且用户没有角色时，分配 `MOCKBRIDGE_DEFAULT_USER_ROLE` 指定的默认角色，默认 `viewer`。
5. 环境变量中移除某个手机号后，不会自动撤销已分配的超级管理员角色，必须由管理员在用户管理中调整，避免误锁死。
6. 用户库为空且未配置 `MOCKBRIDGE_SUPER_ADMIN_PHONE` 时，服务仍可启动，但启动日志必须明确告警：当前没有可自动获得超级管理员权限的手机号。

### 6.5 Role

```json
{
  "id": "role_developer",
  "key": "developer",
  "name": "开发人员",
  "description": "API、连接器、MCP、技能与文档开发",
  "permissions": ["api:read", "api:write", "api:debug", "doc:read", "doc:write"],
  "system": false,
  "status": "active",
  "createdAt": "2026-11-29T10:00:00.000Z",
  "updatedAt": "2026-11-29T10:00:00.000Z"
}
```

`super-admin` 为系统角色，权限解析时直接使用 `*` 语义，不允许删除或移除 `role:write`、`user:write`。

### 6.6 ApiExample

```json
{
  "id": "exm_xxx",
  "apiId": "api_xxx",
  "name": "查询第一页用户",
  "isDefault": true,
  "request": {
    "query": { "__page": 1, "__size": 3 },
    "headers": { "x-api-key": "<YOUR_API_KEY>" },
    "body": null,
    "pathParams": {}
  },
  "response": {
    "status": 200,
    "headers": { "content-type": "application/json; charset=utf-8" },
    "body": { "code": 0, "message": "success", "data": [] },
    "duration": 18,
    "traceId": "tr_xxx"
  },
  "createdBy": "usr_xxx",
  "createdAt": "2026-11-29T10:00:00.000Z",
  "updatedAt": "2026-11-29T10:00:00.000Z"
}
```

保存规则：

1. 敏感请求头值替换为占位符，例如 `Authorization: Bearer <YOUR_TOKEN>`。
2. 响应体按统一日志脱敏规则处理。
3. `response.headers` 只保留业务可展示字段，`set-cookie` 永不保存。
4. 每个 API 最多一个默认示例；设置新默认时取消其他示例的默认标记。

### 6.7 Log 扩展字段

保留现有字段，新增：

```json
{
  "entry": "gateway | platform | mcp | agent | studio",
  "stage": "request | auth | execute | response",
  "requestHeaders": {},
  "responseHeaders": {},
  "scriptLogs": [],
  "level": "debug | info | warn | error",
  "source": "script | platform | gateway | mcp",
  "message": "业务日志文本",
  "data": {},
  "error": {
    "name": "TypeError",
    "message": "xxx",
    "stackSummary": "..."
  }
}
```

脚本业务日志单独写入 `logs` 集合，`kind=script`，同时在父执行日志中保留 `scriptLogs` 摘要，保证详情页兼容一期展示。

### 6.8 文件目录

```text
${MOCKBRIDGE_DATA_DIR}/
  db.json
  files/
    docs/
      <docId>/
        <versionId>.<ext>
        .tmp/
```

路径约束：

1. 只使用平台生成的 `docId`、`versionId` 和受控扩展名拼接路径。
2. 不信任上传文件名；原文件名只作为展示字段。
3. 写入前确认最终绝对路径仍在 `files/docs` 根目录内。
4. 文件下载响应使用 `Content-Disposition: attachment`，预览响应使用经过 MIME 校验的 `Content-Type`。

## 7. 核心流程设计

### 7.1 文档创建与版本写入

```mermaid
sequenceDiagram
  participant UI
  participant API
  participant Doc as DocumentService
  participant FS as FileStore
  participant DB

  UI->>API: POST /docs 或 /docs/upload
  API->>Doc: validate metadata + file
  Doc->>FS: write temp file
  Doc->>Doc: calculate sha256
  Doc->>FS: atomic rename version file
  Doc->>DB: insert docVersions
  Doc->>DB: insert docs currentVersionId
  Doc-->>API: doc + version
  API-->>UI: 201 Created
```

失败处理：

1. 文件写入失败时不插入元数据。
2. 元数据写入失败时删除已落盘文件并返回 500。
3. 重试上传同一内容时返回已有版本或创建新的 `replace` 版本由请求参数 `force=true` 决定。

### 7.2 历史版本恢复与清除

恢复：

```text
GET /docs/:id/versions/:versionId/content
  -> 读取旧版本文件
  -> 校验 checksum
  -> 写入新版本号文件
  -> 新增 action=restore 的 docVersion
  -> 更新 doc.currentVersionId 与 latestVersionNo
```

清除：

```text
DELETE /docs/:id/versions
body: { versionIds: ["ver_a"], olderThanVersionNo: 5 }
  -> 校验 doc:version:delete
  -> 排除 currentVersionId
  -> 删除文件
  -> 删除 docVersions
  -> 写 kind=audit 日志
```

### 7.3 权限校验流程

```mermaid
sequenceDiagram
  participant Browser
  participant OAuth
  participant RBAC
  participant API

  Browser->>OAuth: 登录
  OAuth->>OAuth: 取 userinfo
  OAuth->>RBAC: provisionUser(claims)
  RBAC-->>OAuth: user + roles + permissions
  OAuth-->>Browser: session(user, permissions, csrf)
  Browser->>API: 请求 /platform/v1/*
  API->>OAuth: requireOAuth
  API->>RBAC: requirePermission(code)
  RBAC-->>API: allow / deny
```

`requireOAuth` 只负责身份，`requirePermission` 负责授权。本地开发关闭认证时使用虚拟 `local-admin` 并赋予超级管理员权限。

### 7.4 统一日志切面

```mermaid
sequenceDiagram
  participant Client
  participant Middleware
  participant Exec as executeApi
  participant Script
  participant LogCtx
  participant Store

  Client->>Middleware: HTTP 请求 + x-trace-id
  Middleware->>LogCtx: 建立 trace context
  Middleware->>Exec: 执行
  Exec->>Script: 调用 handle(ctx)
  Script->>LogCtx: log("...")
  LogCtx-->>LogCtx: 缓冲 script 日志
  Exec-->>Middleware: status/body/headers
  Middleware->>LogCtx: 捕获响应头/体
  Middleware->>Store: 批量写执行日志 + script 日志
```

落地要点：

1. 使用 Node `AsyncLocalStorage` 建立请求上下文。
2. `traceMiddleware` 生成 traceId 后创建上下文。
3. `requestLogger` 捕获请求头、请求体、响应头、响应体和耗时。
4. `executeApi` 记录业务执行日志，带 `entry`、`apiId`、`type`、`traceId`。
5. 沙箱注入的 `log()`、`console.*()` 写入上下文缓冲，响应完成时批量持久化。
6. 内部 `papi()` 调用统一透传 `x-trace-id`，保证平台 MCP、Agent、平台 API 日志串成一条链路。

### 7.5 AI 脚本生成

```mermaid
sequenceDiagram
  participant User
  participant Studio
  participant AIContext
  participant LLM
  participant Validator
  participant Platform

  User->>Studio: 描述脚本需求 + 可选文档
  Studio->>AIContext: 组装运行时契约、资源上下文、文档和样例
  AIContext-->>Studio: 有预算的 prompt
  Studio->>LLM: 生成 handle(ctx)
  LLM-->>Studio: scriptCode + 说明
  Studio->>Validator: 语法/契约/dry-run 校验
  Validator-->>Studio: pass 或 errors
  alt 校验失败
    Studio->>LLM: errors + 原始任务，修复一次
    LLM-->>Studio: repaired script
    Studio->>Validator: 再次校验
  end
  Studio->>Platform: platform_create_api / update_api
  Platform-->>Studio: 资源结果
  Studio-->>User: 脚本、校验记录、资源地址
```

## 8. 接口设计

所有新增接口默认挂在 `/platform/v1`，需要 OAuth 和 `requirePermission`。公开文档接口继续使用 `/public`。

### 8.1 文档

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/docs` | `doc:read` | 列表，支持 `format/status/q/limit` |
| POST | `/docs` | `doc:write` | 创建文本文档，兼容一期 `content` 字段 |
| POST | `/docs/upload` | `doc:write` | multipart 上传 PDF、DOCX、PPTX 或文本文件 |
| GET | `/docs/:id` | `doc:read` | 文档元数据 + 当前版本 + 预览信息 |
| PUT | `/docs/:id` | `doc:write` | 更新元数据；正文变化会生成新版本 |
| DELETE | `/docs/:id` | `doc:write` | 软删除并写 `delete` 版本 |
| POST | `/docs/:id/publish` | `doc:publish` | 上线 |
| POST | `/docs/:id/unpublish` | `doc:publish` | 下线 |
| GET | `/docs/:id/versions` | `doc:read` | 分页列出历史版本 |
| POST | `/docs/:id/versions` | `doc:write` | 保存新的文本版本 |
| POST | `/docs/:id/versions/upload` | `doc:write` | 上传新文件版本 |
| GET | `/docs/:id/versions/:versionId` | `doc:read` | 版本详情 |
| GET | `/docs/:id/versions/:versionId/content` | `doc:read` | 返回文本或文件流 |
| GET | `/docs/:id/versions/:versionId/download` | `doc:read` | 下载原始文件 |
| POST | `/docs/:id/versions/:versionId/restore` | `doc:write` | 恢复为新版本 |
| DELETE | `/docs/:id/versions/:versionId` | `doc:version:delete` | 清除单个非当前版本 |
| DELETE | `/docs/:id/versions` | `doc:version:delete` | 批量清理非当前版本 |
| GET | `/public/docs/:slug` | 公开 | 保留一期；文本文档返回正文 |
| GET | `/public/docs/:slug/content` | 公开 | 仅在已发布且 `allowPublicPreview=true` 时返回二进制文档预览/下载 |

创建文本文档示例：

```json
{
  "title": "接口联调说明",
  "slug": "api-guide",
  "summary": "供联调使用",
  "format": "md",
  "content": "# 接口联调说明"
}
```

上传接口字段：

```text
file: multipart file
title: string
slug: string
summary: string
format: string
note: string
```

错误码：

| 错误码 | HTTP | 说明 |
| --- | --- | --- |
| `UNSUPPORTED_DOC_FORMAT` | 415 | 不支持的扩展名或 MIME |
| `FILE_TOO_LARGE` | 413 | 超过单文件限制 |
| `DOC_VERSION_NOT_FOUND` | 404 | 版本不存在 |
| `CURRENT_VERSION_DELETE_FORBIDDEN` | 409 | 不能删除当前版本 |
| `DOC_CHECKSUM_MISMATCH` | 409 | 文件校验失败 |
| `PREVIEW_UNAVAILABLE` | 422 | 当前部署缺少该格式预览能力 |

### 8.2 用户与角色

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/me` | 已登录 | 当前用户、角色和权限 |
| GET | `/users` | `user:read` | 用户列表 |
| GET | `/users/:id` | `user:read` | 用户详情 |
| PATCH | `/users/:id` | `user:write` | 修改状态、角色；手机号和用户名以 OAuth 同步为准 |
| GET | `/roles` | `role:read` | 角色列表 |
| POST | `/roles` | `role:write` | 创建角色 |
| PUT | `/roles/:id` | `role:write` | 更新角色和权限项 |
| DELETE | `/roles/:id` | `role:write` | 删除非系统且未绑定的角色 |
| GET | `/permissions` | `role:read` | 权限项目录 |

`PATCH /users/:id` 示例：

```json
{
  "status": "active",
  "roleIds": ["role_developer"]
}
```

防锁死规则：

1. 至少保留一个启用的 `super-admin` 用户。
2. 当前操作者不能移除自己的最后一个管理角色。
3. 系统角色 `super-admin` 不能删除。

### 8.3 API 测试用例

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/apis/:id/examples` | `api:read` | 示例列表 |
| POST | `/apis/:id/examples` | `api:example:write` | 保存调试结果 |
| GET | `/apis/:id/examples/:exampleId` | `api:read` | 示例详情 |
| PUT | `/apis/:id/examples/:exampleId` | `api:example:write` | 更新名称、请求和默认标记 |
| DELETE | `/apis/:id/examples/:exampleId` | `api:example:write` | 删除示例 |
| POST | `/apis/:id/examples/:exampleId/run` | `api:debug` | 按示例请求重新执行并更新响应快照 |

保存示例请求：

```json
{
  "name": "查询第一页用户",
  "isDefault": true,
  "request": {
    "query": { "__page": 1, "__size": 3 },
    "headers": { "x-api-key": "<YOUR_API_KEY>" },
    "body": null
  },
  "response": {
    "status": 200,
    "headers": { "content-type": "application/json; charset=utf-8" },
    "body": { "code": 0, "message": "success", "data": [] },
    "duration": 18,
    "traceId": "tr_xxx"
  }
}
```

### 8.4 日志

一期接口继续保留：

```text
GET  /logs
GET  /logs/stats
GET  /logs/:id
GET  /traces/:traceId
DELETE /logs
```

扩展过滤参数：

| 参数 | 说明 |
| --- | --- |
| `kind=script` | 查询脚本业务日志 |
| `source=script` | 按来源过滤 |
| `level=error` | 按日志级别过滤 |
| `apiId` | 按 API 过滤 |
| `entry=gateway` | 按入口过滤 |
| `q` | 在 message、path、toolName 中搜索 |

新增日志结构兼容性：

1. 原有字段不变。
2. 新字段只在新增记录中出现，旧记录读取时按空值处理。
3. 日志列表默认不返回大字段，详情接口返回完整脱敏内容。

## 9. 前端设计

### 9.1 导航

新增一级分组“权限管理”：

```text
权限管理
  用户管理
  角色权限
```

文档中心保持一级入口，但页面能力升级为：

```text
文档中心
  全部文档
  上传文档
  版本历史
  公开文档
```

API 管理新增详情入口：

```text
API 管理
  列表
  接口配置
  接口详情
  测试用例
```

### 9.2 文档中心页面

列表增加：

1. 格式筛选、状态筛选、关键词搜索。
2. 格式图标和 MIME、文件大小、当前版本号。
3. 操作：编辑、预览、下载、版本、上线/下线、删除。
4. 上传按钮仅对 `doc:write` 可见。

文档编辑器：

1. 文本格式使用 Monaco 或 Vditor。Markdown 继续使用 Vditor，代码类格式使用 Monaco。
2. 右侧版本抽屉显示版本号、操作类型、操作人、时间、大小、说明。
3. 版本操作：查看、下载、恢复、清除。
4. 复杂格式打开只读查看页，展示预览、版本抽屉和下载按钮。

不用卡片嵌套页面；列表、编辑器、版本抽屉都放在已有页面容器或面板中，保持一期信息密度。

### 9.3 API 详情页

页面结构：

```text
接口概览
  method + path + 地址 + 认证方式 + 状态
测试用例选择
请求示例
  请求头 / 请求体 / 查询参数
响应示例
  响应头 / 响应体 / 状态码 / 耗时
curl 命令
  复制按钮
调用日志
  当前 API 最近调用
```

curl 生成规则：

1. 使用当前测试用例的请求数据，不读取调试页的临时状态。
2. `GET/HEAD` 不输出 `--data`。
3. 请求体按 JSON 压缩后使用 shell-safe 单引号转义。
4. 敏感请求头展示占位符，不把真实 token 写入页面和示例。
5. 提供 Bash 和 PowerShell 两种格式切换。

### 9.4 权限管理页面

用户管理：

1. 表格显示姓名、用户名、手机号、角色、状态、最后登录。
2. 支持搜索和角色筛选。
3. 编辑抽屉支持修改状态和角色；手机号和用户名只读，展示“来自 OAuth userinfo”同步标识。
4. 无权限时隐藏写操作，不依赖前端隐藏作为安全边界。

角色权限：

1. 左侧角色列表，右侧权限树。
2. 权限树按资源分组。
3. 系统角色禁用删除；超管角色只读展示全部权限。

### 9.5 日志页面

新增筛选：

1. kind 增加“脚本日志”和“审计日志”。
2. 增加来源、级别、入口、API。
3. 脚本日志详情显示 message、结构化 data、traceId 和所属脚本。
4. 父日志详情继续展示链路时间线。

### 9.6 AI 生成页面

会话输入区增加“上下文”按钮：

1. 选择文档中心的文档，最多 3 篇。
2. 展示自动选中的运行时契约和场景样例数量。
3. 可查看本次实际加入了哪些上下文。
4. 不展示完整系统提示词，只展示来源列表和摘要。

生成结果增加：

1. 校验状态：语法、入口、禁止 API、dry-run。
2. 修复次数。
3. 使用的文档列表。
4. 错误时给出可定位的错误行或错误原因。

## 10. 统一日志详细设计

### 10.1 上下文对象

```js
{
  traceId,
  entry,
  startedAt,
  userId,
  subject,
  scriptLogs: [],
  request: {
    method,
    path,
    headers,
    query,
    body
  },
  response: null
}
```

### 10.2 请求捕获

请求头：

1. 捕获全部请求头。
2. 对 `authorization`、`cookie`、`set-cookie`、`x-api-key`、`token`、`secret`、`password`、`signature` 等键脱敏。
3. 每个字段值最大 2000 字符，头部总大小最大 16KB。

请求体：

1. JSON 对象按树脱敏。
2. 字符串超过 4000 字符截断。
3. 数组超过 20 项截断并标记剩余数量。
4. `multipart/form-data` 不写文件内容，只记录文件数字段和文件名摘要。

响应头：

1. `finish` 时读取 `res.getHeaders()`。
2. 永不保存 `set-cookie`。
3. 保留 `content-type`、`content-length`、`x-trace-id`、`x-mockbridge-api` 等业务头。

响应体：

1. 继续捕获 `res.json` 和 `res.send`。
2. 流式下载只记录状态、content-type、content-length，不读取整个文件。
3. 错误响应记录 message 和 code，不记录堆栈到响应体，可单独记录 stackSummary。

### 10.3 脚本日志 API

沙箱注入：

```js
log(...args)
log.info(...args)
log.warn(...args)
log.error(...args)
console.log(...args)
console.info(...args)
console.warn(...args)
console.error(...args)
```

兼容策略：

1. 保留一期可调用形式 `log('text')`。
2. 新增对象形式：

```js
log.info('调用上游', { url, method });
log.error('上游失败', { status, message });
```

日志事件：

```json
{
  "kind": "script",
  "level": "info",
  "source": "script",
  "traceId": "tr_xxx",
  "apiId": "api_xxx",
  "scriptId": "api_xxx",
  "message": "调用上游",
  "data": { "url": "https://example.com", "method": "GET" },
  "at": "2026-11-29T10:00:00.000Z"
}
```

### 10.4 日志保留

建议增加配置：

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| `logs.retention` | 1000 | 调用日志保留 |
| `logs.scriptRetention` | 2000 | 脚本业务日志保留 |
| `logs.auditRetention` | 10000 | 审计日志保留 |
| `logs.maxBodyBytes` | 65536 | 单条日志请求/响应体上限 |

## 11. AI 上下文与提示词详细设计

### 11.1 上下文装配

按优先级从高到低：

```text
L0 系统角色：你是平台脚本生成器
L1 运行契约：沙箱、ctx、返回值、超时、注入工具、禁止项
L2 资源契约：当前 API、认证、连接器、MCP 工具、字段 Schema
L3 文档上下文：用户选择或自动匹配的文档摘要
L4 场景样例：日志、HTTP、解析、认证、响应、异常
L5 输出约束：只输出合法脚本或指定工具调用
L6 用户任务
```

上下文预算默认 24000 字符：

| 内容 | 上限 |
| --- | --- |
| 运行时契约 | 3000 |
| 资源定义 | 5000 |
| 文档上下文 | 10000 |
| 场景样例 | 8000 |
| 其它 | 剩余 |

预算策略：

1. 超预算时先裁剪文档，再裁剪样例。
2. 保留安全约束和输出契约，不裁剪。
3. 文档只保留标题、摘要和命中段落；不整篇塞入超长文档。

### 11.2 运行时契约

脚本 API 必须包含：

```text
入口函数：async function handle(ctx)
ctx.request: method / path / requestPath / params / query / body / headers
ctx.config: 脚本配置
ctx.api: 当前 API
返回值：任意 JSON，或 { status, body, headers }
注入工具：http.request / utils / crypto / log / console
禁止：require / import / process / fs / child_process
超时：默认 8000ms，范围 500-30000ms
响应包裹：raw 或 standard
```

连接器必须包含：

```text
必需：buildRequest(ctx) => { url, method, headers, query, body, timeout }
可选：fetchToken(ctx) => { token, ttl }
可选：parseResponse(ctx, res) => any
res: { status, headers, data, text }
ctx.request / ctx.config / ctx.token
禁止硬编码密钥
```

认证插件必须包含：

```text
入口函数：async function authenticate(ctx)
通过：{ ok: true, identity: { subject, type, scopes? } }
拒绝：{ ok: false, status: 401|403, message }
ctx: headers / query / body / method / path / config / api|server
禁止记录完整密钥
```

### 11.3 场景样例库

首期内置以下样例：

| 场景 | 内容 |
| --- | --- |
| 日志打印 | `log('step', data)`、`log.error('failed', { message })` |
| 请求解析 | body 为字符串时 JSON.parse，非法时返回 400 |
| 入参校验 | 必填字段、类型、空值、字符长度 |
| HTTP 请求 | `http.request`，超时、状态码、响应解析 |
| 认证 | API Key、Bearer、JWT、签名 |
| 响应 | `{ status, body, headers }` 与直接返回 JSON |
| 错误处理 | try/catch，避免直接泄露内部堆栈 |
| 配置读取 | 从 `ctx.config` 读取并校验配置 |

用户提供的百炼调用样例拆解后纳入：

1. 请求体兼容字符串和对象。
2. 提取用户、消息、机器人信息。
3. 校验必填字段并返回 400。
4. 读取配置并校验 API Key。
5. 调用外部 HTTP 服务。
6. 检查 HTTP 状态。
7. 解析模型响应并校验空值。
8. 异常返回结构化错误。
9. 返回标准业务响应。

### 11.4 文档上下文选择

选择顺序：

1. 用户在生成会话中显式选择的文档。
2. 与技能标签匹配的已发布文档。
3. 与用户输入关键词匹配的文档标题、摘要和正文片段。
4. 平台内置脚本规范文档。

实现约束：

1. 默认只使用文本类文档。
2. 二进制文档只作为可引用资产，不把文件内容加入提示词。
3. 自动选择最多 3 篇，显式选择最多 5 篇。
4. 文档正文按关键词命中的段落截取，单篇最多 4000 字符。
5. 助手消息记录 `context.docs`，便于复盘。

### 11.5 生成后校验

校验阶段：

| 阶段 | 检查 |
| --- | --- |
| 语法 | `new vm.Script(code)` 能否编译 |
| 入口 | 是否存在 `handle`、`buildRequest` 或 `authenticate` |
| 禁止项 | 是否包含 `require`、`import`、`process`、`child_process`、`fs` |
| 契约 | 返回值结构是否符合资源类型 |
| dry-run | 使用样例 ctx 执行，HTTP 替换为 stub，超时 1 秒 |
| 安全 | 配置中不包含明文密钥；日志不打印完整 Authorization |

失败修复：

1. 将校验错误摘要回灌模型，要求只修复代码。
2. 最多自动修复 1 次。
3. 再次失败时不保存脚本，返回 `SCRIPT_VALIDATION_FAILED` 和错误列表。
4. 用户可手动继续编辑，不阻塞平台其他功能。

## 12. 权限矩阵

### 12.1 页面权限

| 页面 | 只读角色 | 开发角色 | 管理角色 |
| --- | --- | --- | --- |
| 概览 | 可见 | 可见 | 可见 |
| API 管理 | 可见 | 可写 | 可写 |
| API 详情 | 可见 | 可见并保存示例 | 可见并保存示例 |
| 连接器 | 可见 | 可写 | 可写 |
| 认证 SPI | 可见 | 可写 | 可写 |
| MCP Server | 可见 | 可写 | 可写 |
| 文档中心 | 可见 | 可写 | 可写 |
| 文档版本清理 | 不可见 | 默认不可见 | 可操作 |
| 日志 | 可见 | 可见 | 可清理 |
| 配置中心 | 不可见 | 只读或不可见 | 可写 |
| 用户管理 | 不可见 | 不可见 | 可写 |
| 角色权限 | 不可见 | 不可见 | 可写 |

### 12.2 接口权限

所有 `/platform/v1` 路由在注册时声明权限：

```js
r.get('/apis', requirePermission('api:read'), wrap(listApis));
r.post('/apis', requirePermission('api:write'), wrap(createApi));
```

不采用“按 URL 前缀自动放行”的方式，避免新增接口忘记声明权限。

## 13. 配置设计与空库初始化

### 13.1 schemaVersion 与初始化

`db.json` 增加：

```json
{
  "schemaVersion": 2
}
```

本项目无历史生产数据，不执行一期数据迁移。首次启动时按以下顺序初始化：

1. 创建 `users`、`roles`、`docVersions`、`apiExamples` 空集合。
2. 创建系统角色与权限目录。
3. 写入演示数据；演示 Markdown 文档在首次保存时生成 v1 版本。
4. 保留一期 `docs.content` 兼容读取，新逻辑以 `docVersions` 为准。
5. 写入初始化审计日志。

### 13.2 初始化失败保护

1. 文件版本先写临时目录，成功后再原子重命名。
2. 数据库初始化失败时保留已生成的 `db.json` 便于排查。
3. 文档文件目录创建失败时阻止上传能力，但服务仍可启动。

### 13.3 二期环境变量设计

所有二期配置项必须同时补充到 `.env.example`，并按环境写入 `.env.development`、`.env.production`、`.env.test`。涉及手机号、生产目录等环境相关值时，真实值放在 `.env.<mode>.local` 或部署平台环境变量中。

| 变量 | 必填 | 默认值 | 格式 | 详细说明 |
| --- | --- | --- | --- | --- |
| `MOCKBRIDGE_SUPER_ADMIN_PHONE` | 首次部署建议必填 | 空 | 单个手机号或英文逗号分隔多个手机号 | 超级管理员引导手机号。OAuth userinfo `phone` 标准化后精确匹配，匹配用户登录时自动获得 `super-admin`。建议存放在 `.env.production.local` 或部署平台环境变量中 |
| `MOCKBRIDGE_DEFAULT_USER_ROLE` | 否 | `viewer` | 角色 key | 新用户首次登录且未被超级管理员手机号匹配时使用的默认角色。角色必须存在且启用 |
| `MOCKBRIDGE_DOC_FILES_DIR` | 否 | `${MOCKBRIDGE_DATA_DIR}/files/docs` | 绝对路径或相对项目根目录路径 | 文档二进制和文本版本文件存储目录。生产环境建议使用独立持久化磁盘 |
| `MOCKBRIDGE_DOC_MAX_FILE_MB` | 否 | `50` | 整数，1-500 | 单个上传文件最大值。超过后返回 413 `FILE_TOO_LARGE` |
| `MOCKBRIDGE_DOC_MAX_VERSIONS` | 否 | `100` | 整数，1-1000 | 单个文档最大保留版本数。达到上限后阻止新版本并提示清理历史版本 |
| `MOCKBRIDGE_DOC_ALLOW_PUBLIC_PREVIEW` | 否 | `0` | `0` 或 `1` | 是否默认允许已发布二进制文档公开预览。`0` 表示只允许管理端预览 |
| `MOCKBRIDGE_PPTX_PREVIEW_MODE` | 否 | `client` | `client` 或 `hybrid` | `client` 使用浏览器端 PPTX 渲染；`hybrid` 表示客户端渲染失败时可调用部署侧转换器生成 PDF 预览 |
| `MOCKBRIDGE_LOG_MAX_BODY_BYTES` | 否 | `65536` | 整数，1024-1048576 | 单条日志请求体/响应体最大捕获字节数，超出后截断并标记 `_truncated` |
| `MOCKBRIDGE_LOG_SCRIPT_RETENTION` | 否 | `2000` | 整数，100-50000 | 脚本业务日志独立保留条数 |
| `MOCKBRIDGE_LOG_AUDIT_RETENTION` | 否 | `10000` | 整数，1000-100000 | 权限、角色、文档版本清理等审计日志保留条数 |
| `MOCKBRIDGE_API_EXAMPLE_MAX_PER_API` | 否 | `20` | 整数，1-100 | 每个 API 最多保存的测试用例数量 |
| `MOCKBRIDGE_AI_CONTEXT_MAX_CHARS` | 否 | `24000` | 整数，4000-100000 | AI 生成时运行时契约、资源、文档和场景样例的总上下文字符预算 |
| `MOCKBRIDGE_AI_VALIDATE_TIMEOUT_MS` | 否 | `1500` | 整数，500-10000 | AI 脚本 dry-run 校验超时时间 |

`.env.example` 建议内容：

```dotenv
# ===== 二期权限管理 =====
# 超级管理员手机号。OAuth userinfo.phone 标准化后与此值精确匹配。
# 支持多个手机号，使用英文逗号分隔，例如：13800000000,13900000000。
# 生产环境建议放入 .env.production.local 或部署平台环境变量，不写入仓库。
MOCKBRIDGE_SUPER_ADMIN_PHONE=

# 新用户默认角色 key。未被超级管理员手机号匹配时使用。
# 必须对应已存在且启用的角色，一期默认内置 viewer。
MOCKBRIDGE_DEFAULT_USER_ROLE=viewer

# ===== 二期文档中心 =====
# 文档版本文件目录。留空时默认为 ${MOCKBRIDGE_DATA_DIR}/files/docs。
# 生产环境必须挂载持久化磁盘，并与 db.json 一起备份。
MOCKBRIDGE_DOC_FILES_DIR=

# 单个上传文件最大 MB。超过限制返回 FILE_TOO_LARGE。
MOCKBRIDGE_DOC_MAX_FILE_MB=50

# 单个文档最大版本数。达到上限后需要先清理历史版本。
MOCKBRIDGE_DOC_MAX_VERSIONS=100

# 是否允许已发布二进制文档公开预览。0=仅管理端，1=允许公开预览。
MOCKBRIDGE_DOC_ALLOW_PUBLIC_PREVIEW=0

# PPTX 预览模式。client=纯浏览器渲染；hybrid=浏览器失败时使用部署侧转换器。
# 旧格式 .doc/.ppt 不在二期范围，不提供转换承诺。
MOCKBRIDGE_PPTX_PREVIEW_MODE=client

# ===== 二期统一日志 =====
# 单条日志请求体/响应体最大捕获字节数。
MOCKBRIDGE_LOG_MAX_BODY_BYTES=65536

# 脚本 log()/console.*() 业务日志独立保留条数。
MOCKBRIDGE_LOG_SCRIPT_RETENTION=2000

# 用户、角色、文档版本清理等审计日志保留条数。
MOCKBRIDGE_LOG_AUDIT_RETENTION=10000

# ===== 二期 API 测试用例 =====
# 每个 API 最多保存的测试用例数量。
MOCKBRIDGE_API_EXAMPLE_MAX_PER_API=20

# ===== 二期 AI 生成 =====
# AI 上下文总字符预算，超出后优先裁剪文档和场景样例。
MOCKBRIDGE_AI_CONTEXT_MAX_CHARS=24000

# AI 生成脚本 dry-run 校验超时，单位毫秒。
MOCKBRIDGE_AI_VALIDATE_TIMEOUT_MS=1500
```

配置校验规则：

1. 数值型变量启动时解析，非法值回退默认并写启动告警。
2. `MOCKBRIDGE_SUPER_ADMIN_PHONE` 支持逗号分隔，统一去空格和连字符后对比。
3. `MOCKBRIDGE_DEFAULT_USER_ROLE` 不存在时回退 `viewer`，并写告警日志。
4. `MOCKBRIDGE_DOC_FILES_DIR` 启动时创建目录并检查可写，不可写时阻止上传能力但允许服务启动。
5. `MOCKBRIDGE_PPTX_PREVIEW_MODE=hybrid` 但转换器不可用时，仅影响 PPTX 预览，不影响上传和下载。
6. 所有新增变量必须在 `.env.example` 中写明用途、默认值、取值范围和示例。

## 14. 安全设计

### 14.1 上传安全

1. 扩展名白名单和 MIME 白名单双重校验。
2. 读取文件头 magic bytes 与扩展名比对。
3. 原始文件名只用于展示，实际文件名由平台生成。
4. 禁止路径分隔符、空字节和控制字符。
5. 默认单文件 50MB，超限返回 413。
6. 压缩包、可执行文件、脚本文件不在此次文档上传白名单内。

### 14.2 预览安全

1. Markdown 渲染继续禁止危险 HTML 或进行净化。
2. PDF.js 禁用外部脚本执行。
3. docx/pptx 预览容器不授予同源脚本权限时使用 sandbox iframe 或受控渲染器。
4. 预览失败不返回原始二进制错误内容。

### 14.3 权限安全

1. 默认拒绝，白名单授权。
2. 系统角色不可删除。
3. 超级管理员只按可信 OAuth userinfo 的手机号匹配，不按用户名、显示名或前端参数匹配。
4. `MOCKBRIDGE_SUPER_ADMIN_PHONE` 为空且用户库为空时，启动日志必须告警。
5. 权限变更写审计日志。
6. 用户状态停用后，现有会话在下次请求时拒绝。
7. 角色修改后权限即时生效，不需要重新登录。

### 14.4 日志安全

1. 请求和响应头按敏感键脱敏。
2. Cookie、Set-Cookie 永不记录。
3. 脚本日志不得记录完整 token、密钥、手机号中间位以外内容。
4. 日志详情页面只对 `log:read` 用户可见。

### 14.5 curl 安全

1. 保存测试用例时敏感头替换为占位符。
2. curl 命令默认使用占位符，不自动嵌入真实密钥。
3. 复制前由前端提示“请替换占位符后再执行”。

## 15. 兼容性与性能

### 15.1 兼容策略

1. `GET /docs` 返回旧字段 `content`，但摘要类字段改为从当前版本读取。
2. `PUT /docs/:id` 继续接受 `content`，内部转换为版本写入。
3. `GET /docs/:id` 继续返回 `content`，值为当前文本版本内容；二进制文档返回 `null`。
4. 旧公开页 `/p/:slug` 继续工作，Markdown 文档不受影响。
5. 旧测试用例不存在时，API 详情页展示空状态，不阻塞调试和保存。
6. 旧日志字段保持可读，新增字段可选。

### 15.2 性能策略

1. 文档列表只返回元数据和摘要，不加载完整内容。
2. 版本列表分页，默认 20 条。
3. 文件内容使用流式读取和下载，避免一次性读入内存。
4. 文件上传先落临时文件，计算 checksum 时流式计算。
5. 日志详情按需返回大字段，列表不返回完整 request/response。
6. 脚本业务日志按 trace 缓冲批量写入，避免每次 `log()` 都同步写 db。

## 16. 错误处理

| 场景 | 行为 |
| --- | --- |
| 无权限 | 403 `FORBIDDEN`，前端展示权限不足 |
| 未登录 | 401 `UNAUTHENTICATED`，跳转登录 |
| 用户被停用 | 403 `USER_DISABLED` |
| 文件格式不支持 | 415 `UNSUPPORTED_DOC_FORMAT` |
| 文件损坏 | 409 `DOC_CHECKSUM_MISMATCH` |
| 删除当前版本 | 409 `CURRENT_VERSION_DELETE_FORBIDDEN` |
| 文档不存在或已删除 | 404 `DOC_NOT_FOUND` |
| 测试用例不存在 | 404 `API_EXAMPLE_NOT_FOUND` |
| AI 脚本校验失败 | 422 `SCRIPT_VALIDATION_FAILED` |
| 预览引擎不可用 | 422 `PREVIEW_UNAVAILABLE` |
| 日志写入失败 | 不影响主请求；记录 console 告警，响应仍正常 |

## 17. 测试设计

### 17.1 单元测试

| 模块 | 测试点 |
| --- | --- |
| DocumentService | 格式识别、checksum、版本递增、相同内容去重、恢复版本 |
| FileStore | 路径安全、原子写入、删除、下载 MIME |
| RbacService | 权限合并、默认拒绝、超管全权、防锁死 |
| UserProvision | 首次创建、重复登录更新、userinfo 字段映射、空值不覆盖、超级管理员手机号匹配 |
| LogContext | 请求/响应脱敏、脚本日志缓冲、截断 |
| ApiExampleService | 保存示例、默认示例切换、敏感头占位 |
| CurlBuilder | GET/POST、JSON body、Shell/PowerShell 引号、敏感值 |
| AiContext | 预算裁剪、文档选择、运行时契约包含 |
| ScriptValidator | 语法、入口、禁止 API、dry-run |

### 17.2 API 集成测试

1. 创建文本、上传 PDF、替换 DOCX、恢复版本、清理历史。
2. 用户首次登录自动创建，`sub/phone/username/display_name` 正确写入，二次登录不重复；匹配环境变量手机号的用户获得 `super-admin`。
3. 角色权限变更后接口访问立即变化。
4. 脚本日志在 `/logs?kind=script` 中可查。
5. API 调试保存示例后详情返回同一响应快照。
6. AI 生成非法脚本时返回校验失败并可修复。
7. 旧一期文档和 API 读取不受影响。

### 17.3 UI 验收

1. 文档中心在 1440px 和移动宽度下无文本遮挡。
2. 文件上传、版本抽屉、恢复和清理流程可完成。
3. 用户和角色页面在无权限时隐藏写操作。
4. API 详情页切换示例时 curl 同步更新。
5. 日志详情可展开脚本业务日志。
6. Studio 上下文选择器显示实际使用的文档。

### 17.4 安全测试

1. 伪造 MIME 的 `.exe` 不能上传。
2. `../` 文件名不能穿越目录。
3. 普通用户不能访问用户管理写接口。
4. 用户不能删除自己最后一个管理角色。
5. 日志不出现 cookie、bearer token 和完整 API Key。
6. curl 不包含真实 secret。

## 18. 实施拆分建议

建议按依赖顺序实施，避免一次性改动过大。

### 阶段 A：基础数据与初始化

1. 增加 `schemaVersion`、新集合和空库初始化。
2. 建立文件存储抽象。
3. 保持一期 API 兼容。

### 阶段 B：RBAC 与用户

1. 权限目录、默认角色、用户落库。
2. OAuth 登录接入 userinfo 字段同步，包含 `sub`、`phone`、`username`、`display_name`。
3. 按 `MOCKBRIDGE_SUPER_ADMIN_PHONE` 分配超级管理员。
4. `/platform/v1` 路由接入权限中间件。
5. 用户管理、角色权限页面。

### 阶段 C：文档中心

1. 文本文档版本化。
2. PDF、DOCX、PPTX 上传与预览适配。
3. 版本列表、恢复、下载、清理。
4. 公开文档兼容。

### 阶段 D：统一日志

1. `AsyncLocalStorage` trace 上下文。
2. 请求头、响应头、脚本日志结构化。
3. 日志查询和详情页面升级。
4. 审计日志接入用户、角色、文档版本清理。

### 阶段 E：API 测试用例与详情

1. `apiExamples` 数据模型与接口。
2. 调试结果保存为示例。
3. API 详情页和 curl 生成。
4. 示例重新执行与默认示例。

### 阶段 F：AI 生成增强

1. 运行时契约和场景样例库。
2. 文档上下文选择与预算。
3. 脚本校验和自动修复。
4. Studio 上下文展示和生成质量验收。

## 19. 验收标准

二期整体完成需要同时满足：

1. 现有 Markdown 文档继续可编辑、发布和公开访问；首次保存后生成 v1 版本。
2. PDF、DOCX、PPTX 至少可完成上传、下载、删除和版本记录；支持的格式可预览；旧格式 `.doc`、`.ppt` 不纳入验收。
3. 历史版本可查看、恢复和清理；当前版本不可清理。
4. OAuth 首次登录自动创建用户，并同步 userinfo 的 `phone`、`username`、`display_name`。
5. 管理员可维护角色、权限和用户角色；无权限请求返回 403。
6. 网关、平台 API、MCP、脚本执行都能用同一 traceId 查询。
7. 脚本 `log()` 输出能在日志页面按 traceId 和 API 查询。
8. API 详情页的响应示例来自已保存测试用例，curl 随请求参数即时生成。
9. AI 生成脚本提示词包含真实运行契约、场景样例和可选文档上下文。
10. AI 生成脚本经过语法、入口、禁止项和 dry-run 校验；失败可自动修复一次。
11. 环境变量配置文件包含二期配置项的用途、默认值、取值范围和示例说明。
12. 一期现有脚本检查、MCP 检查、OAuth 检查和页面核心流程不回归。

## 20. 已确认决策、风险与待确认事项

已确认决策：

1. 旧二进制格式 `.doc`、`.ppt` 非必须，不纳入二期预览和验收。
2. 超级管理员在环境变量配置文件中配置手机号，登录时按 OAuth userinfo `phone` 精确匹配。
3. OAuth userinfo 返回并同步 `phone`、`username`、`display_name`，后端以 userinfo 为资料权威来源。
4. 环境变量配置项需要在配置文件中写明详细说明。

| 事项 | 默认建议 | 影响 |
| --- | --- | --- |
| 二进制文档是否需要公开访问 | 默认仅管理端预览，公开访问按需开启 | 影响安全边界和公开页设计 |
| 文件容量上限 | 默认 50MB，可配置 | 超出后需要对象存储或独立文件服务 |
| PPTX 渲染器选择 | 先接轻量渲染器，无法覆盖时转 PDF | 影响前端依赖和部署要求 |
| 脚本日志保留时长 | 默认 2000 条独立保留 | 影响排错能力和数据量 |
| 是否把用户角色写操作暴露给 MCP | 默认不暴露 | 防止 AI 权限提升 |

## 21. 评审结论建议

建议按本文方案进入实施计划拆分。优先级顺序为：

```text
空库初始化与 RBAC 基础
  -> 文档版本与文件存储
  -> 统一日志
  -> API 测试用例与详情
  -> AI 上下文与校验
```

文档版本和权限是后续能力的基础；统一日志必须在 API 测试用例和 AI 校验前完成，否则调试信息仍会分散；AI 上下文增强依赖文档中心可检索、日志可回放和 API 契约稳定，因此放在最后收口。
