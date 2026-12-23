import { appPath, PUBLIC_BASE_URL } from './base-path.js';
import { clearSessionToken, getSessionToken } from './session-token.js';

let csrfToken = '';
let unauthorizedHandler = null;

export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function setCsrfToken(token) {
  csrfToken = token || '';
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

async function request(path, { method = 'GET', body, headers } = {}) {
  const methodName = String(method || 'GET').toUpperCase();
  const requestHeaders = { ...(headers || {}) };
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isFormData && !requestHeaders['Content-Type']) {
    requestHeaders['Content-Type'] = 'application/json';
  }
  if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(methodName)) {
    requestHeaders['x-csrf-token'] = csrfToken;
  }
  const sessionToken = getSessionToken();
  if (sessionToken) requestHeaders['x-mockbridge-session'] = sessionToken;

  const res = await fetch(appPath(path), {
    method: methodName,
    credentials: 'same-origin',
    headers: requestHeaders,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const fallbackMessage =
      res.status === 413
        ? '上传文件超过网关限制，请检查 Nginx client_max_body_size 和文档大小配置'
        : `请求失败（HTTP ${res.status}）`;
    const message =
      (data && typeof data === 'object' && (data.message || data.error)) || fallbackMessage;
    const error = new ApiError(
      typeof message === 'string' ? message : JSON.stringify(message),
      res.status,
      data && typeof data === 'object' ? data.code : null,
      data
    );
    if (res.status === 401) {
      clearSessionToken();
      if (unauthorizedHandler) unauthorizedHandler(error);
    }
    throw error;
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  upload: (path, body) => request(path, { method: 'POST', body }),
  async blob(path) {
    const headers = {};
    const sessionToken = getSessionToken();
    if (sessionToken) headers['x-mockbridge-session'] = sessionToken;
    const res = await fetch(appPath(path), {
      method: 'GET',
      credentials: 'same-origin',
      headers,
    });
    if (!res.ok) {
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      throw new ApiError(
        data?.message || `文件读取失败（HTTP ${res.status}）`,
        res.status,
        data?.code || null,
        data
      );
    }
    return res.blob();
  },
};

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } finally {
      document.body.removeChild(ta);
    }
    return ok;
  }
}

export function parseJSONSafe(text, fallback = null) {
  if (text === undefined || text === null || String(text).trim() === '') return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function pretty(value) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function formatTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())}`;
}

export const METHOD_OPTIONS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'];
export const BASE_PLACEHOLDER = PUBLIC_BASE_URL;
