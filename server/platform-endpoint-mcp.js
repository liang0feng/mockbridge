import { ENDPOINTS, PLATFORM_API_BASE, platformEndpointId } from './platform-spec.js';
import { INTERNAL_AUTH_HEADER, INTERNAL_AUTH_TOKEN } from './internal-auth.js';
import { getTraceId } from './platform/logging/index.js';

const PORT = Number(process.env.MOCKBRIDGE_PORT) || 28790;
const API_BASE = `http://127.0.0.1:${PORT}${PLATFORM_API_BASE}`;

const GROUP_CODES = {
  API: 'api',
  'API 示例': 'api_example',
  连接器: 'connector',
  认证: 'auth',
  MCP: 'mcp',
  文档: 'docs',
  权限: 'access',
  技能: 'skill',
  日志: 'logs',
  工具: 'tool',
  会话: 'session',
  元信息: 'meta',
  脚本: 'script',
};

function slugPart(value, fallback = 'endpoint') {
  const slug = String(value || '')
    .toLowerCase()
    .replace(/\{([^}]+)\}/g, '$1')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || fallback;
}

function endpointToolName(endpoint) {
  const method = String(endpoint.method || 'GET').toLowerCase();
  const group = GROUP_CODES[endpoint.group] || slugPart(endpoint.group, 'module');
  const path = String(endpoint.path || '/')
    .split('?')[0]
    .split('/')
    .filter(Boolean)
    .map((part) => slugPart(part, 'root'))
    .join('_');
  return `platform_${group}_${method}_${path || 'root'}`.slice(0, 64);
}

function pathParamNames(endpoint) {
  return [...String(endpoint.path || '').matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
}

function endpointInputSchema(endpoint) {
  const properties = {};
  const required = pathParamNames(endpoint);
  for (const name of required) {
    properties[name] = { type: ['string', 'number'], description: `路径参数 ${name}` };
  }
  properties.pathParams = {
    type: 'object',
    additionalProperties: true,
    description: '路径参数对象；也可以直接把路径参数放在顶层',
  };
  if (['GET', 'HEAD', 'DELETE'].includes(String(endpoint.method).toUpperCase())) {
    properties.query = { type: 'object', additionalProperties: true, description: '查询参数' };
  } else {
    properties.body = { type: 'object', additionalProperties: true, description: 'JSON 请求体' };
    properties.query = { type: 'object', additionalProperties: true, description: '查询参数' };
  }
  return { type: 'object', properties, required };
}

export function listPlatformEndpointOptions() {
  return ENDPOINTS.map((endpoint) => ({
    ...endpoint,
    id: platformEndpointId(endpoint),
  }));
}

export function buildPlatformEndpointTools(platformEndpointIds = []) {
  const selected = new Set(Array.isArray(platformEndpointIds) ? platformEndpointIds : []);
  return listPlatformEndpointOptions()
    .filter((endpoint) => selected.has(endpoint.id))
    .map((endpoint) => ({
      name: endpointToolName(endpoint),
      description: endpoint.summary || `${endpoint.method} ${endpoint.path}`,
      inputSchema: endpointInputSchema(endpoint),
      method: endpoint.method,
      path: endpoint.path,
      type: 'platform',
      source: 'platform',
      kind: 'platform-endpoint',
      endpointId: endpoint.id,
      group: endpoint.group,
    }));
}

function endpointUrl(endpoint, args) {
  const pathOnly = String(endpoint.path || '/').split('?')[0];
  const pathParams = {
    ...(args.pathParams && typeof args.pathParams === 'object' ? args.pathParams : {}),
    ...args,
  };
  const resolvedPath = pathOnly.replace(/\{([^}]+)\}/g, (_, key) => {
    const value = pathParams[key];
    if (value === undefined || value === null || value === '') {
      throw new Error(`缺少路径参数: ${key}`);
    }
    return encodeURIComponent(String(value));
  });
  const url = new URL(API_BASE + resolvedPath);
  if (args.query && typeof args.query === 'object') {
    for (const [key, value] of Object.entries(args.query)) {
      if (value === undefined || value === null || value === '') continue;
      if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, String(item)));
      else url.searchParams.set(key, String(value));
    }
  }
  return url;
}

function endpointBody(endpoint, args) {
  if (['GET', 'HEAD'].includes(String(endpoint.method).toUpperCase())) return undefined;
  if (args.body !== undefined) return args.body;
  const reserved = new Set(['pathParams', 'query', 'body', ...pathParamNames(endpoint)]);
  const body = Object.fromEntries(Object.entries(args).filter(([key]) => !reserved.has(key)));
  return Object.keys(body).length ? body : undefined;
}

export async function executePlatformEndpoint(tool, args = {}) {
  const endpoint =
    listPlatformEndpointOptions().find((item) => item.id === tool.endpointId) ||
    listPlatformEndpointOptions().find(
      (item) => item.method === tool.method && item.path === tool.path
    );
  if (!endpoint) throw new Error('平台 API 端点不存在');
  const traceId = getTraceId();
  const method = String(endpoint.method || 'GET').toUpperCase();
  const body = endpointBody(endpoint, args);
  const res = await fetch(endpointUrl(endpoint, args), {
    method,
    headers: {
      'content-type': 'application/json',
      [INTERNAL_AUTH_HEADER]: INTERNAL_AUTH_TOKEN,
      ...(traceId ? { 'x-trace-id': traceId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return {
    status: res.status,
    ok: res.ok,
    body: data,
  };
}
