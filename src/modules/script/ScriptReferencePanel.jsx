import React from 'react';
import { Collapse } from 'antd';
import { CopyButton, Panel } from '../../components/index.jsx';

const CONTENT = {
  script: {
    title: '脚本 API 规范',
    contract: `入口：async function handle(ctx)
ctx.request: method / path / requestPath / params / query / body / headers
ctx.config: 脚本配置
ctx.api: 当前 API
返回：任意 JSON，或 { status, body, headers }
注入：http.request / utils / crypto / log / console
禁止：require / import / process / fs / child_process
超时：默认 8000ms，范围 500-30000ms`,
    examples: [
      {
        key: 'parse',
        label: '请求解析与参数校验',
        code: `async function handle(ctx) {
  let payload = ctx.request.body || {};
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); }
    catch (err) {
      return { status: 400, body: { success: false, error: 'INVALID_JSON', message: err.message } };
    }
  }
  const name = String(payload.name || '').trim();
  if (!name) return { status: 400, body: { success: false, error: 'NAME_REQUIRED' } };
  return { success: true, data: { name } };
}`,
      },
      {
        key: 'http',
        label: '调用外部 HTTP API',
        code: `async function handle(ctx) {
  const res = await http.request({
    method: 'POST',
    url: 'https://example.com/api',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (ctx.config.token || '')
    },
    body: { keyword: ctx.request.query.keyword || '' },
    timeout: 8000
  });
  if (res.status < 200 || res.status >= 300) {
    return { status: 502, body: { success: false, error: 'UPSTREAM_ERROR', status: res.status } };
  }
  return { success: true, data: res.data };
}`,
      },
      {
        key: 'logging',
        label: '日志、错误与响应',
        code: `async function handle(ctx) {
  log.info('收到请求', { path: ctx.request.path });
  try {
    return {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: { success: true, data: { ok: true } }
    };
  } catch (err) {
    log.error('处理失败', { message: err.message });
    return { status: 500, body: { success: false, error: 'INTERNAL_ERROR' } };
  }
}`,
      },
    ],
  },
  auth: {
    title: '认证 SPI 规范',
    contract: `入口：async function authenticate(ctx)
ctx: headers / query / body / method / path / config / api 或 server
通过：return { ok: true, identity: { subject, type, scopes? } }
拒绝：return { ok: false, status: 401 或 403, message }
可用于 API 认证和 MCP 认证
禁止：require / import / process / fs / child_process
不要记录完整密钥`,
    examples: [
      {
        key: 'api-key',
        label: 'API Key 认证',
        code: `async function authenticate(ctx) {
  const key = ctx.headers['x-api-key'] || ctx.query.apiKey;
  if (!key) return { ok: false, status: 401, message: '缺少 API Key' };
  if (key !== ctx.config.key) return { ok: false, status: 403, message: 'API Key 无效' };
  return { ok: true, identity: { subject: 'key-client', type: 'apiKey', scopes: ['read'] } };
}`,
      },
      {
        key: 'bearer',
        label: 'Bearer Token 认证',
        code: `async function authenticate(ctx) {
  const raw = ctx.headers.authorization || '';
  const token = raw.replace(/^Bearer\\s+/i, '');
  if (!token) return { ok: false, status: 401, message: '缺少 Bearer Token' };
  if (token !== ctx.config.token) return { ok: false, status: 403, message: 'Token 无效' };
  return { ok: true, identity: { subject: 'bearer-client', type: 'bearer' } };
}`,
      },
      {
        key: 'mcp',
        label: 'MCP 场景认证',
        code: `async function authenticate(ctx) {
  const raw = ctx.headers.authorization || '';
  const token = raw.replace(/^Bearer\\s+/i, '');
  log.info('MCP 认证', { server: ctx.server && ctx.server.slug });
  if (!token) return { ok: false, status: 401, message: '缺少 MCP Token' };
  if (token !== ctx.config.token) return { ok: false, status: 403, message: 'MCP Token 无效' };
  return { ok: true, identity: { subject: 'mcp-client', type: 'mcpToken' } };
}`,
      },
    ],
  },
  connector: {
    title: '连接器脚本规范',
    contract: `必需：async function buildRequest(ctx)
返回：{ url, method, headers, query, body, timeout }
可选：async function fetchToken(ctx) => { token, ttl }
可选：async function parseResponse(ctx, res)
ctx.request / ctx.config / ctx.token
res: { status, headers, data, text }
相对 URL 会以平台地址补全
禁止硬编码密钥`,
    examples: [
      {
        key: 'token',
        label: 'Token 获取与业务请求',
        code: `async function fetchToken(ctx) {
  const res = await http.request({
    method: 'POST',
    url: 'https://example.com/oauth/token',
    body: { appKey: ctx.config.appKey, appSecret: ctx.config.appSecret },
    timeout: 6000
  });
  if (res.status !== 200) throw new Error('获取 token 失败');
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
}`,
      },
      {
        key: 'parse',
        label: '响应转换与错误处理',
        code: `async function parseResponse(ctx, res) {
  if (res.status >= 400) {
    return {
      success: false,
      error: 'UPSTREAM_HTTP_ERROR',
      status: res.status,
      raw: res.text
    };
  }
  return {
    success: true,
    items: Array.isArray(res.data?.items) ? res.data.items : []
  };
}`,
      },
      {
        key: 'signature',
        label: '签名请求示例',
        code: `async function buildRequest(ctx) {
  const timestamp = Date.now().toString();
  const signature = utils.hmacSha256(timestamp + ctx.request.path, ctx.config.secret);
  return {
    url: 'https://example.com/open-api',
    method: 'POST',
    headers: {
      'x-timestamp': timestamp,
      'x-signature': signature
    },
    body: ctx.request.body || {},
    timeout: 8000
  };
}`,
      },
    ],
  },
};

export default function ScriptReferencePanel({ kind = 'script' }) {
  const config = CONTENT[kind] || CONTENT.script;
  const items = [
    {
      key: 'contract',
      label: '运行规范与 ctx 契约',
      children: (
        <div className="stack" style={{ gap: 10 }}>
          <pre className="json-preview" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{config.contract}</pre>
        </div>
      ),
    },
    ...config.examples.map((example) => ({
      key: example.key,
      label: example.label,
      children: (
        <div>
          <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
            <CopyButton text={example.code} label="复制示例" />
          </div>
          <pre className="json-preview" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{example.code}</pre>
        </div>
      ),
    })),
  ];
  return (
    <Panel title={config.title} sub="默认折叠 · 可复制示例">
      <Collapse ghost items={items} />
    </Panel>
  );
}
