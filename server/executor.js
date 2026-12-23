import { find } from './store.js';
import { executeMock } from './mock.js';
import { executeConnector } from './connector.js';
import { executeScriptApi } from './script-api.js';
import { addLog } from './store.js';
import { compact } from './platform/logging/index.js';

/**
 * 统一执行入口：根据 API 类型分发到 Mock、连接器或在线脚本引擎。
 * 认证由调用方（网关 / MCP）负责，这里不再执行认证。
 */
export async function executeApi(api, request = {}, opts = {}) {
  const started = Date.now();
  if (opts.req && api?.id) {
    opts.req.mockbridgeApiId = api.id;
    opts.req.mockbridgeApiName = api.name;
  }
  let result;
  if (!api) {
    result = { status: 404, body: { code: 404, message: 'API 不存在' }, ms: 0 };
  } else if (api.enabled === false) {
    result = { status: 503, body: { code: 503, message: 'API 已停用' }, ms: 0 };
  } else if (api.type === 'connector') {
    const connector = find('connectors', api.connectorId);
    result = await executeConnector(connector, api, request, opts);
  } else if (api.type === 'script') {
    result = await executeScriptApi(api, request, opts);
  } else {
    result = await executeMock(api, request, opts);
  }
  if (opts.traceId && opts.logExecution !== false) {
    addLog({
      kind: 'api',
      entry: opts.entry || 'internal',
      stage: 'execute',
      traceId: opts.traceId,
      apiId: api?.id || null,
      apiName: api?.name || null,
      method: api?.method || request.method || null,
      path: api?.path || request.path || null,
      status: result.status,
      duration: result.ms ?? Date.now() - started,
      request: compact({
        query: request.query || {},
        body: request.body,
        headers: request.headers || {},
        pathParams: request.params || {},
      }),
      response: {
        status: result.status,
        headers: compact(result.headers || {}),
        body: compact(result.body),
        upstreamStatus: result.upstreamStatus,
      },
      scriptLogs: compact(result.logs || []),
      note: result.status >= 400 ? '执行返回错误状态' : null,
    });
  }
  return result;
}

export function matchApi(apis, method, requestPath) {
  const segments = String(requestPath).split('/').filter(Boolean);
  let best = null;
  let bestScore = -1;

  for (const api of apis) {
    if (api.enabled === false) continue;
    if (api.method !== 'ANY' && api.method !== method) continue;

    const target = String(api.path).split('/').filter(Boolean);
    if (target.length !== segments.length) continue;

    const params = {};
    let staticScore = 0;
    let matched = true;
    for (let i = 0; i < target.length; i++) {
      const seg = target[i];
      if (seg.startsWith(':')) {
        params[seg.slice(1)] = decodeURIComponent(segments[i]);
      } else if (/^\{[^}]+\}$/.test(seg)) {
        params[seg.slice(1, -1)] = decodeURIComponent(segments[i]);
      } else if (seg === segments[i]) {
        staticScore += 1;
      } else {
        matched = false;
        break;
      }
    }
    if (matched && staticScore > bestScore) {
      best = { api, params };
      bestScore = staticScore;
    }
  }
  return best;
}

export function extractPathParams(apiPath) {
  return String(apiPath)
    .split('/')
    .filter(Boolean)
    .filter((s) => s.startsWith(':') || /^\{[^}]+\}$/.test(s))
    .map((s) => (s.startsWith(':') ? s.slice(1) : s.slice(1, -1)));
}
