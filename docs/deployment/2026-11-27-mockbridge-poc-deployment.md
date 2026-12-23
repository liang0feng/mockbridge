# MockBridge POC 部署迭代说明

## 1. 文档信息

| 项目 | 内容 |
| --- | --- |
| 应用 | MockBridge · 集成 Mock 工具平台 |
| 部署环境 | POC |
| 迭代日期 | 2026-12-01 |
| 发布版本 | `20261201-2` |
| 对外域名 | `pocshow.kingdee.com` |
| 应用根路径 | `/mockbridge/` |
| 对外访问地址 | https://pocshow.kingdee.com/mockbridge/ |
| Nginx 主机内网 IP | `172.18.98.15` |
| 应用端口 | `28790`，位于约定的 `20000-30000` 范围 |
| 安装根目录 | `/var/mockbridge` |
| systemd 服务名 | `mockbridge.service` |
| Nginx 独立配置文件 | `/usr/local/nginx/conf/conf.d/httplocations/mockbridge.conf` |

所有对外 URL 必须携带应用根路径 `/mockbridge/`。此路径仅用于当前 MockBridge 服务隔离，不含环境示例命名；同域其它服务不得与 MockBridge 的接口路径发生根路径冲突。

## 2. 部署目标与边界

本次迭代目标：

1. 通过统一域名 `pocshow.kingdee.com` 访问 MockBridge 管理台、HTTP API、MCP 与公开文档。
2. 应用以独立根路径 `/mockbridge/` 对外提供，Nginx 通过独立 location 反向代理到本机 `127.0.0.1:28790`。
3. 安装在 `/var` 下新建目录，不覆盖已有服务。
4. 使用 systemd 注册服务，提供启动、停止、重启、状态、日志和开机自启命令。
5. 保持 OAuth 回调、Cookie、静态资源、前端路由、API 请求与 MCP 地址均位于 `/mockbridge/` 下。
6. 所有界面与 OAuth Cookie 使用 `/mockbridge/` 路径隔离，禁止使用根路径 `/`。

### 2.1 本次功能迭代

本次发布包为 `20261201-2`，相对上一版 `20261201-1` 增加：

1. API 统一为三类：`mock`、`script`、`connector`，在同一个 API 菜单中管理并三选一切换类型。
2. 脚本 API 使用 `handle(ctx)` 在线编辑、调试和查看 `log()`，支持通过 `http.request` 使用绝对 URL 同步调用外部 HTTP API。
3. 脚本 API 支持返回 `{ status, body, headers }`，网关会透传自定义响应头；字符串响应可按原始文本返回。
4. SSE 流式转发本期不实现。当前脚本调用外部 SSE 接口时会等待完整响应，后续版本再改造执行器、网关和客户端链路。
5. 顶部工作区页签支持同时打开多个页面、切换和关闭，页签保存在当前浏览器会话中。
6. 配置中心放宽上限：最大步骤 100、单步工具调用 50、历史消息 100、模型调用超时 30 分钟、最大输出 Token 1,000,000。
7. 平台能力 MCP 新增并完善 API 脚本内容、连接器和认证 SPI 的查询、修改、删除能力。
8. 内置技能新增「脚本 API 生成」；Mock、连接器、认证 SPI、技能生成器提示词同步当前对象能力。
9. 内置文档新增「脚本 API 开发指南」，预置脚本 API 示例路径为 `/gw/device-health`（仅全新数据初始化时出现）。
10. 修复灵基 WebView 首次打开停留在登录页的问题：根路径回跳改为使用独立的 `LINGEE_WEBVIEW_CLIENT_ID` / `LINGEE_WEBVIEW_CLIENT_SECRET` 兑换授权码。
11. 增加 OAuth 生效配置检查命令与启动日志，避免出现“修改了 `.env.production`，但 systemd 仍加载旧 `.env.production.local`”的情况。
12. 增加 Cookie 受限时的会话回退：OAuth 成功后通过 URL fragment 传递一次性会话令牌，前端改用 `x-mockbridge-session` 请求头访问管理 API，不依赖第三方 Cookie 是否可写。
13. 新增《灵基 OAuth 双场景接入标准》，可直接复用于其它浏览器直登 + 宿主内嵌项目。
14. 运行数据切换为单机 SQLite，新增模块化分层目录与数据迁移、备份约束。
15. 新增二期文档中心：PDF、DOCX、PPTX 上传与预览，文档分类、版本历史和访问权限。
16. 新增 OAuth 用户同步、角色权限、用户角色分配与接口级 RBAC。
17. 新增 API 调试用例、脚本执行日志、AI 上下文文档与前后端模块化路由。
18. 文档中心新增 HTML 文档 `preview-only` 预览、ZIP 批量导入和批量删除。
19. 完善文档预览、文档权限弹窗、工作区页面与主题样式交互。

### 2.2 最大输出 Token 配置说明

配置中心「AI 大模型」中的「最大输出 Token 数」单位是 **tokens**，不是字符数。

| 项目 | 说明 |
| --- | --- |
| 字段含义 | 单次模型请求允许生成的最大响应输出长度 |
| 默认值 | `2048` tokens |
| 可配置范围 | `64-1000000` tokens |
| 协议映射 | OpenAI 兼容接口映射为 `max_tokens`；Anthropic Messages 映射为 `max_tokens` |
| 生效时间 | 保存后对下一次模型请求生效 |
| 实际上限 | 仍受所选模型、供应商和账号配额限制，平台无法替供应商放宽 |
| 不是上下文窗口 | 输入历史、工具返回和输出内容合计仍必须落在模型上下文上限内 |

设置过小可能截断生成内容、JSON 动作或长文档；设置过大可能被模型供应商拒绝。遇到供应商报错时，应先把该值调整到模型文档允许的最大输出值。连接测试固定使用较小的测试输出，不用于验证此字段的最大值。

本次迭代不包含：

- 独立数据库集群。应用使用单机 SQLite，适合当前 POC；多实例部署需另拆分数据库。
- 多实例、多活或负载均衡。
- 公网匿名开放管理台。管理台与 `/platform/v1` 继续要求灵基 OAuth 登录。
- 脚本沙箱安全加固。当前 Node `vm` 沙箱不是安全边界，只适合内部 POC。

## 3. 部署拓扑

```text
浏览器 / MCP 客户端
        |
        | HTTPS
        v
https://pocshow.kingdee.com/mockbridge/
        |
        | Nginx: 172.18.98.15
        | location ^~ /mockbridge/
        v
127.0.0.1:28790  MockBridge
        |
        +-- web-dist/                 前端静态资源
        +-- /platform/v1              管理台 API
        +-- /gw                       Mock / 脚本 / 连接器网关
        +-- /mcp/<slug>               MCP 服务
        +-- /oauth/*                  灵基 OAuth 登录
        +-- /public/*                 公开文档 API
        +-- /health                   健康检查
        +-- /var/mockbridge/data/mockbridge.db
```

## 4. 对外 URL 清单

以下地址为 POC 环境唯一对外入口。文档、前端页面、接口示例和 MCP 配置均使用该组地址。

| 能力 | URL |
| --- | --- |
| 管理台 / 概览 | https://pocshow.kingdee.com/mockbridge/ |
| 浏览器登录页 | https://pocshow.kingdee.com/mockbridge/login.html |
| 健康检查 | https://pocshow.kingdee.com/mockbridge/health |
| OAuth 登录 | https://pocshow.kingdee.com/mockbridge/oauth/login |
| OAuth 回调 | https://pocshow.kingdee.com/mockbridge/oauth/callback |
| WebView 授权回跳 | https://pocshow.kingdee.com/mockbridge/ |
| 会话状态 | https://pocshow.kingdee.com/mockbridge/oauth/session |
| 平台 API | https://pocshow.kingdee.com/mockbridge/platform/v1 |
| 平台规范 | https://pocshow.kingdee.com/mockbridge/platform/v1/spec |
| API 网关 | https://pocshow.kingdee.com/mockbridge/gw |
| MCP 端点模板 | https://pocshow.kingdee.com/mockbridge/mcp/&lt;slug&gt; |
| 平台能力 MCP | https://pocshow.kingdee.com/mockbridge/mcp/platform |
| 公开文档 | https://pocshow.kingdee.com/mockbridge/p/&lt;slug&gt; |
| 公开文档示例 | https://pocshow.kingdee.com/mockbridge/p/quick-start |
| 脚本 API 开发指南 | https://pocshow.kingdee.com/mockbridge/p/script-api-guide |

禁止对外提供域名根下的裸接口路径，例如 `/platform/v1`、`/gw`、`/mcp/platform`、`/oauth/callback`、`/p/quick-start`。这些路径只能挂在 `/mockbridge/` 之后提供。

## 5. 上线前必须确认的根路径改造

当前源码按“站点根路径 `/`”设计。若直接把当前构建产物挂到 `/mockbridge/`，会出现静态资源 404、前端请求打到域名根、OAuth 回调和 Cookie 路径不匹配等问题。发布包必须具备以下改造，验收通过后再部署。

### 5.1 构建与前端路由

- Vite 构建基准路径必须为 `/mockbridge/`。
- 前端 `BrowserRouter` 必须使用 `/mockbridge` 作为 `basename`。
- 前端所有 `/platform/v1`、`/oauth/*`、`/public/*`、`/p/*` 请求和链接必须自动拼接根路径。

建议统一使用以下运行参数：

```dotenv
MOCKBRIDGE_BASE_PATH=/mockbridge
MOCKBRIDGE_PUBLIC_BASE_URL=https://pocshow.kingdee.com/mockbridge
```

### 5.2 服务端跳转与 Cookie

OAuth 相关处理必须按根路径调整：

- 登录成功后跳转到 `/mockbridge/<原 returnTo>`。
- 登录失败跳转到 `/mockbridge/login.html?...`。
- 会话 Cookie 的 `Path` 必须为 `/mockbridge/`，不得使用 `/`。
- OAuth `state` Cookie 的 `Path` 必须为 `/mockbridge/`，或更窄但仍在 `/mockbridge/` 下的路径。
- 清除 Cookie 时使用相同 `Path`。
- 不设置 `Domain` 属性，保持 Host-only Cookie；同域其它服务不得读取当前服务界面 Cookie。

#### Cookie SameSite 注意事项

MockBridge 可能以两种方式打开：

- 浏览器直接访问：属于顶级页面导航。
- 灵基原生 WebView / iframe 嵌入：通常属于跨站 iframe 场景。

`SameSite` 不能统一使用默认值，必须按运行方式确认：

| 场景 | 推荐配置 | 行为 |
| --- | --- | --- |
| 普通浏览器顶级页面 | `SameSite=Lax` 可以工作 | Cookie 在本站导航中携带 |
| 灵基 WebView / 跨站 iframe | 必须使用 `SameSite=None`，且添加 `Secure` | 跨站 iframe 请求才可能携带会话 Cookie |

生产环境配置：

```dotenv
MOCKBRIDGE_COOKIE_SECURE=1
MOCKBRIDGE_COOKIE_SAMESITE=none
```

注意事项：

1. 跨站 iframe 场景若使用 `SameSite=Lax`，登录回调即使成功设置 `mockbridge_session`，后续 iframe 请求也不会携带该 Cookie，页面仍会回到登录页。
2. `SameSite=None` 在浏览器规则中必须配合 `Secure`。访问地址必须是 HTTPS。
3. 原生 WebView 或 iframe 容器还必须允许第三方 Cookie，或已授予 Storage Access；否则即使 Cookie 标记为 `SameSite=None; Secure` 仍可能被拦截。
4. `mockbridge_session` 与 `mockbridge_oauth_state` 使用同一套 SameSite 策略；否则普通浏览器 OAuth 可能在校验 `state` 时失败。
5. Cookie 仍必须保持 Host-only，`Path` 分别为 `/mockbridge/` 与 `/mockbridge/oauth/callback`，不要通过放宽到 `Path=/` 来解决 iframe 问题。
6. 修改 Cookie 策略后应清理旧 Cookie 并重新登录，避免浏览器继续沿用旧的 `SameSite=Lax` 会话。
7. 即使第三方 Cookie 被拦截，OAuth 成功后的 URL 会带 `#bridge_session=...`，前端随后使用 `x-mockbridge-session` 请求头维持会话；网络面板中 `/oauth/session` 应能看到该请求头。

### 5.3 页面展示与接口示例

应用 `meta`、平台规范、网关地址、MCP 地址和文档复制按钮必须优先使用：

```text
MOCKBRIDGE_PUBLIC_BASE_URL
```

不得在部署后继续向用户展示 `http://localhost:28790` 或域名根下的接口地址。

### 5.4 验收条件

以下条件全部满足才可进入生产代理配置：

1. 打开 https://pocshow.kingdee.com/mockbridge/ 后，浏览器 Network 中静态资源均以 `/mockbridge/` 开头。
2. 登录跳转经过 `/mockbridge/oauth/login`，回调为 `/mockbridge/oauth/callback`。
3. 登录后 `/platform/v1/meta` 请求地址为 `/mockbridge/platform/v1/meta`。
4. 页面中复制的 API、MCP、公开文档地址均以 `https://pocshow.kingdee.com/mockbridge/` 开头。
5. 刷新任意前端路由，例如 https://pocshow.kingdee.com/mockbridge/apis ，不应返回 404。
6. 浏览器 Application → Cookies 中，当前服务的 Cookie `Path` 均为 `/mockbridge/`，不存在 Path 为 `/` 的界面 Cookie。
7. WebView/iframe 场景下，`mockbridge_session` 与 `mockbridge_oauth_state` 均为 `SameSite=None; Secure`。
8. 跨站 iframe 登录回调后，后续访问 https://pocshow.kingdee.com/mockbridge/ 时请求头实际携带 `mockbridge_session`。
9. API 管理可筛选 Mock、脚本、连接器，新建页面可切换三种类型并保存。
10. 脚本 API 可在编辑器载入基础模板或外部 API 模板，保存后通过调试页返回状态、响应体和 `log()`。
11. 脚本 API 调用外部 HTTP API 时，请求头、查询参数、请求体和超时按脚本定义生效。
12. 顶部工作区可同时打开多个菜单页签并切换、关闭，刷新当前浏览器会话后页签仍保留。
13. 配置中心可保存超过旧上限的步骤数、工具调用数、超时和 Token 数值。
14. 平台 MCP `platform_get_api` 可读取脚本内容，`platform_update_api` 可修改类型或脚本；连接器与认证 SPI 同样可查询和修改。

## 6. 安装目录规划

在 Nginx 主机 `172.18.98.15` 上创建独立目录：

```text
/var/mockbridge/
├── releases/
│   └── 20261201-2/
├── current -> releases/20261201-2
├── data/
│   ├── mockbridge.db
│   └── files/
├── backups/
└── logs/
```

目录创建命令：

```bash
sudo install -d -m 0755 /var/mockbridge
sudo install -d -m 0755 /var/mockbridge/releases
sudo install -d -m 0750 /var/mockbridge/data
sudo install -d -m 0750 /var/mockbridge/backups
sudo install -d -m 0750 /var/mockbridge/logs
```

按当前部署要求，使用默认 `root` 用户运行服务，不创建独立运行用户。目录权限保持如下：

```bash
sudo chmod 0750 /var/mockbridge /var/mockbridge/data
sudo chmod 0700 /var/mockbridge/data
```

## 7. 构建与发布包

在构建机项目根目录执行：

```bash
RELEASE_ID=20261201-2
npm ci
npm run env:check
npm run build
tar \
  --exclude='./node_modules' \
  --exclude='./.git' \
  --exclude='./server/data' \
  --exclude='./.vite' \
  --exclude='./.kd' \
  --exclude='./.claude' \
  --exclude='./.aws' \
  --exclude='./.codex' \
  --exclude='./.agents' \
  --exclude='./.env' \
  --exclude='./.env.local' \
  --exclude='./.env.development' \
  --exclude='./.env.production' \
  --exclude='./.env.test' \
  --exclude='./.env.*.local' \
  --exclude='./mockbridge-*.tar.gz' \
  -czf "mockbridge-${RELEASE_ID}.tar.gz" \
  .
```

发布包保留 `.env.example`，但不包含任何真实环境文件或 `.env.*.local`。生产配置必须在服务器 release 目录中单独创建或从上一版本复制，权限保持 `0600`。

上传到服务器：

```bash
RELEASE_ID=20261201-2
scp "mockbridge-${RELEASE_ID}.tar.gz" root@172.18.98.15:/tmp/
```

服务器解包：

```bash
RELEASE_ID=20261201-2
RELEASE_DIR="/var/mockbridge/releases/${RELEASE_ID}"
sudo install -d "$RELEASE_DIR"
sudo tar -xzf "/tmp/mockbridge-${RELEASE_ID}.tar.gz" \
  -C "$RELEASE_DIR"
cd "$RELEASE_DIR"
sudo npm ci --omit=dev
sudo ln -sfn "$RELEASE_DIR" \
  /var/mockbridge/current
```

说明：`npm run build` 的产物目录为 `web-dist/`，必须随发布包一起进入 release 目录。若服务器无法访问 npm 源，应在构建机生成含依赖的离线发布包，再在服务器解包。

## 8. 生产环境配置

创建仅 `root` 可读的配置文件：

```bash
install -m 0600 /dev/null \
  /var/mockbridge/current/.env.production.local
vi \
  /var/mockbridge/current/.env.production.local
```

配置内容：

```dotenv
NODE_ENV=production
MOCKBRIDGE_PORT=28790
MOCKBRIDGE_DATA_DIR=/var/mockbridge/data

MOCKBRIDGE_BASE_PATH=/mockbridge
MOCKBRIDGE_PUBLIC_BASE_URL=https://pocshow.kingdee.com/mockbridge
MOCKBRIDGE_AUTH_SESSION_TTL=7200
MOCKBRIDGE_COOKIE_SECURE=1
MOCKBRIDGE_COOKIE_SAMESITE=none
MOCKBRIDGE_AUTH_DISABLED=0

LINGEE_OAUTH_BASE_URL=https://app.lingee.com/work
LINGEE_CLIENT_ID=<由灵基开放平台提供>
LINGEE_CLIENT_SECRET=<仅放服务器本地，不提交仓库>
LINGEE_REDIRECT_URI=https://pocshow.kingdee.com/mockbridge/oauth/callback
LINGEE_WEBVIEW_CLIENT_ID=APPMWYW2XNHMLFL9Q
LINGEE_WEBVIEW_CLIENT_SECRET=<WebView 独立客户端密钥；公共客户端可留空>
LINGEE_WEBVIEW_REDIRECT_URI=https://pocshow.kingdee.com/mockbridge/
LINGEE_SCOPES=openid profile
LINGEE_RESPONSE_MODE=query
```

密钥要求：

1. `.env.production.local` 文件权限固定为 `0600`，由默认 `root` 用户持有。
2. 不要把真实 `client_secret` 写入前端、Nginx 配置、systemd unit 或文档。
3. 若开发环境曾使用同一组 OAuth 凭据，POC 上线前建议在开放平台轮换密钥。
4. 目前仓库中的 `.env.production`、`.env.development` 含敏感配置，部署时不得整目录原样开放读取权限；如曾提交或外发，必须轮换凭据。

## 9. systemd 服务注册

检查并固定 Node.js 20 LTS 的绝对路径。不要直接假设 `/usr/bin/node` 是正确版本：

```bash
command -v node
node -v
/usr/bin/node -v 2>/dev/null || true
NODE_BIN="$(readlink -f "$(command -v node)")"
"$NODE_BIN" -v
```

`NODE_BIN` 的输出必须是 `v20.x` 或更高版本。若系统 `node` 或 `/usr/bin/node` 仍是旧版本，先安装或切换到 Node.js 20 LTS，再继续创建 systemd unit。

创建 unit：

```bash
sudo tee /etc/systemd/system/mockbridge.service >/dev/null <<EOF
[Unit]
Description=MockBridge Service (/mockbridge)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
Group=root
WorkingDirectory=/var/mockbridge/current
Environment=NODE_ENV=production
EnvironmentFile=/var/mockbridge/current/.env.production.local
ExecStart=${NODE_BIN} server/index.js
Restart=always
RestartSec=5
TimeoutStopSec=20
LimitNOFILE=65535
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
```

启用与启动：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now mockbridge.service
sudo systemctl status mockbridge.service --no-pager
```

常用维护命令：

```bash
sudo systemctl start mockbridge.service
sudo systemctl stop mockbridge.service
sudo systemctl restart mockbridge.service
sudo systemctl status mockbridge.service --no-pager
sudo systemctl disable mockbridge.service
sudo journalctl -u mockbridge.service -n 200 --no-pager
sudo journalctl -u mockbridge.service -f
```

### 9.1 `SyntaxError: Unexpected token '.'` 排查

如果日志出现 `database.settings?.logs`、`auth.identity?.subject` 或 `req.body?.llm` 等位置报：

```text
SyntaxError: Unexpected token '.'
```

说明 systemd 实际启动的 Node.js 版本过旧，不支持可选链 `?.`。检查实际启动路径：

```bash
sudo systemctl cat mockbridge.service | grep -E 'ExecStart|Environment'
sudo systemctl show -p ExecStart --value mockbridge.service
/usr/bin/node -v 2>/dev/null || true
command -v node
node -v
```

确认 Node.js 20 LTS 的绝对路径后，重新写入 unit 或执行：

```bash
sudo systemctl edit --full mockbridge.service
```

将：

```ini
ExecStart=/usr/bin/node server/index.js
```

改为实际的 Node.js 20 路径，例如：

```ini
ExecStart=/usr/local/bin/node server/index.js
```

随后重载并验证：

```bash
sudo systemctl daemon-reload
sudo systemctl restart mockbridge.service
sudo systemctl status mockbridge.service --no-pager
sudo journalctl -u mockbridge.service -n 100 --no-pager
```

端口检查：

```bash
ss -lntp | grep ':28790'
curl -fsS http://127.0.0.1:28790/health
```

健康检查应返回类似：

```json
{"ok":true,"name":"MockBridge","uptime":1}
```

## 10. Nginx 独立 location 配置

目录：

```text
/usr/local/nginx/conf/conf.d/httplocations/
```

该目录已被现有 Nginx 自动加载。新建文件：

```bash
sudo vi /usr/local/nginx/conf/conf.d/httplocations/mockbridge.conf
```

配置内容：

```nginx
# MockBridge POC
# Public entry:
# https://pocshow.kingdee.com/mockbridge/

location = /mockbridge {
    return 301 /mockbridge/;
}

location ^~ /mockbridge/ {
    proxy_pass http://127.0.0.1:28790/;
    proxy_http_version 1.1;

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Prefix /mockbridge;

    # MCP Streamable HTTP 与长耗时 Agent Loop
    proxy_buffering off;
    proxy_request_buffering off;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;

    # 文档上传上限需不小于 MOCKBRIDGE_DOC_MAX_FILE_MB（默认 50MB）
    # 这里预留表单与网关开销，配置为 100MB
    client_max_body_size 100m;

    proxy_redirect default;
}
```

说明：

1. `proxy_pass http://127.0.0.1:28790/;` 末尾的 `/` 用于剥离 `/mockbridge/` 前缀，使应用继续使用现有内部路由。
2. 前端和服务端必须按第 5 节补齐根路径支持，不能仅依赖 Nginx 前缀剥离。
3. 不新增域名根下的 `/platform`、`/gw`、`/mcp`、`/oauth`、`/public` location，避免与同域其它服务冲突。

校验并重载：

```bash
sudo /usr/local/nginx/sbin/nginx -t -c /usr/local/nginx/conf/nginx.conf
sudo /usr/local/nginx/sbin/nginx -s reload
```

查看 Nginx 错误日志：

```bash
sudo tail -f /usr/local/nginx/logs/error.log
```

## 11. OAuth 平台登记

完整、可复用的双场景接入标准见：

[灵基 OAuth 双场景接入标准](../standards/2026-11-29-lingee-oauth-browser-webview-standard.md)

浏览器直接登录和灵基宿主内嵌登录是两条独立 OAuth 链路，不能共用一个客户端去兑换对方的授权码。

| 登录故事 | 发起方式 | 授权客户端 | 回跳地址 | Token 兑换配置 |
| --- | --- | --- | --- | --- |
| 浏览器直接登录 | `/mockbridge/login.html` → `/mockbridge/oauth/login` | `LINGEE_CLIENT_ID` | `/mockbridge/oauth/callback` | `LINGEE_CLIENT_ID` + `LINGEE_CLIENT_SECRET` |
| 灵基 WebView 内嵌 | 灵基宿主已登录后打开应用 | 宿主授权请求中的 `client_id` | `/mockbridge/?code=...` | `LINGEE_WEBVIEW_CLIENT_ID` + `LINGEE_WEBVIEW_CLIENT_SECRET` |

在灵基开放平台需要同时登记普通浏览器回调和原生 WebView 回跳地址，二者必须与下列地址完全一致：

```text
https://pocshow.kingdee.com/mockbridge/oauth/callback
https://pocshow.kingdee.com/mockbridge/
```

检查项：

1. 协议为 `https`。
2. Host 为 `pocshow.kingdee.com`。
3. 普通浏览器回调路径为 `/mockbridge/oauth/callback`，配置项为 `LINGEE_REDIRECT_URI`。
4. 原生 WebView 回跳路径为 `/mockbridge/`，配置项为 `LINGEE_WEBVIEW_REDIRECT_URI`。
5. 两个地址均不得带查询参数或端口；根路径回跳必须保留末尾 `/`。
6. 浏览器登录统一从 https://pocshow.kingdee.com/mockbridge/login.html 发起，避免和概览首页混用。
7. 原生 WebView 授权完成后会打开 https://pocshow.kingdee.com/mockbridge/?code=...&state=...，服务端校验并换取会话后重定向到干净的概览地址。
8. `/mockbridge/?code=...` 的 token 兑换必须使用 `LINGEE_WEBVIEW_CLIENT_ID`，不能复用浏览器登录的 `LINGEE_CLIENT_ID`。
9. 如果灵基宿主授权 URL 中的 `client_id` 为公开客户端，`LINGEE_WEBVIEW_CLIENT_SECRET` 可留空；机密客户端必须配置对应密钥。
10. 出现 `Client mismatch` 时，优先核对宿主授权 URL 的 `client_id` 是否等于 `LINGEE_WEBVIEW_CLIENT_ID`，并确认 token 兑换的 `redirect_uri` 为 `/mockbridge/`。
11. 启动日志会输出实际生效的 `OAuth Client` 与 `WebView Client`。如果日志中的值与灵基授权 URL 不一致，说明配置文件或 systemd 环境变量仍被旧值覆盖。

## 12. 部署后验证

### 12.1 入口与健康检查

```bash
curl -I https://pocshow.kingdee.com/mockbridge
curl -I https://pocshow.kingdee.com/mockbridge/
curl -fsS https://pocshow.kingdee.com/mockbridge/health
curl -fsS https://pocshow.kingdee.com/mockbridge/oauth/session
```

预期：

- 无尾斜杠地址返回 `301` 到 https://pocshow.kingdee.com/mockbridge/。
- 健康检查返回 `{"ok":true,...}`。
- OAuth 未登录时返回 `authenticated:false`，不返回 404。

### 12.2 管理台登录

浏览器验证：

1. 打开 https://pocshow.kingdee.com/mockbridge/。
2. 页面跳转登录，地址中的登录路径包含 `/mockbridge/oauth/login`。
3. 灵基授权完成后回到 `/mockbridge/oauth/callback`，随后进入管理台。
4. 刷新 https://pocshow.kingdee.com/mockbridge/apis 页面仍可正常打开。

WebView 验证：

1. 从灵基工作台直接打开已配置的应用地址，不应先停在 `/mockbridge/login.html`。
2. 宿主授权完成后应请求：

   ```text
   https://pocshow.kingdee.com/mockbridge/?code=...&state=...
   ```

3. 该请求必须返回 `302` 到 `/mockbridge/#bridge_session=...`，并尽量设置 `mockbridge_session` Cookie。
4. 服务端 token 兑换日志中使用的 `client_id` 必须与宿主授权 URL 的 `client_id` 一致。
5. 页面加载后的 `/oauth/session` 请求应携带 `x-mockbridge-session` 请求头，并返回 `authenticated:true`。
6. 若返回 `302` 到 `/mockbridge/login.html?...error=oauth_failed&error_description=Client+mismatch`，说明 WebView OAuth 客户端仍未匹配，需要检查 `LINGEE_WEBVIEW_CLIENT_ID` 和对应密钥。

### 12.3 平台 API 与 MCP

管理台登录后验证：

```bash
curl -i https://pocshow.kingdee.com/mockbridge/platform/v1/meta
curl -i https://pocshow.kingdee.com/mockbridge/platform/v1/spec
```

未登录返回 `401 UNAUTHENTICATED` 属于预期。登录 Cookie 与 CSRF 机制应由浏览器自动携带，不建议在命令行明文保存会话。

MCP 客户端配置示例：

```json
{
  "mcpServers": {
    "mockbridge": {
      "type": "http",
      "url": "https://pocshow.kingdee.com/mockbridge/mcp/platform",
      "headers": {
        "Authorization": "Bearer <平台 MCP Token>"
      }
    }
  }
}
```

### 12.4 页面 URL 抽查

在管理台执行以下检查：

1. 「开放能力」页面展示的平台 API 地址以 `https://pocshow.kingdee.com/mockbridge/platform/v1` 开头。
2. 「MCP Server」页面展示的端点以 `https://pocshow.kingdee.com/mockbridge/mcp/` 开头。
3. API 编辑页复制的网关地址以 `https://pocshow.kingdee.com/mockbridge/gw` 开头。
4. 公开文档链接以 `https://pocshow.kingdee.com/mockbridge/p/` 开头。
5. 浏览器 Network 中没有以域名根 `/platform`、`/gw`、`/mcp`、`/oauth`、`/public` 开头的请求。

## 13. 数据、备份与日志

运行数据：

```text
/var/mockbridge/data/mockbridge.db
```

备份命令：

```bash
sudo systemctl stop mockbridge.service
sudo tar -czf /var/mockbridge/backups/db-$(date +%Y%m%d-%H%M%S).tar.gz \
  -C /var/mockbridge/data mockbridge.db mockbridge.db-wal mockbridge.db-shm files
sudo systemctl start mockbridge.service
```

日志：

```bash
sudo journalctl -u mockbridge.service --since today --no-pager
sudo tail -f /usr/local/nginx/logs/access.log
sudo tail -f /usr/local/nginx/logs/error.log
```

建议将日志保留策略保持在平台「配置中心 → 日志保留」配置内。日志已写入 SQLite，POC 环境建议不超过 5000 条以控制数据库体积。

## 14. 回滚方案

### 14.1 应用回滚

```bash
ls -1 /var/mockbridge/releases
sudo ln -sfn /var/mockbridge/releases/<上一版本> \
  /var/mockbridge/current
sudo systemctl restart mockbridge.service
curl -fsS http://127.0.0.1:28790/health
```

### 14.2 Nginx 回滚

```bash
sudo cp /usr/local/nginx/conf/conf.d/httplocations/mockbridge.conf \
  /var/mockbridge/backups/mockbridge.conf.bak
sudo rm -f /usr/local/nginx/conf/conf.d/httplocations/mockbridge.conf
sudo /usr/local/nginx/sbin/nginx -t -c /usr/local/nginx/conf/nginx.conf
sudo /usr/local/nginx/sbin/nginx -s reload
```

### 14.3 数据回滚

仅在确认数据损坏或迁移失败时执行。先停止服务，再用最近一次备份恢复：

```bash
sudo systemctl stop mockbridge.service
sudo tar -xzf /var/mockbridge/backups/<备份文件>.tar.gz \
  -C /var/mockbridge/data
sudo systemctl start mockbridge.service
```

## 15. 上线检查表

| 检查项 | 结果 |
| --- | --- |
| 发布包已包含根路径改造与 `web-dist/` | 未确认 |
| `MOCKBRIDGE_PORT=28790` | 未确认 |
| `MOCKBRIDGE_DATA_DIR` 指向 `/var/mockbridge/data` | 未确认 |
| `MOCKBRIDGE_BASE_PATH=/mockbridge` | 未确认 |
| `MOCKBRIDGE_PUBLIC_BASE_URL=https://pocshow.kingdee.com/mockbridge` | 未确认 |
| OAuth 回调已登记 https://pocshow.kingdee.com/mockbridge/oauth/callback | 未确认 |
| WebView 回调已登记 https://pocshow.kingdee.com/mockbridge/ | 未确认 |
| `LINGEE_WEBVIEW_CLIENT_ID` 与灵基宿主授权 URL 的 `client_id` 一致 | 未确认 |
| WebView 机密客户端已配置 `LINGEE_WEBVIEW_CLIENT_SECRET` | 未确认 |
| OAuth 密钥仅存放于 `.env.production.local`，权限 `0600` | 未确认 |
| systemd 服务已启用并开机自启 | 未确认 |
| Nginx 独立 location 文件已放入自动加载目录 | 未确认 |
| `nginx -t` 校验通过 | 未确认 |
| https://pocshow.kingdee.com/mockbridge/health 返回正常 | 未确认 |
| 管理台 OAuth 登录与退出正常 | 未确认 |
| 浏览器 Network 无域名根裸接口请求 | 未确认 |
| 界面 Cookie 的 Path 均为 `/mockbridge/` | 未确认 |
| WebView/iframe 下 Cookie 为 `SameSite=None; Secure` | 未确认 |
| iframe 跳转概览时请求实际携带 `mockbridge_session` | 未确认 |
| iframe 禁止 Cookie 时 `/oauth/session` 携带 `x-mockbridge-session` 并认证成功 | 未确认 |
| API 管理可创建 Mock、脚本、连接器三种类型 | 未确认 |
| 脚本 API 可调用外部 HTTP API 并返回自定义状态/响应头 | 未确认 |
| 顶部工作区页签可同时打开、切换、关闭 | 未确认 |
| 配置中心放宽后的上限可保存并生效 | 未确认 |
| 平台 MCP 可查询和修改脚本、连接器、认证 SPI | 未确认 |
| API / MCP / 公开文档复制链接均带 `/mockbridge/` | 未确认 |
| 数据备份目录可用 | 未确认 |

## 16. 常用命令速查

### 16.1 Windows 本地构建与打包

在项目根目录 `D:\workspace\202611-集成Mock工具平台` 执行。CMD 和 PowerShell 均使用单行命令，不要使用 Unix 的 `\` 续行。

```cmd
cd /d D:\workspace\202611-集成Mock工具平台
npm ci
npm run env:check
npm run build
```

生成发布包：

```cmd
tar --exclude="./node_modules" --exclude="./.git" --exclude="./server/data" --exclude="./.vite" --exclude="./.kd" --exclude="./.claude" --exclude="./.aws" --exclude="./.codex" --exclude="./.agents" --exclude="./.env" --exclude="./.env.local" --exclude="./.env.development" --exclude="./.env.production" --exclude="./.env.test" --exclude="./.env.*.local" --exclude="./mockbridge-*.tar.gz" -czf mockbridge-20261201-2.tar.gz .
```

检查压缩包：

```cmd
tar -tf mockbridge-20261201-2.tar.gz
```

确认压缩包未包含依赖、Git 数据、运行数据、本地缓存、真实环境文件和压缩包自身：

```powershell
$entries = tar -tf mockbridge-20261201-2.tar.gz
"entries=$($entries.Count)"
"node_modules=$(($entries | Select-String '^\./node_modules/' | Measure-Object).Count)"
"git=$(($entries | Select-String '^\./\.git/' | Measure-Object).Count)"
"server_data=$(($entries | Select-String '^\./server/data/' | Measure-Object).Count)"
"vite_cache=$(($entries | Select-String '^\./\.vite/' | Measure-Object).Count)"
"kd_binding=$(($entries | Select-String '^\./\.kd/' | Measure-Object).Count)"
"env_production=$(($entries | Select-String '^\./\.env\.production$' | Measure-Object).Count)"
"env_local=$(($entries | Select-String '^\./\.env(\..+)?\.local$' | Measure-Object).Count)"
"archives=$(($entries | Select-String '^\./mockbridge-.*\.tar\.gz$' | Measure-Object).Count)"
"self=$(($entries | Select-String '^\./mockbridge-20261201-2\.tar\.gz$' | Measure-Object).Count)"
```

如果 `npm ci` 报 `EPERM ... esbuild.exe`，说明本地 dev server 正在占用 esbuild：

```cmd
netstat -ano | findstr :5173
taskkill /PID <占用端口的PID> /T /F
npm ci
```

### 16.2 上传、解包与增量更新

Windows 构建机上传：

```cmd
scp mockbridge-20261201-2.tar.gz root@172.18.98.15:/tmp/
```

Linux 服务器解包并切换：

```bash
RELEASE_ID=20261201-2
RELEASE_DIR="/var/mockbridge/releases/${RELEASE_ID}"
sudo install -d "$RELEASE_DIR"
sudo tar -xzf "/tmp/mockbridge-${RELEASE_ID}.tar.gz" \
  -C "$RELEASE_DIR"
cd "$RELEASE_DIR"
sudo npm ci --omit=dev

if sudo test -f /var/mockbridge/current/.env.production.local; then
  sudo cp -p /var/mockbridge/current/.env.production.local \
    "$RELEASE_DIR/.env.production.local"
fi
sudo chmod 0600 "$RELEASE_DIR/.env.production.local" 2>/dev/null || true

sudo ln -sfn "$RELEASE_DIR" \
  /var/mockbridge/current
sudo systemctl restart mockbridge.service
sudo systemctl status mockbridge.service --no-pager
curl -fsS http://127.0.0.1:28790/health
```

升级前如需回滚点，可先备份当前生产配置：

```bash
sudo cp -p /var/mockbridge/current/.env.production.local \
  "/var/mockbridge/backups/env-production-$(date +%Y%m%d-%H%M%S).local"
```

### 16.3 服务管理

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now mockbridge.service
sudo systemctl start mockbridge.service
sudo systemctl stop mockbridge.service
sudo systemctl restart mockbridge.service
sudo systemctl status mockbridge.service --no-pager
sudo systemctl disable mockbridge.service
```

查看服务日志：

```bash
sudo journalctl -u mockbridge.service -n 200 --no-pager
sudo journalctl -u mockbridge.service -f
sudo journalctl -u mockbridge.service --since today --no-pager
```

### 16.4 Nginx 校验与重载

```bash
sudo /usr/local/nginx/sbin/nginx -t -c /usr/local/nginx/conf/nginx.conf
sudo /usr/local/nginx/sbin/nginx -s reload
sudo tail -f /usr/local/nginx/logs/error.log
sudo tail -f /usr/local/nginx/logs/access.log
```

### 16.5 健康检查与入口验证

```bash
ss -lntp | grep ':28790'
curl -fsS http://127.0.0.1:28790/health
curl -I https://pocshow.kingdee.com/mockbridge
curl -I https://pocshow.kingdee.com/mockbridge/
curl -fsS https://pocshow.kingdee.com/mockbridge/health
curl -fsS https://pocshow.kingdee.com/mockbridge/oauth/session
```

### 16.6 数据备份与恢复

备份：

```bash
sudo systemctl stop mockbridge.service
sudo tar -czf /var/mockbridge/backups/db-$(date +%Y%m%d-%H%M%S).tar.gz \
  -C /var/mockbridge/data mockbridge.db mockbridge.db-wal mockbridge.db-shm files
sudo systemctl start mockbridge.service
```

恢复：

```bash
sudo systemctl stop mockbridge.service
sudo tar -xzf /var/mockbridge/backups/<备份文件>.tar.gz \
  -C /var/mockbridge/data
sudo systemctl start mockbridge.service
```

### 16.7 应用回滚

```bash
ls -1 /var/mockbridge/releases
sudo ln -sfn /var/mockbridge/releases/<上一版本> \
  /var/mockbridge/current
sudo systemctl restart mockbridge.service
curl -fsS http://127.0.0.1:28790/health
```

### 16.8 页面静态资源 404

如果浏览器请求以下根路径资源并返回 404：

```text
/assets/index-*.js
```

说明发布包是按站点根路径构建的旧产物。正确地址必须为：

```text
/mockbridge/assets/index-*.js
```

检查构建产物：

```powershell
Get-Content web-dist/index.html
```

`script` 和 `stylesheet` 地址必须同时包含 `/mockbridge/assets/`。若不满足，重新执行：

```powershell
$env:NODE_ENV = "production"
npm run build
```

确认构建产物无误后重新打包、上传并切换 release：

```bash
sudo install -d /var/mockbridge/releases/20261201-2
sudo tar -xzf /tmp/mockbridge-20261201-2.tar.gz \
  -C /var/mockbridge/releases/20261201-2
cd /var/mockbridge/releases/20261201-2
sudo npm ci --omit=dev
if sudo test -f /var/mockbridge/current/.env.production.local; then
  sudo cp -p /var/mockbridge/current/.env.production.local \
    /var/mockbridge/releases/20261201-2/.env.production.local
fi
sudo ln -sfn /var/mockbridge/releases/20261201-2 \
  /var/mockbridge/current
sudo systemctl restart mockbridge.service
```

### 16.9 原生 WebView / iframe 登录后仍回登录页

如果浏览器开发者工具显示请求为：

```text
sec-fetch-dest: iframe
sec-fetch-site: cross-site
```

说明页面运行在跨站 iframe 中。生产环境必须使用：

```dotenv
MOCKBRIDGE_COOKIE_SECURE=1
MOCKBRIDGE_COOKIE_SAMESITE=none
```

预期 Cookie 头：

```text
Set-Cookie: mockbridge_session=...; Path=/mockbridge/; HttpOnly; SameSite=None; Secure
```

检查项：

1. 浏览器 Application → Cookies 中存在 `mockbridge_session`。
2. Cookie `Path` 为 `/mockbridge/`。
3. Cookie 标记包含 `Secure` 和 `SameSite=None`。
4. 原生 WebView 或 iframe 容器允许第三方 Cookie / Storage Access。
5. WebView 与后续跳到 `/mockbridge/` 的请求使用同一个 Cookie 存储和同一个浏览器会话。
6. 即使 Cookie 被阻止，OAuth 回跳地址应包含 `#bridge_session=...`，且 `/oauth/session` 请求头应包含 `x-mockbridge-session`。
7. 若 Cookie 和请求头都没有，检查前端构建产物是否包含最新的 `web-dist/assets/index-*.js`，并确认浏览器没有加载缓存中的旧页面。

### 16.10 资源生成写入提示登录状态失效

如果平台能力 MCP 的读取类工具正常，但 `platform_create_api`、`platform_run_skill` 等写操作提示：

```text
登录状态已失效，请重新登录
```

说明写出流程调用了内部 `/platform/v1`，但没有携带浏览器 OAuth 会话。应用内部服务调用必须使用进程内随机内部令牌，不能复用浏览器 Cookie，也不能把管理 API 改为匿名开放。

部署 `20261201-2` 及以上版本后该问题由服务端自动处理，不需要额外配置。排查命令：

```bash
sudo systemctl restart mockbridge.service
sudo journalctl -u mockbridge.service -n 200 --no-pager
curl -fsS http://127.0.0.1:28790/mockbridge/health
```

验证平台能力 MCP：

```bash
cd /var/mockbridge/current
node scripts/platform-check.js \
  http://127.0.0.1:28790/mcp/platform \
  platform-demo-token
```

预期包含：

```text
✓ 创建 API
✓ 创建脚本 API
✓ 测试脚本外部调用
✓ 更新脚本 API
✓ 创建 MCP Server
✓ 读取规范
✓ 读取连接器
✓ 读取认证 SPI
✓ 已清理验证资源
```

验证脚本 API 生成技能：

```bash
cd /var/mockbridge/current
node scripts/skill-check.js \
  http://127.0.0.1:28790/mcp/platform \
  platform-demo-token \
  script-api
```

预期包含：

```text
✓ 技能数量: 7
✓ 技能会话
资源: api:... 
✓ 已清理
```

脚本 API 的边界：本期支持同步调用外部 HTTP API，不支持把外部 SSE 事件边收边推给调用方。遇到 SSE 需求时先按完整响应返回或暂缓接入，后续版本再改造流式链路。

### 16.11 WebView 首次打开停在登录页或 Client mismatch

先确认实际生效配置，输出不会包含密钥：

```bash
cd /var/mockbridge/current
sudo env NODE_ENV=production npm run oauth:config
sudo journalctl -u mockbridge.service -n 100 --no-pager | grep -E 'OAuth Client|WebView Client|管理认证'
```

应满足：

1. `WebView client_id` 与灵基授权 URL 中的 `client_id` 完全一致。
2. `webview redirect_uri` 为 `https://pocshow.kingdee.com/mockbridge/`。
3. 机密客户端的 `webview client_secret` 显示“已配置（不显示）”。
4. 启动日志中的 `WebView Client` 与 `.env.production.local` 修改后的值一致。

如果 `npm run oauth:config` 与启动日志不一致，说明 systemd 的 `EnvironmentFile` 仍包含旧值。检查：

```bash
sudo systemctl cat mockbridge.service
sudo grep -nE 'LINGEE_(WEBVIEW_)?CLIENT_ID|LINGEE_(WEBVIEW_)?CLIENT_SECRET|LINGEE_.*REDIRECT_URI' \
  /var/mockbridge/current/.env.production.local
sudo systemctl restart mockbridge.service
```

注意：进程环境变量优先于 `.env.production`。如果只想使用同一对密钥，可删除独立的 `LINGEE_WEBVIEW_CLIENT_ID` / `LINGEE_WEBVIEW_CLIENT_SECRET`，让 WebView 自动回退到 `LINGEE_CLIENT_ID` / `LINGEE_CLIENT_SECRET`。
