import { find } from './store.js';
import { executeMock } from './mock.js';
import { executeConnector } from './connector.js';

/**
 * 统一执行入口：根据 API 类型分发到 Mock 引擎或连接器引擎。
 * 认证由调用方（网关 / MCP）负责，这里不再执行认证。
 */
export async function executeApi(api, request = {}, opts = {}) {
  if (!api) {
    return { status: 404, body: { code: 404, message: 'API 不存在' }, ms: 0 };
  }
  if (api.enabled === false) {
    return { status: 503, body: { code: 503, message: 'API 已停用' }, ms: 0 };
  }
  if (api.type === 'connector') {
    const connector = find('connectors', api.connectorId);
    return executeConnector(connector, api, request, opts);
  }
  return executeMock(api, request, opts);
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