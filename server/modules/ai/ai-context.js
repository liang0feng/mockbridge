import { all, find } from '../../store.js';
import { docPreviewContent } from '../document/documents.service.js';
import { getPhase2Config } from '../../base/config/phase2-config.js';

const RUNTIME_CONTRACTS = {
  script: `脚本 API 运行契约：
- 入口：async function handle(ctx)
- ctx.request: method / path / requestPath / params / query / body / headers
- ctx.config: 脚本配置
- ctx.api: 当前 API 对象
- 返回值：任意 JSON，或 { status, body, headers }
- 注入工具：http.request / utils / crypto / log / console
- 禁止：require / import / process / fs / child_process
- 默认超时 8000ms，范围 500-30000ms
- 响应包裹：raw 或 standard`,
  connector: `连接器运行契约：
- 必需：async function buildRequest(ctx)，返回 { url, method, headers, query, body, timeout }
- 可选：async function fetchToken(ctx)，返回 { token, ttl }
- 可选：async function parseResponse(ctx, res)，res = { status, headers, data, text }
- ctx.request / ctx.config / ctx.token
- 注入工具：http.request / utils / crypto / log / console
- 禁止：require / import / process / fs / child_process
- 密钥必须从 ctx.config 读取，不得硬编码`,
  auth: `认证插件运行契约：
- 入口：async function authenticate(ctx)
- 通过：return { ok: true, identity: { subject, type, scopes? } }
- 拒绝：return { ok: false, status: 401 或 403, message }
- ctx 包含 headers / query / body / method / path / config；API 场景有 api，MCP 场景有 server
- 可用 utils.hmacSha256 / sha256 / base64Encode / base64UrlEncode / timestamp / uuid
- 禁止：require / import / process / fs / child_process
- 日志不得输出完整密钥`,
  mock: `Mock API 运行契约：
- type=mock，数据来源为 JSON 数组
- 查询串与字段同名时等值过滤；keyword 全字段模糊搜索
- __page / __size 分页；__delay 延迟；__status 注入状态码
- wrapper 为 raw 或 standard
- 字段命名使用 camelCase，日期使用 YYYY-MM-DD HH:mm:ss`,
};

const EXAMPLES = {
  script: `脚本场景样例：
// 日志
log.info('开始处理', { path: ctx.request.path });

// 请求体兼容字符串 JSON
let payload = ctx.request.body || {};
if (typeof payload === 'string') {
  try { payload = JSON.parse(payload); }
  catch (err) {
    return { status: 400, body: { success: false, error: 'INVALID_REQUEST_BODY', message: err.message } };
  }
}

// 参数校验
const name = String(payload.name || '').trim();
if (!name) return { status: 400, body: { success: false, error: 'NAME_REQUIRED' } };

// 外部 HTTP
const res = await http.request({
  method: 'POST',
  url: 'https://example.com/api',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (ctx.config.token || '') },
  body: { name },
  timeout: 8000
});
if (res.status < 200 || res.status >= 300) {
  return { status: 502, body: { success: false, error: 'UPSTREAM_ERROR', status: res.status, data: res.data || res.text } };
}

// 标准响应
return {
  status: 200,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: { success: true, data: res.data }
};`,
  connector: `连接器场景样例：
async function fetchToken(ctx) {
  const res = await http.request({
    method: 'POST',
    url: 'https://example.com/oauth/token',
    body: { appKey: ctx.config.appKey, appSecret: ctx.config.appSecret },
    timeout: 6000
  });
  if (res.status !== 200) throw new Error('获取 token 失败: HTTP ' + res.status);
  return { token: res.data.access_token, ttl: res.data.expires_in };
}

async function buildRequest(ctx) {
  return {
    url: 'https://example.com/api/items',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + ctx.token },
    query: { keyword: ctx.request.query.keyword || '' },
    timeout: 8000
  };
}

async function parseResponse(ctx, res) {
  if (res.status !== 200) return { error: '上游返回 ' + res.status, raw: res.text };
  return res.data;
}`,
  auth: `认证场景样例：
async function authenticate(ctx) {
  const raw = ctx.headers.authorization || '';
  const token = raw.replace(/^Bearer\\s+/i, '');
  const expected = ctx.config.token || '';
  if (!token) return { ok: false, status: 401, message: '缺少 Bearer Token' };
  if (token !== expected) return { ok: false, status: 403, message: 'Token 无效' };
  return { ok: true, identity: { subject: 'client', type: 'bearer', scopes: [] } };
}`,
};

function keywords(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}_-]+/u)
    .filter((word) => word.length >= 2)
    .slice(0, 20);
}

function textDoc(doc) {
  return doc?.format && ['md', 'markdown', 'txt', 'json', 'yaml', 'yml', 'xml', 'ini', 'conf', 'config', 'properties'].includes(doc.format);
}

export function selectContextDocs(prompt, explicitIds = [], limit = 3) {
  const docs = all('docs').filter((doc) => !doc.deletedAt && textDoc(doc));
  const explicit = (Array.isArray(explicitIds) ? explicitIds : [])
    .map((id) => docs.find((doc) => doc.id === id || doc.slug === id))
    .filter(Boolean);
  const words = keywords(prompt);
  const scored = docs
    .filter((doc) => !explicit.some((item) => item.id === doc.id))
    .map((doc) => {
      const haystack = `${doc.title} ${doc.summary || ''} ${doc.excerpt || ''}`.toLowerCase();
      const score = words.reduce((sum, word) => sum + (haystack.includes(word) ? 1 : 0), 0);
      return { doc, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  return [...explicit, ...scored.map((item) => item.doc)].slice(0, limit);
}

export function buildAiContext({ kind = 'script', prompt = '', docIds = [], api = null } = {}) {
  const config = getPhase2Config().ai;
  const docs = selectContextDocs(prompt, docIds, 3);
  const docSections = docs.map((doc) => {
    let content = '';
    try {
      content = String(docPreviewContent(doc) || '').slice(0, 4000);
    } catch {
      content = String(doc.content || '').slice(0, 4000);
    }
    return `### 文档：${doc.title}\n${doc.summary || ''}\n${content}`;
  });

  const resource = api
    ? `当前资源：\n${JSON.stringify({
        id: api.id,
        name: api.name,
        method: api.method,
        path: api.path,
        type: api.type,
        script: api.script,
        connectorId: api.connectorId,
        authPluginId: api.authPluginId,
      }, null, 2)}`
    : '';

  let text = [
    RUNTIME_CONTRACTS[kind] || RUNTIME_CONTRACTS.script,
    EXAMPLES[kind] || EXAMPLES.script,
    resource,
    docSections.length ? `参考文档：\n${docSections.join('\n\n')}` : '',
    '输出要求：只生成可运行实现；不要编造资源 ID；不要输出密钥；保留必要错误处理和日志。',
  ].filter(Boolean).join('\n\n');

  if (text.length > config.contextMaxChars) {
    text = text.slice(0, config.contextMaxChars);
  }
  return {
    kind,
    docs: docs.map((doc) => ({ id: doc.id, title: doc.title, slug: doc.slug })),
    text,
    checks: ['runtime-contract', 'scenario-examples', 'resource-context', 'document-context'],
  };
}

export function contextDocDetail(docIds = []) {
  return (Array.isArray(docIds) ? docIds : [])
    .map((id) => find('docs', id) || all('docs').find((doc) => doc.slug === id))
    .filter(Boolean)
    .map((doc) => ({ id: doc.id, title: doc.title, slug: doc.slug }));
}
