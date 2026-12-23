# 灵基 OAuth 双场景接入标准

> 适用范围：浏览器直接登录 + 灵基宿主 / WebView / iframe 内嵌打开  
> 版本：1.0  
> 日期：2026-11-29  
> 参考实现：MockBridge `/mockbridge/`

## 1. 目标

本文定义同一 Web 应用同时支持以下两种登录场景时的标准实现：

1. **浏览器直接登录**：用户直接打开应用地址，由应用发起 OAuth。
2. **灵基宿主内嵌登录**：用户已经登录灵基，从工作台 / 原生 WebView / iframe 打开应用，由宿主完成 OAuth 并带 `code` 回跳。

标准必须同时解决：

- OAuth `client_id` 与 `client_secret` 不能混用。
- `redirect_uri` 必须与授权请求完全一致。
- 第三方 Cookie 被浏览器或 iframe 容器拦截时，页面仍能建立登录会话。
- 浏览器登录和 WebView 登录可以独立排障。
- 配置可以被部署、验收和后续项目直接复用。

## 2. 核心原则

### 2.1 两条登录链路

| 场景 | OAuth 发起方 | 回调地址 | 会话建立方式 |
| --- | --- | --- | --- |
| 浏览器直接登录 | 应用服务端 | `<BASE_PATH>/oauth/callback` | Cookie + `x-mockbridge-session` 请求头 |
| 灵基宿主内嵌 | 灵基宿主 | `<BASE_PATH>/` | Cookie + `x-mockbridge-session` 请求头 |

### 2.2 两个 redirect URI 为什么不同

`redirect_uri` 不是“登录后进入哪个页面”，而是 **OAuth 授权请求中登记的精确回调地址**。

- 浏览器直接登录由应用自己的 `/oauth/login` 发起，因此回调到应用专用路径 `/oauth/callback`。
- 灵基宿主内嵌由宿主发起，宿主的应用回调是根路径 `<BASE_PATH>/`，因此服务端必须接收 `/?code=...`。

不能把 token 兑换时的 `redirect_uri` 随意换成另一个地址，否则 OAuth 服务会返回：

```text
Client mismatch
invalid_grant
redirect_uri mismatch
```

### 2.3 不依赖单一 Cookie

跨站 iframe / WebView 可能拦截第三方 Cookie，即使设置为：

```text
SameSite=None; Secure
```

标准要求：

1. 服务端仍设置 Host-only、Path 限定在应用根路径下的 HttpOnly Cookie。
2. OAuth 成功后同时在 URL fragment 中返回短期会话令牌。
3. 前端把 fragment 中的令牌保存到内存和/或 `sessionStorage`。
4. 后续 API 请求使用 `x-mockbridge-session` 请求头携带令牌。
5. 服务端按“请求头优先、Cookie 回退”的顺序恢复会话。

URL 示例：

```text
https://<HOST><BASE_PATH>/#bridge_session=<SESSION_TOKEN>
```

后续请求：

```http
GET <BASE_PATH>/oauth/session
x-mockbridge-session: <SESSION_TOKEN>
```

> fragment 不会随 HTTP 请求发送到服务端，也不应写入访问日志。令牌应设置较短 TTL，并在退出登录或收到 `401` 时立即清除。

## 3. 标准时序

### 3.1 浏览器直接登录

```mermaid
sequenceDiagram
  participant U as 用户浏览器
  participant A as 应用服务端
  participant L as 灵基 OAuth

  U->>A: GET /login.html
  U->>A: GET /oauth/login?returnTo=...
  A->>A: 生成 state，设置 oauth_state Cookie
  A-->>U: 302 灵基 authorize
  U->>L: GET /oauth2/authorize
  L-->>U: 302 /oauth/callback?code=...&state=...
  U->>A: GET /oauth/callback?code=...&state=...
  A->>A: 校验 state Cookie
  A->>L: POST /oauth2/token（浏览器客户端）
  L-->>A: access_token
  A->>L: GET /oauth2/userinfo
  L-->>A: 用户身份
  A-->>U: 302 returnTo#bridge_session=...
```

### 3.2 灵基宿主 / WebView 内嵌

```mermaid
sequenceDiagram
  participant H as 灵基宿主
  participant U as WebView/iframe
  participant A as 应用服务端
  participant L as 灵基 OAuth

  H->>L: GET /oauth2/authorize（宿主 client_id）
  L-->>U: GET <BASE_PATH>/?code=...&state=...
  U->>A: GET <BASE_PATH>/?code=...&state=...
  A->>L: POST /oauth2/token（WebView 客户端）
  L-->>A: access_token
  A->>L: GET /oauth2/userinfo
  L-->>A: 用户身份
  A-->>U: 302 <BASE_PATH>/#bridge_session=...
  U->>A: GET /oauth/session + x-mockbridge-session
  A-->>U: authenticated:true
```

## 4. OAuth 应用登记

### 4.1 必须登记的 redirect URI

在 OAuth 平台同时登记：

```text
https://<HOST><BASE_PATH>/oauth/callback
https://<HOST><BASE_PATH>/
```

要求：

1. 协议、域名、端口、路径和末尾 `/` 必须与授权请求完全一致。
2. 浏览器回调不能省略 `/oauth/callback`。
3. WebView 根路径回调不能省略末尾 `/`。
4. 不允许使用通配符或前缀匹配。
5. 生产、测试、本地使用不同应用与密钥。

### 4.2 客户端配置策略

#### 方案 A：两个场景共用同一对客户端

推荐用于灵基宿主和浏览器登录使用同一个 OAuth 应用的场景。

```dotenv
LINGEE_CLIENT_ID=your-client-id
LINGEE_CLIENT_SECRET=your-client-secret

LINGEE_REDIRECT_URI=https://<HOST><BASE_PATH>/oauth/callback

LINGEE_WEBVIEW_CLIENT_ID=your-client-id
LINGEE_WEBVIEW_CLIENT_SECRET=
LINGEE_WEBVIEW_REDIRECT_URI=https://<HOST><BASE_PATH>/
```

或直接省略 WebView 客户端变量，让实现自动回退到主客户端：

```dotenv
LINGEE_CLIENT_ID=your-client-id
LINGEE_CLIENT_SECRET=your-client-secret
LINGEE_REDIRECT_URI=https://<HOST><BASE_PATH>/oauth/callback
LINGEE_WEBVIEW_REDIRECT_URI=https://<HOST><BASE_PATH>/
```

#### 方案 B：两个场景使用不同 OAuth 客户端

推荐用于灵基宿主提供独立应用凭据的场景。

```dotenv
LINGEE_CLIENT_ID=browser-client-id
LINGEE_CLIENT_SECRET=browser-client-secret
LINGEE_REDIRECT_URI=https://<HOST><BASE_PATH>/oauth/callback

LINGEE_WEBVIEW_CLIENT_ID=webview-client-id
LINGEE_WEBVIEW_CLIENT_SECRET=webview-client-secret
LINGEE_WEBVIEW_REDIRECT_URI=https://<HOST><BASE_PATH>/
```

如果 WebView 客户端是公共客户端，可以不配置 `LINGEE_WEBVIEW_CLIENT_SECRET`；token 兑换时不会发送空的 `client_secret`。

### 4.3 配置覆盖优先级

常见部署方式：

1. `.env`
2. `.env.local`
3. `.env.production`
4. `.env.production.local`
5. systemd `EnvironmentFile`
6. 进程环境变量 / 容器注入变量

**进程环境变量优先级最高。**

如果 systemd 的 `EnvironmentFile` 仍引用旧文件或旧值，修改 `.env.production` 不会生效。

必须提供只输出 client_id、redirect_uri 和“密钥是否已配置”的诊断命令，禁止输出 secret：

```bash
cd <APP_RELEASE_DIR>
sudo env NODE_ENV=production npm run oauth:config
sudo journalctl -u <SERVICE_NAME> -n 100 --no-pager
```

启动日志建议输出：

```text
OAuth Client : <client_id> → <browser_redirect_uri>
WebView Client: <webview_client_id> → <webview_redirect_uri>
```

## 5. 服务端实现契约

### 5.1 `GET /oauth/login`

输入：

- `returnTo`：登录成功后的站内路径，必须做开放重定向校验。

处理：

1. 生成一次性随机 `state`。
2. 保存 `state -> returnTo + expiresAt`。
3. 设置短期 `oauth_state` Cookie。
4. 使用浏览器客户端拼接 authorize URL。

关键参数：

```text
response_type=code
client_id=<browser-client-id>
redirect_uri=<BASE_PATH>/oauth/callback
state=<state>
```

### 5.2 `GET /oauth/callback`

处理：

1. 校验 `state` 参数、服务端 pending state 和 Cookie。
2. 使用浏览器客户端兑换 token。
3. 调用 userinfo。
4. 建立服务端会话。
5. 同时设置 Cookie 并跳转到：

```text
<returnTo>#bridge_session=<session-token>
```

### 5.3 `GET <BASE_PATH>/?code=...`

这是灵基宿主 / WebView 的根路径回调。

处理：

1. 只在该请求存在 `code` 或 `error` 时触发；普通首页访问继续返回前端。
2. 使用 WebView 客户端兑换 token，`redirect_uri` 必须是 `<BASE_PATH>/`。
3. 调用 userinfo。
4. 建立服务端会话。
5. 同时设置 Cookie 并跳转到：

```text
<BASE_PATH>/#bridge_session=<session-token>
```

### 5.4 会话恢复顺序

服务端恢复会话时必须按以下顺序查找：

```text
1. x-mockbridge-session 请求头
2. 应用 Cookie
```

请求头方案用于 iframe 第三方 Cookie 被拦截时的回退，不替代 Cookie；两者可以同时存在。

### 5.5 退出登录

退出登录必须：

1. 从请求头或 Cookie 解析并删除服务端会话。
2. 清除 `mockbridge_session` Cookie。
3. 前端清除内存会话令牌和 `sessionStorage`。
4. 收到 `401` 时自动清理本地令牌并回到登录页。

## 6. 前端实现契约

### 6.1 接收 fragment 会话令牌

应用启动时最先执行：

```js
const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const token = params.get('bridge_session');
if (token) {
  memorySessionToken = token;
  try {
    sessionStorage.setItem('mockbridge_session_token', token);
  } catch {
    // 第三方存储不可用时，继续使用内存令牌。
  }
}
```

如果 `sessionStorage` 写入成功，可从地址栏移除 fragment：

```js
window.history.replaceState(null, '', window.location.pathname + window.location.search);
```

如果写入失败，不要强制移除 fragment，以保留当前文档内的回退能力。

### 6.2 API 请求统一携带请求头

所有管理 API 请求应统一封装：

```js
const token = getSessionToken();
if (token) headers['x-mockbridge-session'] = token;
```

登录态检查：

```http
GET <BASE_PATH>/oauth/session
x-mockbridge-session: <token>
```

成功响应：

```json
{
  "authenticated": true,
  "user": {
    "sub": "user-id",
    "displayName": "用户名"
  },
  "csrfToken": "..."
}
```

### 6.3 登录页

`login.html` 也必须支持 fragment 令牌：

1. 先从 `#bridge_session` 读取令牌。
2. 写入内存和 `sessionStorage`。
3. 检查 `/oauth/session` 时携带 `x-mockbridge-session`。
4. 已认证时跳转到概览；如果无法使用 `sessionStorage`，跳转 URL 继续携带 fragment。

## 7. Cookie 标准

推荐配置：

```dotenv
MOCKBRIDGE_COOKIE_SECURE=1
MOCKBRIDGE_COOKIE_SAMESITE=none
```

规则：

| 属性 | 要求 |
| --- | --- |
| `Path` | 应用根路径，例如 `/mockbridge/` |
| `Domain` | 不设置，保持 Host-only |
| `HttpOnly` | 会话 Cookie 必须开启 |
| `Secure` | 生产环境必须开启 |
| `SameSite` | 跨站 iframe / WebView 使用 `None` |

禁止：

- 使用 `Path=/` 解决 iframe 问题。
- 让多个同域服务共用同名 Cookie。
- 把 OAuth state Cookie 和业务会话 Cookie 混淆。

## 8. Nginx 标准

关键配置：

```nginx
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
    proxy_redirect default;
}
```

要求：

1. 不吞掉响应 `Location` 中的 fragment。
2. 不把 OAuth 回调改写到域名根。
3. `/oauth/callback` 和 `/?code=...` 都必须落到同一后端。
4. 所有前端路由刷新仍回退到 `index.html`。
5. `proxy_pass` 末尾 `/` 与后端路由设计必须一致。

## 9. 验收清单

### 9.1 配置

- [ ] 浏览器客户端 ID 与 Secret 有效。
- [ ] WebView 客户端 ID 与灵基宿主授权 URL 的 `client_id` 一致。
- [ ] 两个 redirect URI 均已在 OAuth 平台精确登记。
- [ ] systemd / 容器实际生效值与配置文件一致。
- [ ] 启动日志中的 client_id 与浏览器 Network 中的授权 URL 一致。

### 9.2 浏览器直接登录

- [ ] 打开 `/login.html` 后点击登录。
- [ ] `/oauth/login` 302 到灵基 authorize。
- [ ] authorize URL 的 `redirect_uri` 是 `/oauth/callback`。
- [ ] 回调返回 302 到目标页面，并带 `#bridge_session=...`。
- [ ] `/oauth/session` 返回 `authenticated:true`。
- [ ] 刷新页面后仍保持登录。

### 9.3 灵基宿主 / WebView 内嵌

- [ ] 宿主授权 URL 的 `redirect_uri` 是 `<BASE_PATH>/`。
- [ ] 根路径收到 `?code=...` 后返回 302。
- [ ] `Location` 必须是 `<BASE_PATH>/#bridge_session=...`。
- [ ] `/oauth/session` 请求头包含 `x-mockbridge-session`。
- [ ] `/oauth/session` 返回 `authenticated:true`。
- [ ] 即使 Cookie 被拦截，也能进入概览页。
- [ ] 不出现 `Client mismatch`。

## 10. 排障表

| 现象 | 高概率原因 | 检查 |
| --- | --- | --- |
| 根路径回跳后到 login 页，错误为 `Client mismatch` | 授权 client 与 token 兑换 client 不一致 | 对比宿主 authorize URL 与启动日志的 WebView client_id |
| 授权 URL 正确但 token 兑换失败 | secret 错误或无权限 | 使用 `oauth:config` 检查是否配置 secret |
| 根路径收到 code 后 302 到 `/`，但页面仍登录页 | iframe Cookie 被拦截 | 检查 `Location` 是否有 `#bridge_session`，`/oauth/session` 是否有 `x-mockbridge-session` |
| 修改 `.env.production` 无效 | `EnvironmentFile` 或进程环境变量覆盖 | 查看 systemd unit、启动日志和实际 release 目录 |
| 浏览器直接登录正常，嵌入失败 | 只配置了浏览器客户端 | 配置 WebView client 或确认回退到主 client |
| 宿主已登录仍要求登录 | 根路径回调未触发或回调被前端路由截获 | 确认 `/` 查询参数包含 `code` 时由服务端先处理 |
| 登录成功但退出后自动回登录 | 前端残留会话令牌/Cookie | 同时清理服务端会话、Cookie、内存和 `sessionStorage` |

## 11. 复用模板

### 11.1 环境变量模板

```dotenv
# 浏览器直接登录
LINGEE_OAUTH_BASE_URL=https://app.lingee.com/work
LINGEE_CLIENT_ID=<browser-client-id>
LINGEE_CLIENT_SECRET=<browser-client-secret>
LINGEE_REDIRECT_URI=https://<HOST><BASE_PATH>/oauth/callback
LINGEE_SCOPES=openid profile
LINGEE_RESPONSE_MODE=query

# 灵基宿主 / WebView
LINGEE_WEBVIEW_CLIENT_ID=<webview-client-id>
LINGEE_WEBVIEW_CLIENT_SECRET=<webview-client-secret-or-empty>
LINGEE_WEBVIEW_REDIRECT_URI=https://<HOST><BASE_PATH>/

# 会话
MOCKBRIDGE_COOKIE_SECURE=1
MOCKBRIDGE_COOKIE_SAMESITE=none
MOCKBRIDGE_AUTH_SESSION_TTL=7200
```

### 11.2 登录链路识别伪代码

```js
router.get('/oauth/callback', async (req, res) => {
  verifyState(req);
  const session = await exchangeCode({
    clientId: env.BROWSER_CLIENT_ID,
    clientSecret: env.BROWSER_CLIENT_SECRET,
    redirectUri: `${BASE_PATH}/oauth/callback`,
    code: req.query.code,
  });
  setSessionCookie(res, session);
  res.redirect(`${returnTo}#bridge_session=${session.token}`);
});

router.get('/', async (req, res, next) => {
  if (!req.query.code && !req.query.error) return next();
  const session = await exchangeCode({
    clientId: env.WEBVIEW_CLIENT_ID || env.BROWSER_CLIENT_ID,
    clientSecret: env.WEBVIEW_CLIENT_SECRET || env.BROWSER_CLIENT_SECRET,
    redirectUri: `${BASE_PATH}/`,
    code: req.query.code,
  });
  setSessionCookie(res, session);
  res.redirect(`${BASE_PATH}/#bridge_session=${session.token}`);
});

function getSession(req) {
  const token = req.headers['x-mockbridge-session'] || parseCookie(req).session;
  return token ? sessions.get(token) : null;
}
```

## 12. MockBridge 当前参考值

```text
对外地址：https://pocshow.kingdee.com/mockbridge/
浏览器回调：https://pocshow.kingdee.com/mockbridge/oauth/callback
WebView 回跳：https://pocshow.kingdee.com/mockbridge/

浏览器登录：LINGEE_CLIENT_ID / LINGEE_CLIENT_SECRET
WebView 登录：LINGEE_WEBVIEW_CLIENT_ID / LINGEE_WEBVIEW_CLIENT_SECRET
```

当前实现中，浏览器与 WebView 可以使用同一个客户端：

```dotenv
LINGEE_CLIENT_ID=APPMWYW2XNHMLFL9Q
LINGEE_CLIENT_SECRET=<secret>
LINGEE_WEBVIEW_CLIENT_ID=APPMWYW2XNHMLFL9Q
LINGEE_WEBVIEW_CLIENT_SECRET=
LINGEE_WEBVIEW_REDIRECT_URI=https://pocshow.kingdee.com/mockbridge/
```

WebView client_id 与主 client_id 相同时，会复用主 client_secret。
