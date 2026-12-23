import express from 'express';
import { all, find, addLog } from './store.js';
import { runAuth } from './auth.js';
import { executeApi, matchApi } from './executor.js';
import { compact, safeHeaders } from './platform/logging/index.js';

export const gatewayRouter = express.Router();

async function handle(req, res) {
  const started = Date.now();
  const method = req.method;
  const reqPath = req.path;
  const traceId = req.traceId;
  const requestDetails = {
    query: compact(req.query || {}),
    body: compact(req.body),
    headers: safeHeaders(req.headers),
  };

  const matched = matchApi(all('apis'), method, reqPath);
  if (!matched) {
    const body = {
      code: 404,
      message: `接口不存在: ${method} /gw${reqPath}`,
      hint: '请检查 API 路径与方法，或确认接口已启用。',
    };
    addLog({
      kind: 'api',
      traceId,
      status: 404,
      method,
      path: '/gw' + reqPath,
      duration: Date.now() - started,
      request: requestDetails,
      response: { status: 404, body: compact(body) },
      note: '未匹配到接口',
    });
    return res.status(404).json(body);
  }

  const { api, params } = matched;
  const query = req.query || {};
  const body = req.body;

  let auth = { ok: true, identity: { subject: 'anonymous', type: 'none' } };
  if (api.authPluginId) {
    const plugin = find('authPlugins', api.authPluginId);
    auth = await runAuth(plugin, {
      headers: req.headers,
      query,
      body,
      method,
      path: api.path,
      api,
      config: api.authConfig || {},
    });
  }

  if (!auth.ok) {
    const status = auth.status || 401;
    const payload = {
      code: status,
      message: auth.message || '认证失败',
      error: 'unauthorized',
    };
    addLog({
      kind: 'api',
      traceId,
      apiId: api.id,
      apiName: api.name,
      method,
      path: '/gw' + reqPath,
      status,
      duration: Date.now() - started,
      subject: auth.identity?.subject || null,
      authError: auth.message,
      request: requestDetails,
      response: { status, body: compact(payload) },
      note: '认证未通过',
    });
    if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
    return res.status(status).json(payload);
  }

  try {
    const result = await executeApi(api, {
      query,
      params,
      body,
      headers: req.headers,
      method,
      path: api.path,
      requestPath: reqPath,
    }, {
      traceId,
      entry: 'gateway',
      req,
    });

    res.setHeader('x-mockbridge-api', api.id);
    res.setHeader('x-mockbridge-ms', String(result.ms ?? Date.now() - started));
    if (auth.identity && auth.identity.subject) {
      res.setHeader('x-auth-subject', String(auth.identity.subject));
    }
    for (const [key, value] of Object.entries(result.headers || {})) {
      if (value !== undefined && value !== null) res.setHeader(key, String(value));
    }

    addLog({
      kind: 'api',
      traceId,
      apiId: api.id,
      apiName: api.name,
      method,
      path: '/gw' + reqPath,
      status: result.status,
      duration: result.ms ?? Date.now() - started,
      subject: auth.identity && auth.identity.subject,
      type: api.type,
      request: { ...requestDetails, pathParams: compact(params) },
      response: {
        status: result.status,
        body: compact(result.body),
        upstreamStatus: result.upstreamStatus,
      },
      upstreamLogs: compact(result.logs),
      note: result.status >= 400 ? '接口返回错误状态' : null,
    });

    if (typeof result.body === 'string' && !res.getHeader('content-type')) {
      res.type('text/plain');
    }
    if (typeof result.body === 'string') {
      res.status(result.status || 200).send(result.body);
    } else {
      res.status(result.status || 200).json(result.body);
    }
  } catch (err) {
    const payload = { code: 500, message: '执行异常: ' + err.message };
    addLog({
      kind: 'api',
      traceId,
      apiId: api.id,
      apiName: api.name,
      method,
      path: '/gw' + reqPath,
      status: 500,
      duration: Date.now() - started,
      subject: auth.identity?.subject || null,
      request: requestDetails,
      response: { status: 500, body: compact(payload) },
      note: err.message,
    });
    res.status(500).json(payload);
  }
}

gatewayRouter.all('*', (req, res) => {
  handle(req, res).catch((err) => {
    if (!res.headersSent) res.status(500).json({ code: 500, message: err.message });
  });
});
