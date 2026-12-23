function normalizeBasePath(value) {
  let path = String(value || '/').trim();
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/+$/, '');
  return path === '' ? '' : path;
}

export const BASE_PATH = normalizeBasePath(import.meta.env.BASE_URL);
export const PUBLIC_BASE_URL = `${window.location.origin}${BASE_PATH}`;

export function appPath(path = '/') {
  const target = String(path || '/');
  if (!target.startsWith('/')) return target;
  if (BASE_PATH && (target === BASE_PATH || target.startsWith(`${BASE_PATH}/`))) return target;
  if (!BASE_PATH) return target;
  return target === '/' ? `${BASE_PATH}/` : `${BASE_PATH}${target}`;
}

export function stripBasePath(pathname = '/') {
  const target = String(pathname || '/');
  if (!BASE_PATH) return target;
  if (target === BASE_PATH) return '/';
  if (target.startsWith(`${BASE_PATH}/`)) return target.slice(BASE_PATH.length) || '/';
  return target;
}
