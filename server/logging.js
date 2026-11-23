import { randomUUID } from 'node:crypto';
import { addLog } from './store.js';

export function newTraceId() {
  return 'tr_' + randomUUID().replace(/-/g, '').slice(0, 16);
}

const SENSITIVE_KEY =
  /^(authorization|api[-_]?key|x-api-key|token|access[-_]?token|accessToken|refresh[-_]?token|refreshToken|secret|client[-_]?secret|app[-_]?secret|password|passwd|signature|keys)$/i;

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
  for (const key of [
    'content-type',
    'accept',
    'user-agent',
    'x-forwarded-for',
    'x-platform-api-version',
    'x-trace-id',
  ]) {
    if (headers[key] !== undefined) out[key] = String(headers[key]).slice(0, 300);
  }
  return out;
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
    next();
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
            body: compact(req.body),
            headers: safeHeaders(req.headers),
          },
          response: {
            status: res.statusCode,
            body: compact(readResponse()),
          },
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