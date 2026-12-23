const STORAGE_KEY = 'mockbridge_session_token';
let memoryToken = '';

function readStoredToken() {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionToken(token) {
  memoryToken = String(token || '').trim();
  try {
    if (memoryToken) window.sessionStorage.setItem(STORAGE_KEY, memoryToken);
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* Third-party storage may be unavailable; keep the in-memory token. */
  }
}

export function getSessionToken() {
  return memoryToken || readStoredToken();
}

export function clearSessionToken() {
  setSessionToken('');
}

export function consumeSessionTokenFromLocation() {
  const params = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
  const token = params.get('bridge_session');
  if (!token) return getSessionToken();

  setSessionToken(token);
  let stored = false;
  try {
    stored = window.sessionStorage.getItem(STORAGE_KEY) === token;
  } catch {
    stored = false;
  }
  if (stored) {
    const clean = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', clean);
  }
  return token;
}
