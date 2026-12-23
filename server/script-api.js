import { loadScript, invoke } from './sandbox.js';

function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
    out[key.toLowerCase()] = value;
  }
  return out;
}

function normalizeResult(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    const hasBody = Object.prototype.hasOwnProperty.call(value, 'body');
    const hasHeaders = Object.prototype.hasOwnProperty.call(value, 'headers');
    const onlyStatus =
      keys.length === 1
      && Object.prototype.hasOwnProperty.call(value, 'status')
      && Number.isFinite(Number(value.status));
    const hasEnvelope = hasBody || hasHeaders || onlyStatus;
    if (hasEnvelope) {
      const status = Math.max(100, Math.min(Number(value.status) || 200, 599));
      return {
        status,
        body: Object.prototype.hasOwnProperty.call(value, 'body') ? value.body : null,
        headers: value.headers && typeof value.headers === 'object' ? value.headers : {},
      };
    }
  }
  return { status: 200, body: value, headers: {} };
}

/**
 * 执行脚本 API：脚本实现 handle(ctx) 并返回业务结果，
 * 或返回 { status, body, headers } 直接控制 HTTP 响应。
 */
export async function executeScriptApi(api, request = {}, opts = {}) {
  const started = Date.now();
  const logs = [];
  const config = api.script || {};

  if (!config.code || !String(config.code).trim()) {
    return {
      status: 500,
      body: { code: 500, message: '脚本 API 未配置脚本内容' },
      logs,
      ms: 0,
      ok: false,
    };
  }

  let loaded;
  try {
    loaded = loadScript(config.code, { filename: `api-${api.id}.js` });
    logs.push(...loaded.logs.splice(0));
  } catch (err) {
    return {
      status: 500,
      body: { code: 500, message: '脚本加载失败: ' + err.message },
      logs,
      ms: Date.now() - started,
      ok: false,
    };
  }

  const push = (...args) =>
    logs.push(args.map((value) => (typeof value === 'string' ? value : JSON.stringify(value))).join(' '));
  const ctx = {
    request: {
      method: String(request.method || 'GET').toUpperCase(),
      path: request.path || api.path,
      requestPath: request.requestPath || request.path || api.path,
      params: request.params || {},
      query: request.query || {},
      body: request.body,
      headers: normalizeHeaders(request.headers || {}),
    },
    config: { ...(config.config || {}), ...(opts.config || {}) },
    api,
    log: push,
  };

  try {
    const invoked = await invoke(loaded, 'handle', [ctx], {
      timeout: Math.min(Math.max(Number(config.timeoutMs) || 8000, 500), 30000),
    });
    logs.push(...loaded.logs.splice(0));
    const normalized = normalizeResult(invoked.result);
    if (config.wrapper === 'standard' && normalized.status < 400) {
      normalized.body = {
        code: 0,
        message: 'success',
        data: normalized.body,
      };
    }
    return {
      ...normalized,
      logs,
      ms: Date.now() - started,
      ok: normalized.status < 400,
    };
  } catch (err) {
    logs.push(...(loaded.logs || []));
    return {
      status: 500,
      body: { code: 500, message: '脚本 API 执行失败: ' + err.message },
      logs,
      ms: Date.now() - started,
      ok: false,
    };
  }
}
