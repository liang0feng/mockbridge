import { all, find, insert, update, remove, uid } from '../../store.js';
import { getPhase2Config } from '../../base/config/phase2-config.js';
import { compact } from '../../platform/logging/logging.js';

const SENSITIVE_HEADER =
  /^(authorization|cookie|set-cookie|x-api-key|api-key|token|access-token|refresh-token|secret|x-signature|signature)$/i;

function error(message, status = 400, code = 'API_EXAMPLE_ERROR') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function exampleLimit() {
  return getPhase2Config().apiExamples.maxPerApi;
}

function placeholderForHeader(key) {
  const normalized = String(key || '').toLowerCase();
  if (normalized === 'authorization') return 'Bearer <YOUR_TOKEN>';
  if (normalized === 'x-api-key' || normalized === 'api-key') return '<YOUR_API_KEY>';
  return '<REDACTED>';
}

function safeHeaders(headers = {}) {
  const result = {};
  for (const [key, value] of Object.entries(headers || {})) {
    result[key] = SENSITIVE_HEADER.test(key) ? placeholderForHeader(key) : value;
  }
  return result;
}

function normalizeRequest(input = {}) {
  return {
    query: compact(input.query || {}),
    headers: safeHeaders(input.headers || {}),
    body: compact(input.body),
    pathParams: compact(input.pathParams || {}),
  };
}

function normalizeResponse(input = {}) {
  const headers = {};
  for (const [key, value] of Object.entries(input.headers || {})) {
    if (/^set-cookie$/i.test(key)) continue;
    headers[key] = value;
  }
  return {
    status: Number(input.status) || 200,
    headers: compact(headers),
    body: compact(input.body),
    duration: Number(input.duration) || 0,
    traceId: input.traceId || null,
  };
}

export function listApiExamples(apiId) {
  return all('apiExamples')
    .filter((example) => example.apiId === apiId)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export function getApiExample(apiId, id) {
  const example = find('apiExamples', id);
  if (!example || example.apiId !== apiId) {
    throw error('测试用例不存在', 404, 'API_EXAMPLE_NOT_FOUND');
  }
  return example;
}

export function saveApiExample(apiId, input = {}, actor = null) {
  const api = find('apis', apiId);
  if (!api) throw error('API 不存在', 404, 'API_NOT_FOUND');
  const existing = listApiExamples(apiId);
  if (existing.length >= exampleLimit()) {
    throw error(`每个 API 最多保存 ${exampleLimit()} 个测试用例`, 409, 'API_EXAMPLE_LIMIT');
  }
  const name = String(input.name || '').trim();
  if (!name) throw error('测试用例名称不能为空');
  const isDefault = Boolean(input.isDefault) || !existing.length;
  if (isDefault) {
    for (const example of existing) {
      if (example.isDefault) update('apiExamples', example.id, { isDefault: false });
    }
  }
  return insert('apiExamples', {
    id: uid('exm'),
    apiId,
    name,
    isDefault,
    request: normalizeRequest(input.request || {}),
    response: normalizeResponse(input.response || {}),
    createdBy: actor?.id || actor?.sub || 'MockBridge',
  });
}

export function updateApiExample(apiId, id, input = {}) {
  const example = getApiExample(apiId, id);
  if (input.isDefault) {
    for (const item of listApiExamples(apiId)) {
      if (item.id !== id && item.isDefault) update('apiExamples', item.id, { isDefault: false });
    }
  }
  const patch = {};
  if (input.name !== undefined) {
    const name = String(input.name).trim();
    if (!name) throw error('测试用例名称不能为空');
    patch.name = name;
  }
  if (input.isDefault !== undefined) patch.isDefault = Boolean(input.isDefault);
  if (input.request !== undefined) patch.request = normalizeRequest(input.request);
  if (input.response !== undefined) patch.response = normalizeResponse(input.response);
  return update('apiExamples', example.id, patch);
}

export function deleteApiExample(apiId, id) {
  const example = getApiExample(apiId, id);
  const wasDefault = example.isDefault;
  remove('apiExamples', example.id);
  if (wasDefault) {
    const next = listApiExamples(apiId)[0];
    if (next) update('apiExamples', next.id, { isDefault: true });
  }
  return true;
}

