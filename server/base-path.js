function normalizeBasePath(value) {
  let path = String(value || '').trim();
  if (!path || path === '/') return '';
  if (!path.startsWith('/')) path = `/${path}`;
  return path.replace(/\/+$/, '');
}

export const BASE_PATH = normalizeBasePath(process.env.MOCKBRIDGE_BASE_PATH);

export function withBasePath(path = '/') {
  const target = String(path || '/');
  if (!target.startsWith('/')) return target;
  if (BASE_PATH && (target === BASE_PATH || target.startsWith(`${BASE_PATH}/`))) return target;
  if (!BASE_PATH) return target;
  return target === '/' ? `${BASE_PATH}/` : `${BASE_PATH}${target}`;
}

export function cookiePath(path = '/') {
  return withBasePath(path);
}

export function publicBaseUrl() {
  const configured = String(process.env.MOCKBRIDGE_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const port = Number(process.env.MOCKBRIDGE_PORT) || 28790;
  return `http://localhost:${port}${BASE_PATH}`;
}
