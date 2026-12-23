import { all, find, insert, update } from '../../store.js';
import { badRequest, notFound } from '../../common/errors.js';
import { assertValidScript } from '../ai/index.js';

export function normalizeApiPath(value) {
  let path = String(value || '').trim();
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/+$/, '');
  return path || '/';
}

function parseMaybeJSON(value, field) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      throw badRequest(`${field} 不是合法 JSON`);
    }
  }
  return value;
}

export function validateApiInput(input = {}, id = null) {
  const name = String(input.name || '').trim();
  if (!name) throw badRequest('接口名称不能为空');
  const method = String(input.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'].includes(method)) {
    throw badRequest('不支持的 HTTP 方法');
  }
  const path = normalizeApiPath(input.path);
  if (method === 'ANY' && path === '/') throw badRequest('根路径不能使用 ANY 方法');
  const duplicate = all('apis').find(
    (api) => api.id !== id && api.method === method && normalizeApiPath(api.path) === path
  );
  if (duplicate) {
    throw badRequest(`已存在同路径同方法的接口：${method} ${path}（${duplicate.name}）`);
  }

  const type = ['mock', 'connector', 'script'].includes(input.type) ? input.type : 'mock';
  const api = {
    name,
    description: String(input.description || ''),
    method,
    path,
    type,
    tags: Array.isArray(input.tags) ? input.tags.filter(Boolean).slice(0, 12) : [],
    enabled: input.enabled !== false,
    authPluginId: input.authPluginId || null,
    authConfig: parseMaybeJSON(input.authConfig || {}, '认证配置') || {},
    toolName: String(input.toolName || '').trim(),
    toolDescription: String(input.toolDescription || '').trim(),
    mcpInputSchema: input.mcpInputSchema
      ? parseMaybeJSON(input.mcpInputSchema, 'MCP 入参 Schema')
      : null,
    mock: null,
    script: null,
    connectorId: null,
    connectorConfig: parseMaybeJSON(input.connectorConfig || {}, '连接器配置') || {},
  };

  if (type === 'connector') {
    const connector = find('connectors', input.connectorId);
    if (!connector) throw badRequest('请选择一个有效的连接器');
    api.connectorId = connector.id;
  } else if (type === 'script') {
    const script = parseMaybeJSON(input.script || {}, '脚本配置') || {};
    const code = String(script.code || input.scriptCode || '');
    assertValidScript(code, 'script');
    api.script = {
      code,
      config: parseMaybeJSON(script.config || input.scriptConfig || {}, '脚本配置') || {},
      wrapper: script.wrapper === 'standard' ? 'standard' : 'raw',
      timeoutMs: Math.max(500, Math.min(Number(script.timeoutMs) || 8000, 30000)),
    };
  } else {
    const mock = input.mock || {};
    let dataset = parseMaybeJSON(mock.dataset, 'Mock 数据');
    if (dataset == null) dataset = [];
    if (!Array.isArray(dataset)) throw badRequest('Mock 数据集必须是 JSON 数组');
    if (dataset.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw badRequest('Mock 数据集的每一行都必须是 JSON 对象');
    }
    api.mock = {
      dataset,
      wrapper: mock.wrapper === 'standard' ? 'standard' : 'raw',
      delay: Math.max(0, Math.min(Number(mock.delay) || 0, 15000)),
      pagination: mock.pagination !== false,
      idField: String(mock.idField || 'id'),
      errorRate: Math.max(0, Math.min(Number(mock.errorRate) || 0, 100)),
    };
  }
  return api;
}

export function duplicateApiRecord(id) {
  const api = find('apis', id);
  if (!api) throw notFound('API 不存在');
  let suffix = 1;
  let path = api.path + '-copy';
  while (all('apis').some((item) => item.method === api.method && item.path === path)) {
    suffix += 1;
    path = api.path + '-copy-' + suffix;
  }
  return insert('apis', {
    ...api,
    id: undefined,
    name: api.name + ' 副本',
    path,
    toolName: api.toolName ? api.toolName + '_copy' : '',
    createdAt: undefined,
    updatedAt: undefined,
  });
}

export function clearApiReferences(apiId) {
  for (const server of all('mcpServers')) {
    if (Array.isArray(server.apiIds) && server.apiIds.includes(apiId)) {
      update('mcpServers', server.id, {
        apiIds: server.apiIds.filter((id) => id !== apiId),
      });
    }
  }
}
