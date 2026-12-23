# MockBridge 模块化分层与 SQLite 规范

## 1. 目标

本次重构解决三个问题：

1. `server/routes.js`、`server/store.js` 过大，接口、业务、持久化混在一起。
2. 平台能力、权限、用户、角色、日志和业务模块缺少稳定边界。
3. 运行时数据使用 `db.json`，不适合并发、查询、审计和后续维护。

重构后，所有新增代码必须按本文目录和依赖方向放置。

## 2. 分层目录

```text
server/
  base/                       # 0 基础层：环境、错误、ID、时间、SQLite 连接
  common/                     # 1 通用层：HTTP、校验、序列化、脱敏、流式文件
  platform/
    auth/                     # 2 平台层：OAuth、会话、CSRF
    security/                 #    权限目录和 RBAC 校验
    user/                     #    用户同步与用户服务
    role/                     #    角色服务
    logging/                  #    trace、请求日志、业务日志
  modules/                    # 3 业务层
    api/
    connector/
    auth-plugin/
    mcp-server/
    document/
    ai/
    studio/
    skill/
  http/
    routes/                   # 4 接口层：只做参数绑定和响应
    middleware/
  schema/                     # SQLite 表结构和初始化
  seed/                       # 演示数据
  app.js                      # Express 组装
  index.js                    # 启动入口
```

前端同样遵循模块边界：

```text
src/
  base/                       # 请求、路由、主题等基础能力
  common/                     # 通用组件与工具
  platform/
    auth/
    access/
    logs/
  modules/
    api/
    connector/
    mcp/
    document/
    ai/
  app/                        # 页面组装和导航
```

## 3. 依赖方向

只允许单向依赖：

```text
http -> platform/modules -> common -> base
```

禁止：

1. `base` 依赖 `platform`、`modules` 或 `http`。
2. `common` 依赖业务模块。
3. 业务模块直接读写 SQLite 连接或拼接表名。
4. 路由层写业务规则或直接访问数据库。
5. 前端页面直接拼接平台接口路径，统一使用模块 API 文件。
6. 跨模块直接 import 对方内部实现；通过模块 `index.js` 暴露的公开接口访问。

## 4. 模块内部结构

后端业务模块统一为：

```text
modules/<name>/
  index.js                    # 模块公开入口
  <name>.service.js           # 业务规则
  <name>.repository.js        # SQLite 数据访问
  <name>.mapper.js            # 数据转换，可选
  <name>.schema.js            # 校验规则，可选
```

平台模块统一为：

```text
platform/<name>/
  index.js
  <name>.service.js
  <name>.repository.js
  <name>.middleware.js
```

HTTP 路由按资源拆分：

```text
http/routes/
  index.js
  identity.routes.js
  api.routes.js
  document.routes.js
  log.routes.js
  access.routes.js
  connector.routes.js
  mcp.routes.js
  ai.routes.js
```

一个路由文件原则上不超过 300 行。

## 5. 命名规范

| 类型 | 规范 | 示例 |
| --- | --- | --- |
| 目录 | kebab-case | `auth-plugin/` |
| JS 文件 | kebab-case + 后缀 | `document.service.js` |
| 导出函数 | camelCase，动词开头 | `createDocument` |
| 类 | PascalCase | `DocumentRepository` |
| SQLite 表 | snake_case 复数 | `doc_versions` |
| SQLite 字段 | snake_case | `created_at` |
| API 字段 | camelCase | `createdAt` |
| 权限码 | `resource:action` | `doc:write` |
| 日志 kind | 小写单词 | `api`、`script`、`audit` |

## 6. SQLite 规范

数据库文件默认：

```text
${MOCKBRIDGE_DATA_DIR}/mockbridge.db
```

连接：

1. 全局只创建一个 `better-sqlite3` 连接。
2. 启动时执行 `PRAGMA journal_mode = WAL`。
3. 执行 `PRAGMA foreign_keys = ON`。
4. 所有写操作使用事务。
5. 不在业务模块中直接 import `better-sqlite3`。

表结构采用“稳定列 + payload JSON”模式：

```sql
CREATE TABLE apis (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

原因：

1. 现有接口字段演化快，payload 可避免每次新增字段都改表。
2. SQLite 仍然负责事务、并发、备份和查询。
3. 后续高频查询字段可增加独立列和索引，不破坏仓储接口。

表清单：

```text
apis
connectors
auth_plugins
mcp_servers
docs
doc_versions
users
roles
skills
sessions
api_examples
logs
settings
```

`settings` 使用 `key/value` 表，重要配置按键保存。

## 7. 仓储契约

底层仓储统一暴露：

```js
all(collection)
find(collection, id)
insert(collection, doc)
update(collection, id, patch)
remove(collection, id)
transaction(fn)
getSetting(key)
setSetting(key, value)
```

业务模块不得拼接 SQL。需要特殊查询时，在对应模块 repository 中增加语义化方法，例如：

```js
listVersionsByDocument(docId)
findUserBySubject(provider, subject)
listLogs(filters)
```

## 8. 迁移策略

当前项目没有历史生产数据，不导入旧 `db.json`。

首次启动：

1. 创建 `mockbridge.db`。
2. 初始化全部表。
3. 写入默认角色、技能和演示数据。
4. 文档文件仍保存在 `files/docs`。

开发环境允许删除 `mockbridge.db` 重建，但生产环境必须先备份数据库和文档目录。

## 9. 测试规范

每个模块至少覆盖：

1. 正常路径。
2. 无权限或非法输入。
3. 幂等或重复请求。
4. 数据库写入和读取一致性。

集成检查继续保留：

```powershell
npm run env:check
npm run rbac:check
npm run phase2:check
npm run build
```

## 10. 渐进式重构顺序

1. 引入 SQLite 基础连接和兼容仓储。
2. 将 `store.js` 改为 SQLite 兼容门面。
3. 将权限、用户、角色、日志迁入 `platform/`。
4. 将文档、API 示例、AI 上下文迁入 `modules/`。
5. 将 `routes.js` 拆分为 `http/routes/*`。
6. 删除旧 JSON 路径和重复兼容代码。

重构期间保持 `/platform/v1` 契约不变。
