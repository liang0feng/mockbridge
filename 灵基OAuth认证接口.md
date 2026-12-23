# 灵基 OAuth 2.0 开放接口文档

| 项 | 内容 |
|---|---|
| 文档版本 | 1.0 |
| 更新日期 | 2026-11-26 |
| 协议 | OAuth 2.0 Authorization Code Grant（RFC 6749） |
| 传输 | HTTPS |
| 响应格式 | JSON（UTF-8） |
| 适用对象 | 任意第三方应用（Web、服务端、桌面端等） |
| 生产 Base URL | `https://app.lingee.com/work` |
| 登录入口 | `{BASE_URL}/oauth2/authorize`（第三方统一使用该地址；未登录时由平台自动跳转登录页） |
| 平台登录页 | `https://app.lingee.com/auth/login`（内部页面，由授权端点 302 跳转，调用方不要直接拼接） |

> 本文档描述灵基对外开放的 OAuth 2.0 通用契约，不绑定具体对接方。金蝶插件的专项说明见附录 B。

## 0. 变更记录

| 版本 | 日期 | 说明 |
|---|---|---|
| 1.0 | 2026-11-26 | 通用化改写：面向任意第三方；补充登录跳转、错误模型、scope、安全要求、多租户、已知限制，以及通用契约测试；金蝶内容移至附录 |

---

## 1. 概述

灵基开放平台提供 OAuth 2.0 授权码模式（Authorization Code Grant），第三方应用可以在用户授权后获取 `access_token`，并调用用户信息接口完成第三方登录或账号绑定。

### 1.1 角色

| 角色 | 说明 |
|---|---|
| 资源所有者 | 灵基用户 |
| 客户端 | 第三方应用（本文档的接入方） |
| 授权服务器 | 灵基 OAuth 2.0 服务 |
| 资源服务器 | 灵基用户信息接口 |

### 1.2 适用范围

- 第三方登录：以灵基用户身份登录第三方系统。
- 账号绑定：将灵基用户与第三方账号关联。
- 获取用户基本信息：`sub`、用户名、显示名、手机号、邮箱等。

### 1.3 非目标

- 本服务当前不是完整的 OpenID Connect Provider：不返回 `id_token`，不提供 `.well-known/openid-configuration` 发现端点。`openid` scope 仅为兼容保留，见 5.3。
- 不提供前端 JavaScript SDK；令牌交换必须由第三方服务端完成。

---

## 2. 接入准备

### 2.1 注册应用

在灵基开放平台创建应用，获取以下信息：

| 信息 | 说明 |
|---|---|
| `client_id` | 应用唯一标识，可公开 |
| `client_secret` | 应用密钥，仅保存在第三方服务端，禁止下发到浏览器/移动端 |
| `redirect_uri` | 授权回调地址，必须精确登记，可登记多个（按环境区分） |
| 可用 scope | 由平台按应用开通，见第 5 节 |

注意：

- 生产、测试环境应使用不同应用与不同 `client_secret`。
- 本地调试可单独注册应用，并把 `http://localhost:<port>/callback` 加入回调白名单；不要与生产应用混用。
- 如平台支持密钥轮换，建议采用双密钥过渡，避免轮换期间不可用。

### 2.2 Base URL

- 生产：`https://app.lingee.com/work`
- 测试：由平台分配
- 配置时不要重复追加 `/oauth2`；各端点已包含完整路径。
- `{BASE_URL}` 末尾不要带 `/`；如带 `/`，调用方需先去掉。

### 2.3 通用约定

| 项 | 约定 |
|---|---|
| 协议 | 仅 HTTPS；禁止 HTTP |
| 字符集 | UTF-8 |
| 请求格式 | `application/x-www-form-urlencoded`（令牌端点） |
| 响应格式 | `application/json; charset=utf-8` |
| 时间 | `expires_in` 为秒数；不使用绝对时间戳 |
| 超时 | 建议 connect/read 各 10 秒；调用方应设置超时与重试上限 |
| 幂等 | 授权码兑换不是幂等操作，禁止用同一 `code` 重试 |
| 排障 | 响应头 `X-Trace-Id`（如返回）可用于向平台定位请求 |

### 2.4 客户端类型

| 类型 | 说明 | 密钥 |
|---|---|---|
| 机密客户端 | 有服务端，能安全保存 `client_secret` | 必须 |
| 公共客户端 | 浏览器、移动端、桌面端等无法保存密钥的场景 | 不应使用 `client_secret`；如平台支持 PKCE，应启用 |

当前令牌端点使用 `client_secret_post`（密钥放在表单中）。HTTP Basic 认证方式是否支持以平台实际配置为准，接入前请确认。

---

## 3. 授权流程

### 3.1 时序

```text
用户浏览器                 第三方服务端                    灵基
    |                          |                            |
    | 1. 访问第三方登录入口 ->  |                            |
    |                          | 2. 302 到 /oauth2/authorize |
    | 3. 未登录 -> 登录页 -> 授权页                            |
    | 4. 302 回 redirect_uri?code=...&state=...              |
    | 5. 第三方服务端用 code + client_secret 换 token -------> |
    | 6. 第三方服务端用 access_token 调 userinfo -----------> |
    | 7. 建立第三方会话 / 绑定账号                              |
```

### 3.2 步骤说明

1. 第三方生成随机 `state`，保存在当前浏览器会话中。
2. 浏览器跳转到授权端点（见 4.1）。
3. 灵基检查登录态：
   - 未登录：浏览器自动跳转灵基登录页，登录后回到授权页。
   - 已登录：展示授权页或直接完成授权（以平台配置为准）。
4. 灵基带 `code` 与 `state` 回跳 `redirect_uri`。
5. 第三方服务端校验 `state`，用 `code` 换取 `access_token`（见 4.2）。
6. 第三方服务端调用 `userinfo` 获取用户信息（见 4.3）。
7. 第三方建立自己的会话；`access_token` 仅保存在服务端。

### 3.3 登录态处理

授权端点面向浏览器。实测行为：

| 请求类型 | 未登录时行为 |
|---|---|
| 浏览器（`Accept` 含 `text/html`） | `302` 到 `https://app.lingee.com/auth/login?redirect=<URL 编码的原始授权请求>`；登录成功后自动回到授权端点 |
| 非浏览器（`Accept: application/json`） | `401` JSON：`{"code":401,"message":"未登录或登录已失效，请重新登录"}` |

登录入口示例（本地调试；未登录时浏览器会自动跳转登录页，登录成功后回到该授权请求）：

```text
https://app.lingee.com/work/oauth2/authorize?response_type=code&client_id=APPMWX9ZLE6TKXP8W&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fcallback&state=6dec23e8fb3103d596af7707a3a8dd4a&scope=openid+profile
```

说明：

- `state` 必须每次重新生成，不能复用示例值（示例仅用于展示格式）。
- `client_id` 与 `redirect_uri` 必须是已在平台登记的应用与回调地址。
- 第三方应构造授权端点 URL，而不是直接跳转 `/auth/login`；否则会丢失 OAuth 请求参数。

因此：

- 不要用服务端 HTTP 请求代替浏览器跳转。
- 登录页地址以响应头 `Location` 为准；当前为 `{AUTH_HOST}/auth/login`。
- 第三方不需要自己拼接登录页 URL；只需拼接授权端点 URL。

### 3.4 state 与 PKCE

- `state`：浏览器流程必须使用，建议 ≥128 bit 随机值、URL-safe、一次性；授权服务器必须原样回传，第三方必须校验，缺失或不一致时拒绝。
- PKCE：机密客户端可选；公共客户端建议强制。当前平台是否支持 `code_challenge` / `code_verifier` 以平台配置为准。

---

## 4. 接口定义

### 4.1 授权端点

```http
GET {BASE_URL}/oauth2/authorize
```

#### 请求参数（Query）

| 参数 | 必填 | 说明 |
|---|---|---|
| `response_type` | 是 | 固定 `code` |
| `client_id` | 是 | 应用标识 |
| `redirect_uri` | 是 | 必须与注册值完全一致；协议、主机、端口、路径、末尾斜杠均敏感 |
| `state` | 是（浏览器流程） | 防 CSRF；原样回传，不得截断或二次编码 |
| `scope` | 否 | 默认示例 `openid profile`；见第 5 节 |
| 扩展参数 | 否 | 平台或渠道可能附加；调用方应忽略未知参数 |

#### 成功回跳

```text
{redirect_uri}?code={code}&state={state}
```

- `code`、`state` 必须 URL 编码。
- 如果 `redirect_uri` 已带 Query，使用 `&` 追加，不要再用 `?`。
- 平台可能附加 `thirdAppType` 等扩展参数；第三方必须忽略未知参数。
- 授权码一次性使用，有效期由平台配置（建议 ≤5 分钟）。

#### 失败回跳

```text
{redirect_uri}?error={error}&error_description={error_description}&state={state}
```

- 如果 `redirect_uri` 未注册或不合法，**不得回跳**，直接返回 400，避免开放重定向。
- 某些渠道客户端要求成功与失败回跳都携带扩展参数（例如金蝶要求 `thirdAppType=kwork`），接入前请与平台确认；缺失时客户端可能不处理错误。

#### 错误码

| error | 典型 HTTP | 说明 |
|---|---|---|
| `invalid_request` | 400 或回跳 | 参数缺失、重复或非法 |
| `unauthorized_client` | 回跳 | 客户端无权使用该授权方式 |
| `access_denied` | 回跳 | 用户拒绝授权 |
| `unsupported_response_type` | 回跳 | 非 `code` |
| `invalid_scope` | 回跳 | scope 非法或未开通 |
| `server_error` | 回跳 | 服务端异常 |
| `temporarily_unavailable` | 回跳 | 服务暂不可用 |

#### 示例

```text
https://app.lingee.com/work/oauth2/authorize
  ?response_type=code
  &client_id=YOUR_CLIENT_ID
  &redirect_uri=https%3A%2F%2Fyour.app%2Fcallback
  &state=6f1c2a9e8b7d4c3a
  &scope=openid+profile
```

---

### 4.2 令牌端点

```http
POST {BASE_URL}/oauth2/token
Content-Type: application/x-www-form-urlencoded
Accept: application/json
```

#### 请求参数（Form）

| 参数 | 必填 | 说明 |
|---|---|---|
| `grant_type` | 是 | 固定 `authorization_code` |
| `code` | 是 | 授权端点回跳的授权码 |
| `redirect_uri` | 是 | 必须与授权请求中的值完全一致 |
| `client_id` | 是 | 应用标识 |
| `client_secret` | 是（机密客户端） | 应用密钥；公共客户端按平台要求处理 |

#### 客户端认证

- 当前使用 `client_secret_post`：`client_id`、`client_secret` 放在表单中。
- HTTP Basic 认证是否支持以平台实际配置为准。
- `client_secret` 只能出现在服务端请求中，禁止写入前端代码、URL、日志。

#### 成功响应（HTTP 200）

```json
{
  "access_token": "eyJhbGciOi...",
  "token_type": "Bearer",
  "expires_in": 7200,
  "user_id": "u_10086",
  "tenant_id": "t_abc"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `access_token` | string | 是 | 访问令牌；不可为空。可能是 JWT 或不透明字符串，调用方不得解析依赖其内部结构 |
| `token_type` | string | 是 | 固定 `Bearer`（大小写不敏感） |
| `expires_in` | number | 是 | 有效期秒数 |
| `scope` | string | 否 | 实际授予的 scope |
| `user_id` | string | 否 | 用户标识；建议与 userinfo 的 `sub` 一致 |
| `tenant_id` | string | 否 | 签发租户标识 |
| `refresh_token` | string | 否 | 当前未提供；如后续提供，另行说明 |

响应头要求：

```http
Content-Type: application/json; charset=utf-8
Cache-Control: no-store
Pragma: no-cache
```

#### 错误响应

```json
{
  "error": "invalid_grant",
  "error_description": "Authorization code not found or expired",
  "code": "5001013005",
  "message": "Authorization code not found or expired"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | 标准 OAuth 2.0 错误码 |
| `error_description` | string | 建议 | 人类可读说明，不得包含密钥等敏感信息 |
| `code` | string/number | 否 | 平台业务码；类型不固定，调用方不要依赖 |
| `message` | string | 否 | 与 `error_description` 类似的说明 |

#### 错误码与 HTTP 状态

| error | HTTP | 说明 |
|---|---|---|
| `invalid_request` | 400 | 缺少参数、重复参数、参数格式错误 |
| `invalid_client` | 401 | 客户端认证失败 |
| `invalid_grant` | 400 | code 无效、过期、已使用、redirect_uri 不匹配 |
| `unauthorized_client` | 400 | 客户端无权使用该 grant |
| `unsupported_grant_type` | 400 | 非 `authorization_code` |
| `invalid_scope` | 400 | scope 非法 |
| 限流 | 429 | 按 `Retry-After` 退避 |
| 方法错误 | 405 | 非 POST |

#### 授权码语义

- 一次性：成功兑换后立即失效。
- 有效期：由平台配置，建议不超过 5 分钟。
- 绑定：`client_id`、`redirect_uri`、用户、授权时间。
- 并发：同一 code 并发兑换时，最多一个成功，其余返回 `invalid_grant`。
- 重试：网络超时后不要用同一 code 重试；应重新发起授权。

#### 示例

```bash
curl -sS -X POST "$BASE_URL/oauth2/token" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -H 'Accept: application/json' \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode "code=$CODE" \
  --data-urlencode "redirect_uri=$REDIRECT_URI" \
  --data-urlencode "client_id=$CLIENT_ID" \
  --data-urlencode "client_secret=$CLIENT_SECRET"
```

---

### 4.3 用户信息端点

```http
GET {BASE_URL}/oauth2/userinfo
Authorization: Bearer {access_token}
Accept: application/json
```

#### 成功响应（HTTP 200）

```json
{
  "sub": "u_10086",
  "username": "zhangsan",
  "display_name": "张三",
  "phone": "13800138000",
  "email": "zhangsan@example.com"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `sub` | string | 是 | 用户稳定唯一标识；同一用户不变，建议作为账号绑定主键 |
| `username` | string | 否 | 登录名 |
| `display_name` | string | 否 | 显示名，可能包含中文 |
| `phone` | string | 否 | 手机号；格式见 5.2 |
| `email` | string | 否 | 邮箱；建议小写 |
| `tenant_id` | string | 否 | 租户标识（如返回） |

说明：

- 如用于第三方登录，建议 `phone`/`email` 至少一个非空，否则调用方无法建立用户映射。
- `sub` 应保持稳定；手机号/邮箱变更不应改变 `sub`。
- 响应头应包含 `Cache-Control: no-store`、`Pragma: no-cache`。

#### 错误响应（HTTP 401）

```http
WWW-Authenticate: Bearer error="invalid_token", error_description="Token invalid or expired"
```

```json
{
  "error": "invalid_token",
  "error_description": "Token invalid or expired",
  "code": "5001013013",
  "message": "Token invalid or expired"
}
```

| error | HTTP | 说明 |
|---|---|---|
| `invalid_token` | 401 | 缺失、非法或过期令牌 |
| `insufficient_scope` | 403 | scope 不足（如启用 scope 校验） |
| 限流 | 429 | 按 `Retry-After` 退避 |

#### 示例

```bash
curl -sS "$BASE_URL/oauth2/userinfo" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H 'Accept: application/json'
```

---

### 4.4 令牌撤销与登出

当前文档未定义、也未确认以下能力：

| 能力 | 状态 |
|---|---|
| `POST {BASE_URL}/oauth2/revoke` | 待平台确认；接入前不要假设可用 |
| 单点登出 / 会话注销 | 待平台确认 |
| 刷新令牌 `refresh_token` | 当前未提供 |

如第三方需要“退出登录即失效令牌”，请与平台确认可用方案；在能力明确前，建议：

- 令牌仅保存在服务端，TTL 尽量短。
- 第三方本地会话退出时清除自己的会话与令牌缓存。
- 不要依赖客户端删除令牌来实现服务端撤销。

---

### 4.5 发现端点

当前不提供公开的 OpenID Connect Discovery：

- `.well-known/openid-configuration` 未开放（实测返回 401 登录页）。
- 不返回 `id_token`。
- `openid` scope 仅为兼容保留，不代表支持 OIDC。

---

## 5. Scope 与用户字段

### 5.1 scope

| scope | 对应字段 | 说明 |
|---|---|---|
| `profile` | `sub`、`username`、`display_name` | 基本身份信息 |
| `phone` | `phone` | 手机号（如开通） |
| `email` | `email` | 邮箱（如开通） |
| `openid` | 无额外字段 | 兼容保留；不返回 `id_token`，不提供 discovery |

建议：

- 新接入至少请求 `profile`。
- 为兼容当前实现，可继续使用 `openid profile`；但不要依赖 OIDC 语义。
- 具体可用 scope 以应用开通情况为准。

### 5.2 字段格式

| 字段 | 建议格式 | 说明 |
|---|---|---|
| `phone` | 当前示例为 11 位本地手机号（如 `13800138000`） | 接入方应做归一化：去空格/连字符，按需补国家码；不要假设固定长度 |
| `email` | 标准邮箱，建议小写 | 接入方比较时应忽略大小写 |
| `display_name` | UTF-8 字符串 | 可能包含中文、空格、emoji |
| `sub` | 不透明字符串 | 不要解析、不要假设长度或格式 |

### 5.3 与 OpenID Connect 的关系

- 本服务是 OAuth 2.0 授权服务器，不是完整 OIDC Provider。
- 如需标准 OIDC（`id_token`、`userinfo` 标准 claim、discovery），需平台后续支持；当前请按本文档字段对接。
- 不要因为请求了 `openid` 就期待 `id_token` 或标准 OIDC claim 名称。

### 5.4 最小权限与个人信息

- 只申请业务必需的 scope。
- `phone`、`email` 属于个人信息；应明确告知用户用途、保存期限与共享范围。
- 服务端日志中不得记录完整手机号、邮箱、令牌；展示时脱敏。

---

## 6. 错误处理

### 6.1 统一错误信封

```json
{
  "error": "invalid_grant",
  "error_description": "Authorization code not found or expired",
  "code": "5001013005",
  "message": "Authorization code not found or expired",
  "trace_id": "可选，通常通过 X-Trace-Id 响应头返回"
}
```

约定：

- `error` 为非空字符串时表示失败；成功响应**不得包含** `error` 键（包括 `null`）。
- 调用方应同时判断 HTTP 状态与 `error` 字段；不要只依赖其中一项。
- `code` 为平台业务码，可能是字符串或数字；不要用于分支判断，仅用于排障。
- 错误信息不得包含 `client_secret`、`access_token`、`code` 等敏感值。
- 网关/WAF 可能返回非 JSON 错误页；调用方应对非 JSON 响应做兜底处理。

### 6.2 HTTP 状态

| 状态 | 含义 |
|---|---|
| 200 | 成功 |
| 302 | 浏览器跳转（授权、登录） |
| 400 | 请求参数或授权码错误 |
| 401 | 客户端认证失败或令牌无效 |
| 403 | scope 不足 |
| 405 | 方法不允许 |
| 429 | 限流 |
| 5xx | 服务端错误；不应作为参数错误的返回 |

### 6.3 授权端点错误

见 4.1 错误码表。原则：

- `redirect_uri` 不合法时不回跳，直接 400。
- 其余可回跳错误应带 `error`、`error_description`、`state`。
- 渠道扩展参数（如 `thirdAppType`）是否在失败回跳中携带，以平台配置为准。

### 6.4 令牌端点错误

见 4.2 错误码表。常见排查顺序：

1. `redirect_uri` 是否与授权请求完全一致。
2. `code` 是否已使用、是否过期。
3. `client_id` / `client_secret` 是否正确、是否属于同一环境。
4. `grant_type` 是否为 `authorization_code`。
5. 是否被网关/WAF 拦截（返回 HTML 或非 JSON）。

### 6.5 用户信息端点错误

- 缺少 `Authorization`、令牌非法或过期：401 `invalid_token`。
- 响应应带 `WWW-Authenticate: Bearer ...`，便于标准客户端识别。
- 令牌过期后应重新走授权流程，不要用同一 `code` 重试。

### 6.6 排障建议

- 记录 `X-Trace-Id`（如返回）、请求时间、HTTP 状态、`error`、`error_description`。
- 不要记录 `client_secret`、`access_token`、完整 `code`。
- 对 5xx 与 429 做有限重试；对 4xx 不要盲目重试。

---

## 7. 安全要求

### 7.1 传输与存储

- 仅使用 HTTPS；禁止 HTTP 回调（本地调试除外）。
- `client_secret` 仅保存在服务端，使用密钥管理/环境变量，不写入代码仓库。
- `access_token` 保存在服务端；如必须落库，应加密存储并设置过期清理。
- 日志、监控、APM 中不得出现完整令牌、密钥、授权码。

### 7.2 授权请求

- `state` 必须随机、一次性、可校验；建议 ≥128 bit。
- `redirect_uri` 必须精确匹配注册值；禁止通配符、前缀匹配、开放重定向。
- 回调页建议设置 `Referrer-Policy: no-referrer`，避免 `code` 经 Referer 泄露。
- 授权码应具有足够熵，一次性、短 TTL、绑定客户端与回调地址。

### 7.3 令牌与接口

- 令牌响应与用户信息响应应返回 `Cache-Control: no-store`、`Pragma: no-cache`。
- 建议返回 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`。
- 令牌端点与用户信息端点面向服务端，不应开启通配符 CORS。
- 对令牌端点做限流与暴力破解防护；失败次数过多返回 429。
- 错误信息不泄露内部实现、堆栈、密钥。

### 7.4 密钥轮换

- 建议支持双密钥过渡：新密钥生效后保留旧密钥一段时间，再下线。
- 轮换期间监控 `invalid_client` 比例，确认调用方已切换。

### 7.5 个人信息

- 仅收集必要字段；明确告知用途与保存期限。
- 提供删除/更正机制；遵守所在地区个人信息保护法规。
- 展示与日志中脱敏手机号、邮箱。

---

## 8. 多租户与部署

- 响应中的 `tenant_id` 表示签发租户；多租户接入方应校验该值是否符合预期。
- 应用与租户的绑定关系由平台配置；接入前确认 `client_id` 是否绑定单一租户。
- 不要在多个租户间共享同一 `client_secret`。
- `{BASE_URL}` 可能因部署环境不同而变化；以平台分配为准，不要硬编码生产地址到多环境配置中。

---

## 9. 版本与兼容

- 当前端点路径不带版本号（`/oauth2/...`）。
- 平台变更遵循向后兼容原则：新增字段、新增可选参数不影响现有调用方。
- 破坏性变更将提前通知并提供过渡期；调用方应忽略未知字段与未知扩展参数。
- 本文档版本见页首；接口变更同步更新变更记录。

---

## 10. 当前实现差异与已知限制

以下为 2026-11-26 对生产端点的只读探测结果，供接入方预期管理。标注“待确认”的项需要平台确认后再作为契约使用。

| 项目 | 当前行为 | 目标/建议 |
|---|---|---|
| 令牌端点缺参数 | 返回 HTTP 500 `{"code":500,"message":"服务器内部错误"}`，无 `error` 字段 | 应返回 400 `invalid_request` |
| 不支持的 `grant_type` | 返回 HTTP 500 | 应返回 400 `unsupported_grant_type` |
| `GET /oauth2/token` | 返回 HTTP 500 | 应返回 405，并带 `Allow: POST` |
| 令牌错误响应缓存头 | 未返回 `Cache-Control: no-store` / `Pragma: no-cache` | 应补齐 |
| 令牌成功响应缓存头 | 待验证 | 应补齐 |
| userinfo 401 | 未返回 `WWW-Authenticate` | 应补齐 |
| userinfo 成功响应缓存头 | 待验证 | 应补齐 |
| OIDC discovery | 未开放（返回 401 登录页） | 如不支持，勿使用 `openid` 语义；如支持，再补文档 |
| `id_token` | 不返回 | 同上 |
| 撤销/登出 | 未确认 | 补充接口或明确不支持 |
| 失败回跳 `thirdAppType` | 待确认 | 渠道客户端（如金蝶）要求成功/失败都带 |
| 成功响应是否含 `error: null` | 待确认 | 成功响应不得包含 `error` 键 |
| HTTP Basic 客户端认证 | 未验证/未支持 | 明确支持范围 |
| scope 细粒度控制 | 当前按可用字段返回，未见严格裁剪 | 按 scope 返回，最小权限 |
| 网关 401 响应 | `Content-Type: text/plain`，body 为 JSON | 统一 `application/json; charset=utf-8` |
| 浏览器跨域 | 未开启 CORS；`OPTIONS` 返回 401 | 令牌/userinfo 仅服务端调用，不建议开放 CORS |
| 旧版文档的固定 `client_id` | 旧版写为固定 `kwork_erp` | 通用接入请使用平台为应用分配的 `client_id`；金蝶场景见附录 B |

---

## 11. 快速验证

以下命令使用环境变量，避免密钥进入 shell history：

```bash
export BASE_URL='https://app.lingee.com/work'
export CLIENT_ID='YOUR_CLIENT_ID'
export CLIENT_SECRET='YOUR_CLIENT_SECRET'
export REDIRECT_URI='https://your.app/callback'
```

### 11.1 发起授权

在浏览器打开（未登录会跳转灵基登录页）：

```text
{BASE_URL}/oauth2/authorize?response_type=code&client_id={CLIENT_ID}&redirect_uri={URL_ENCODED_REDIRECT_URI}&state=RANDOM_STATE&scope=openid+profile
```

本地调试的完整示例见 3.3；`state` 每次重新生成，不要复用。

### 11.2 用 code 换 token

```bash
curl -sS -X POST "$BASE_URL/oauth2/token" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -H 'Accept: application/json' \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode "code=$CODE" \
  --data-urlencode "redirect_uri=$REDIRECT_URI" \
  --data-urlencode "client_id=$CLIENT_ID" \
  --data-urlencode "client_secret=$CLIENT_SECRET"
```

### 11.3 获取用户信息

```bash
curl -sS "$BASE_URL/oauth2/userinfo" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H 'Accept: application/json'
```

### 11.4 验证错误分支

```bash
curl -sS -i -X POST "$BASE_URL/oauth2/token" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data 'grant_type=authorization_code'
```

期望：HTTP 400、`Content-Type: application/json`、body 含非空 `error`。当前实现的差异见第 10 节。

### 11.5 自动化契约测试

附录 A 提供通用契约测试脚本，保存为 `oauth-contract-test.mjs` 后运行：

```bash
LINGEE_BASE_URL=https://app.lingee.com/work \
LINGEE_CLIENT_ID=你的client_id \
LINGEE_CLIENT_SECRET=你的client_secret \
LINGEE_REDIRECT_URI=https://你的域名/callback \
node oauth-contract-test.mjs
```

如需验证真实授权码或 token，可追加 `LINGEE_CODE`、`LINGEE_ACCESS_TOKEN`。Windows 请使用 `set` 或 PowerShell 的 `$env:` 设置环境变量。

---

## 附录 A：通用契约测试脚本

保存为 `oauth-contract-test.mjs`，Node 18+，无第三方依赖。

```javascript
#!/usr/bin/env node
/**
 * 灵基 OAuth 2.0 契约测试（通用版）
 *
 * 用法：
 *   LINGEE_BASE_URL=https://app.lingee.com/work \
 *   LINGEE_CLIENT_ID=xxx \
 *   LINGEE_CLIENT_SECRET=xxx \
 *   LINGEE_REDIRECT_URI=https://your.app/callback \
 *   [LINGEE_CODE=真实授权码] [LINGEE_ACCESS_TOKEN=真实token] \
 *   node oauth-contract-test.mjs
 *
 * 未提供 LINGEE_CODE 时，脚本会发起一次授权请求：
 *   - 返回 302 到 /auth/login：说明需要浏览器登录，跳过需要真实 code 的用例；
 *   - 返回 302 到 redirect_uri?code=...：自动提取 code 继续测试。
 *
 * 退出码：0 全部通过；1 存在失败。
 */
import crypto from 'node:crypto';

const CFG = {
  baseUrl: (process.env.LINGEE_BASE_URL || 'https://app.lingee.com/work').replace(/\/+$/, ''),
  clientId: process.env.LINGEE_CLIENT_ID || '',
  clientSecret: process.env.LINGEE_CLIENT_SECRET || '',
  redirectUri: process.env.LINGEE_REDIRECT_URI || '',
  code: process.env.LINGEE_CODE || '',
  accessToken: process.env.LINGEE_ACCESS_TOKEN || '',
  timeout: Number(process.env.LINGEE_TIMEOUT || 10000),
};

let passed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failures.push({ name, detail });
    console.log(`FAIL  ${name}${detail ? '  -> ' + detail : ''}`);
  }
}
function header(r, name) {
  return (r.headers && r.headers[name.toLowerCase()]) || '';
}
function assertJsonContentType(r, label) {
  const ct = header(r, 'content-type');
  check(`${label} Content-Type 为 JSON`, /application\/json/i.test(ct), ct || '(missing)');
}
function assertCacheHeaders(r, label) {
  const cc = header(r, 'cache-control');
  const pragma = header(r, 'pragma');
  check(`${label} Cache-Control 含 no-store`, /no-store/i.test(cc), cc || '(missing)');
  check(`${label} Pragma 含 no-cache`, /no-cache/i.test(pragma), pragma || '(missing)');
}
function assertErrorShape(r, label) {
  check(`${label} 返回 JSON`, !!r.json, r.text.slice(0, 120));
  check(`${label} 含非空 error 字段`, !!(r.json && typeof r.json.error === 'string' && r.json.error), JSON.stringify(r.json));
}
function assertBearer(r, label) {
  const wa = header(r, 'www-authenticate');
  check(`${label} WWW-Authenticate 声明 Bearer`, /^Bearer\b/i.test(wa), wa || '(missing)');
}

async function request(url, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CFG.timeout);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* 非 JSON */ }
    return { status: res.status, statusText: res.statusText, headers: Object.fromEntries(res.headers), text, json };
  } finally {
    clearTimeout(timer);
  }
}

function tokenRequest(code, override = {}) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: CFG.redirectUri,
    client_id: CFG.clientId,
    client_secret: CFG.clientSecret,
    ...override,
  });
  return request(`${CFG.baseUrl}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
  });
}

function userinfoRequest(token) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return request(`${CFG.baseUrl}/oauth2/userinfo`, { headers });
}

(async () => {
  console.log('=== 灵基 OAuth 2.0 契约测试 ===');
  console.log(`BaseURL     : ${CFG.baseUrl}`);
  console.log(`ClientID    : ${CFG.clientId || '(未设置)'}`);
  console.log(`RedirectURI : ${CFG.redirectUri || '(未设置)'}`);
  console.log(`Secret      : ${CFG.clientSecret ? '已设置' : '(未设置)'}`);
  console.log(`Code        : ${CFG.code ? '已设置' : '(未设置)'}`);
  console.log(`Token       : ${CFG.accessToken ? '已设置' : '(未设置)'}`);
  console.log('--------------------------------');

  check('配置：client_id/client_secret/redirect_uri 已设置', !!(CFG.clientId && CFG.clientSecret && CFG.redirectUri));

  // ---------- 授权端点 ----------
  const state = crypto.randomBytes(16).toString('hex');
  const authUrl = new URL(`${CFG.baseUrl}/oauth2/authorize`);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', CFG.clientId);
  authUrl.searchParams.set('redirect_uri', CFG.redirectUri);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('scope', 'openid profile');

  const auth = await request(authUrl, { redirect: 'manual', headers: { Accept: 'text/html,application/xhtml+xml' } });
  check('authorize 返回 302', auth.status === 302, `status=${auth.status} body=${auth.text.slice(0, 120)}`);
  const location = header(auth, 'location');
  if (location.includes('/auth/login')) {
    console.log('SKIP  未登录：授权端点跳转登录页，浏览器登录后可用 LINGEE_CODE 继续测试');
    check('authorize 未登录时跳转登录页', true, location);
  } else if (/[?&]code=/.test(location)) {
    const cb = new URL(location, CFG.baseUrl);
    check('authorize 回跳携带 code', !!cb.searchParams.get('code'));
    check('authorize 回跳保留 state', cb.searchParams.get('state') === state, `${cb.searchParams.get('state')} != ${state}`);
    if (!CFG.code) CFG.code = cb.searchParams.get('code');
  } else {
    check('authorize 回跳格式合法', false, location || '(no location)');
  }

  // ---------- 令牌端点：错误分支 ----------
  const missingCode = await tokenRequest('');
  check('token 缺 code 返回 400', missingCode.status === 400, `status=${missingCode.status} body=${missingCode.text.slice(0, 120)}`);
  assertErrorShape(missingCode, 'token 缺 code');
  assertJsonContentType(missingCode, 'token 缺 code');
  assertCacheHeaders(missingCode, 'token 缺 code');

  const badGrant = await tokenRequest('', { grant_type: 'client_credentials' });
  check('token 不支持的 grant_type 返回 400', badGrant.status === 400, `status=${badGrant.status} body=${badGrant.text.slice(0, 120)}`);
  check('token 不支持的 grant_type 错误码为 unsupported_grant_type', badGrant.json?.error === 'unsupported_grant_type', JSON.stringify(badGrant.json));

  const getToken = await request(`${CFG.baseUrl}/oauth2/token`, { method: 'GET' });
  check('token 使用 GET 返回 405', getToken.status === 405, `status=${getToken.status}`);

  const badCode = await tokenRequest('invalid_code_' + Date.now());
  check('非法 code 返回 400 且 error=invalid_grant', badCode.status === 400 && badCode.json?.error === 'invalid_grant', `status=${badCode.status} body=${badCode.text.slice(0, 120)}`);
  assertJsonContentType(badCode, '非法 code');
  assertCacheHeaders(badCode, '非法 code');

  // ---------- 令牌端点：成功分支 ----------
  let token = CFG.accessToken;
  if (CFG.code) {
    const ok = await tokenRequest(CFG.code);
    check('真实 code 换 token 返回 200', ok.status === 200, `status=${ok.status} body=${ok.text.slice(0, 160)}`);
    assertJsonContentType(ok, 'token 成功');
    assertCacheHeaders(ok, 'token 成功');
    check('access_token 为非空字符串', typeof ok.json?.access_token === 'string' && ok.json.access_token.length > 0);
    check('token_type 为 Bearer', /^bearer$/i.test(ok.json?.token_type || ''), ok.json?.token_type || '(missing)');
    check('expires_in 为数字', typeof ok.json?.expires_in === 'number', typeof ok.json?.expires_in);
    token = ok.json?.access_token || token;

    if (ok.json?.access_token) {
      const reuse = await tokenRequest(CFG.code);
      check('同一 code 重复兑换失败', reuse.status === 400 && reuse.json?.error === 'invalid_grant', `status=${reuse.status} body=${reuse.text.slice(0, 120)}`);
    }
  } else {
    console.log('SKIP  真实 code 用例（未提供 LINGEE_CODE，且授权端点未直接回跳 code）');
  }

  // ---------- 用户信息端点 ----------
  const noAuth = await userinfoRequest('');
  check('userinfo 无 token 返回 401', noAuth.status === 401, `status=${noAuth.status}`);
  assertErrorShape(noAuth, 'userinfo 无 token');
  assertBearer(noAuth, 'userinfo 无 token');
  assertCacheHeaders(noAuth, 'userinfo 无 token');

  const badToken = await userinfoRequest('invalid_token_' + Date.now());
  check('userinfo 非法 token 返回 401 且 error=invalid_token', badToken.status === 401 && badToken.json?.error === 'invalid_token', `status=${badToken.status} body=${badToken.text.slice(0, 120)}`);
  assertBearer(badToken, 'userinfo 非法 token');

  if (token) {
    const info = await userinfoRequest(token);
    check('userinfo 成功返回 200', info.status === 200, `status=${info.status} body=${info.text.slice(0, 160)}`);
    check('userinfo 成功响应不含 error 字段', !info.json || !info.json.error, JSON.stringify(info.json));
    check('userinfo 返回非空 sub', typeof info.json?.sub === 'string' && info.json.sub.length > 0, info.json?.sub || '(missing)');
    const phone = info.json?.phone || '';
    const email = info.json?.email || '';
    check('userinfo phone/email 至少一个非空', !!phone || !!email, `phone=${phone || '-'} email=${email || '-'}`);
    if (phone) check('userinfo phone 格式合法', /^\+?[0-9]{6,15}$/.test(phone), phone);
    if (email) check('userinfo email 格式合法', /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), email);
    assertJsonContentType(info, 'userinfo 成功');
    assertCacheHeaders(info, 'userinfo 成功');
  } else {
    console.log('SKIP  userinfo 成功用例（无 access_token）');
  }

  // ---------- 汇总 ----------
  console.log('--------------------------------');
  console.log(`结果：${passed} 通过，${failures.length} 失败`);
  if (failures.length) {
    console.log('失败明细：');
    failures.forEach((f) => console.log(`  - ${f.name}${f.detail ? '：' + f.detail : ''}`));
    process.exit(1);
  }
})();
```

---

## 附录 B：金蝶插件对接说明

> 本附录仅针对金蝶 `LingeeAuthPlugin`；其他第三方可忽略。

### B.1 配置项

| 配置项 | 位置 | 示例 |
|---|---|---|
| `KWORK_OAUTH2_SERVER_URL` | 租户系统属性 | `https://app.lingee.com/work/` |
| `KWORK_OAUTH2_CONNECT_TIMEOUT` | 租户系统属性 | `10000` |
| `KWORK_OAUTH2_READ_TIMEOUT` | 租户系统属性 | `10000` |
| `{tenantId}_mcp_hostprop` → `lingeeSecret` | 系统属性 JSON | `{"lingeeSecret":"****"}` |
| `redirect_uri` | 自动生成 | `UrlService.getDomainContextUrlByTenantCode(tenantId)` |

### B.2 客户端标识

- 金蝶插件默认使用 `client_id=kwork_erp`；实际以插件版本与租户配置为准。
- `client_secret` 来自租户属性 `lingeeSecret`，必须与灵基为该客户端配置的密钥一致。
- 本地调试请使用灵基后台为调试应用分配的 `client_id` / `client_secret`，不要把调试应用与生产 `kwork_erp` 混用。

### B.3 回调要求

- `redirect_uri` 必须与插件生成的地址完全一致，包括协议、域名、端口、路径、末尾斜杠。
- 成功与失败回跳都应携带 `thirdAppType=kwork`；否则插件 `isNeedHandle` 返回 false，不会进入认证逻辑。
- 失败回跳还应保留 `state`。

### B.4 用户映射

| 灵基字段 | 金蝶映射 | 说明 |
|---|---|---|
| `phone` | `UserType.MOBILE_PHONE` | 非空时优先使用 |
| `email` | `UserType.EMAIL` | `phone` 为空时使用 |
| `sub` | 仅日志 | 建议作为稳定标识，避免手机号变更导致新用户 |
| `username` / `display_name` | 仅日志 | — |

业务约束：`phone` 与 `email` 至少一个非空，否则金蝶认证失败。建议接入方对手机号做归一化，避免同一用户因格式差异产生重复账号。

### B.5 错误判断

- 金蝶通过 JSON 是否包含 `error` 键判断失败。
- 因此成功响应**不得包含** `error` 键（包括 `null`）；否则会被误判为失败。
- 如序列化框架会输出 `"error": null`，需要在成功 DTO 中移除该字段。

### B.6 超时与重试

- 金蝶默认 connect/read 各 10 秒。
- 令牌兑换超时后不要用同一 `code` 重试；应让用户重新发起授权。
- 对 5xx/429 做有限重试；对 4xx 不要重试。

### B.7 当前实现注意事项

结合第 10 节，金蝶接入时需特别关注：

- 令牌端点缺参数当前返回 500，不是 400；插件侧应把 5xx 与 4xx 都视为失败并记录。
- 令牌/userinfo 错误响应可能缺少缓存头与 `WWW-Authenticate`；不影响插件逻辑，但不符合规范。
- 失败回跳是否带 `thirdAppType` 需与灵基确认；不带时插件不会处理错误。
- 成功响应是否包含 `error: null` 需确认；如包含，插件会误判失败。

---

## 附录 C：参考资料

- RFC 6749：The OAuth 2.0 Authorization Framework
- RFC 6750：The OAuth 2.0 Authorization Framework: Bearer Token Usage
- RFC 7636：Proof Key for Code Exchange by OAuth Public Clients（PKCE）