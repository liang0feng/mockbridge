import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { addLog } from '../../store.js';
import { getPhase2Config } from '../../base/config/phase2-config.js';

const traceContext = new AsyncLocalStorage();

export function newTraceId() {
  return 'tr_' + randomUUID().replace(/-/g, '').slice(0, 16);
}

const SENSITIVE_KEY =
  /^(authorization|cookie|x-mockbridge-session|x-mockbridge-internal-token|x-csrf-token|api[-_]?key|x-api-key|token|access[-_]?token|accessToken|refresh[-_]?token|refreshToken|secret|client[-_]?secret|app[-_]?secret|password|passwd|signature|keys)$/i;

export function sanitize(value, depth = 0) {
  if (depth > 6) return '[depth-limit]';
  if (Array.isArray(value)) {
    const list = value.slice(0, 20).map((item) => sanitize(item, depth + 1));
    if (value.length > 20) list.push(`… 还有 ${value.length - 20} 项`);
    return list;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : sanitize(child, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 4000) {
    return value.slice(0, 4000) + '…[truncated]';
  }
  return value;
}

export function compact(value, limit = 6000) {
  if (value === undefined) return undefined;
  const safe = sanitize(value);
  try {
    const text = JSON.stringify(safe);
    if (text === undefined) return String(value);
    if (text.length <= limit) return safe;
    return { _truncated: true, preview: text.slice(0, limit) + '…' };
  } catch {
    return String(value).slice(0, limit);
  }
}

export function safeHeaders(headers = {}) {
  const out = {};
  for (const [rawKey, rawValue] of Object.entries(headers || {}).slice(0, 100)) {
    const key = rawKey.toLowerCase();
    if (key === 'set-cookie') continue;
    if (SENSITIVE_KEY.test(key) || key === 'cookie') {
      out[key] = '[redacted]';
      continue;
    }
    out[key] = String(rawValue ?? '').slice(0, 2000);
  }
  return out;
}

export function getTraceId() {
  return traceContext.getStore()?.traceId || null;
}

export function recordScriptLog(level = 'info', message = '', data = undefined) {
  const store = traceContext.getStore();
  if (!store) return;
  const event = {
    level: ['debug', 'info', 'warn', 'error'].includes(level) ? level : 'info',
    message: String(message || ''),
    data: data === undefined ? undefined : compact(data, 4000),
    at: new Date().toISOString(),
  };
  store.scriptLogs.push(event);
}

function flushScriptLogs(store) {
  if (!store || store.flushed) return;
  store.flushed = true;
  for (const event of store.scriptLogs || []) {
    try {
      addLog({
        kind: 'script',
        level: event.level,
        source: 'script',
        traceId: store.traceId,
        apiId: store.req?.mockbridgeApiId || null,
        apiName: store.req?.mockbridgeApiName || null,
        message: event.message,
        data: event.data,
        at: event.at,
      });
    } catch (err) {
      console.error('[log] 写入脚本日志失败:', err.message);
    }
  }
  store.scriptLogs.length = 0;
}

/**
 * 捕获 res.json / res.send 的响应体，用于统一日志。
 */
export function captureResponse(res) {
  let captured;
  const originalJson = res.json.bind(res);
  res.json = (data) => {
    captured = data;
    return originalJson(data);
  };
  const originalSend = res.send.bind(res);
  res.send = (data) => {
    if (captured === undefined) captured = data;
    return originalSend(data);
  };
  return () => captured;
}

export function traceMiddleware() {
  return (req, res, next) => {
    const incoming = req.headers['x-trace-id'];
    req.traceId =
      typeof incoming === 'string' && /^[\w.-]{4,64}$/.test(incoming) ? incoming : newTraceId();
    res.setHeader('x-trace-id', req.traceId);
    const store = {
      traceId: req.traceId,
      req,
      startedAt: Date.now(),
      scriptLogs: [],
      flushed: false,
    };
    const flush = () => flushScriptLogs(store);
    res.once('finish', flush);
    res.once('close', flush);
    return traceContext.run(store, next);
  };
}

/**
 * 平台 / 网关统一请求日志。挂在路由前，响应完成后落库。
 */
export function requestLogger(kind, { skip } = {}) {
  return (req, res, next) => {
    if (req.method === 'OPTIONS' || (skip && skip(req))) return next();
    const started = Date.now();
    const readResponse = captureResponse(res);

    res.on('finish', () => {
      try {
        const path = `${req.baseUrl || ''}${req.path}` || req.originalUrl;
        const config = getPhase2Config();
        addLog({
          kind,
          traceId: req.traceId,
          method: req.method,
          path,
          status: res.statusCode,
          duration: Date.now() - started,
          subject: req.authSubject || null,
          request: {
            query: compact(req.query || {}),
            body: compact(req.body, config.logs.maxBodyBytes),
            headers: safeHeaders(req.headers),
          },
          response: {
            status: res.statusCode,
            headers: safeHeaders(res.getHeaders()),
            body: compact(readResponse(), config.logs.maxBodyBytes),
          },
          scriptLogs: compact(traceContext.getStore()?.scriptLogs || [], 8000),
        });
      } catch (err) {
        console.error('[log] 写入调用日志失败:', err.message);
      }
    });

    next();
  };
}

/**
 * MCP / Agent / 业务动作的详细调用日志。
 */
export function logCall(entry) {
  try {
    addLog({
      ...entry,
      request: compact(entry.request),
      response: compact(entry.response),
    });
  } catch (err) {
    console.error('[log] 写入调用日志失败:', err.message);
  }
}
