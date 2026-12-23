import crypto from 'node:crypto';
import express from 'express';
import { getSettings } from '../../store.js';
import { cookiePath, withBasePath } from '../../base-path.js';
import { isInternalRequest } from '../../internal-auth.js';
import {
  currentUserAccess,
  isUserDisabled,
  provisionUserFromUserInfo,
} from '../security/index.js';

const SESSION_COOKIE = 'mockbridge_session';
const SESSION_HEADER = 'x-mockbridge-session';
const STATE_COOKIE = 'mockbridge_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_SESSION_TTL_SECONDS = 2 * 60 * 60;

const sessions = new Map();
const pendingStates = new Map();

class OAuthError extends Error {
  constructor(message, status = 502, detail = '') {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

function env(name, fallback = '') {
  return String(process.env[name] || fallback).trim();
}

function isAuthDisabled() {
  return env('MOCKBRIDGE_AUTH_DISABLED') === '1';
}

function cookieSecure() {
  const explicit = env('MOCKBRIDGE_COOKIE_SECURE');
  if (explicit === '1') return true;
  if (explicit === '0') return false;
  return process.env.NODE_ENV === 'production';
}

function cookieSameSite() {
  const value = env('MOCKBRIDGE_COOKIE_SAMESITE', 'lax').toLowerCase();
  if (value === 'none') return 'None';
  if (value === 'strict') return 'Strict';
  return 'Lax';
}

function sessionTtlSeconds() {
  const value = Number(env('MOCKBRIDGE_AUTH_SESSION_TTL', String(DEFAULT_SESSION_TTL_SECONDS)));
  if (!Number.isFinite(value)) return DEFAULT_SESSION_TTL_SECONDS;
  return Math.max(300, Math.min(24 * 60 * 60, Math.floor(value)));
}

function oauthConfig() {
  const baseUrl = env('LINGEE_OAUTH_BASE_URL', 'https://app.lingee.com/work').replace(/\/+$/, '');
  const clientId = env('LINGEE_CLIENT_ID');
  const clientSecret = env('LINGEE_CLIENT_SECRET');
  const configuredWebviewClientId = env('LINGEE_WEBVIEW_CLIENT_ID');
  const configuredWebviewClientSecret = env('LINGEE_WEBVIEW_CLIENT_SECRET');
  const webviewClientId = configuredWebviewClientId || clientId;
  const webviewClientSecret =
    webviewClientId === clientId
      ? configuredWebviewClientSecret || clientSecret
      : configuredWebviewClientSecret;
  const redirectUri = env('LINGEE_REDIRECT_URI');
  const webviewRedirectUri = env('LINGEE_WEBVIEW_REDIRECT_URI') || `${publicBaseUrl()}/`;
  const scope = env('LINGEE_SCOPES', 'openid profile');
  const responseMode = env('LINGEE_RESPONSE_MODE', 'query').toLowerCase();
  const missing = [];

  if (!clientId) missing.push('LINGEE_CLIENT_ID');
  if (!clientSecret) missing.push('LINGEE_CLIENT_SECRET');
  if (!redirectUri) missing.push('LINGEE_REDIRECT_URI');

  try {
    const parsed = new URL(baseUrl);
    if (!/^https?:$/.test(parsed.protocol)) missing.push('LINGEE_OAUTH_BASE_URL');
  } catch {
    missing.push('LINGEE_OAUTH_BASE_URL');
  }

  try {
    const parsed = new URL(redirectUri);
    if (!/^https?:$/.test(parsed.protocol)) missing.push('LINGEE_REDIRECT_URI');
  } catch {
    missing.push('LINGEE_REDIRECT_URI');
  }

  return {
    baseUrl,
    clientId,
    clientSecret,
    webviewClientId,
    webviewClientSecret,
    webviewUsesDedicatedClient: Boolean(webviewClientId && webviewClientId !== clientId),
    redirectUri,
    webviewRedirectUri,
    scope,
    responseMode,
    configured: missing.length === 0,
    missing: [...new Set(missing)],
  };
}

function siteName() {
  try {
    return getSettings().siteName || 'MockBridge';
  } catch {
    return 'MockBridge';
  }
}

function parseCookies(req) {
  const result = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      result[key] = part.slice(idx + 1).trim();
    }
  }
  return result;
}

function sessionIdFromRequest(req) {
  const header = req.headers[SESSION_HEADER];
  if (typeof header === 'string' && header.trim()) return header.trim();
  return parseCookies(req)[SESSION_COOKIE] || '';
}

function cookieBase(maxAgeSeconds, path = cookiePath('/')) {
  const sameSite = cookieSameSite();
  const secure = cookieSecure() || sameSite === 'None';
  const parts = [
    `Path=${path}`,
    'HttpOnly',
    `SameSite=${sameSite}`,
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) parts.push('Secure');
  return parts;
}

function sessionCookie(sessionId, maxAgeSeconds) {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(sessionId)}`,
    ...cookieBase(maxAgeSeconds),
  ].join('; ');
}

function stateCookie(state) {
  return [
    `${STATE_COOKIE}=${encodeURIComponent(state)}`,
    ...cookieBase(STATE_TTL_MS / 1000, cookiePath('/oauth/callback')),
  ].join('; ');
}

function clearCookie(name, path = cookiePath('/')) {
  return [`${name}=`, ...cookieBase(0, path), 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'].join('; ');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function safeReturnTo(value, fallback = '/') {
  const target = String(value || '').trim();
  if (!target.startsWith('/') || target.startsWith('//')) return fallback;
  if (target.includes('\\') || /[\r\n]/.test(target)) return fallback;
  if (target.startsWith('/oauth/')) return fallback;
  return target.slice(0, 2000);
}

function sweepExpired() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(id);
  }
  for (const [state, pending] of pendingStates) {
    if (pending.expiresAt <= now) pendingStates.delete(state);
  }
}

function getSession(req) {
  if (isAuthDisabled()) {
    return {
      id: 'auth-disabled',
      user: {
        id: 'local-dev-user',
        sub: 'local-dev-user',
        username: 'local',
        displayName: '本地开发用户',
        tenantId: '',
        roleIds: ['role_super_admin'],
      },
      csrfToken: '',
      authDisabled: true,
      createdAt: Date.now(),
      expiresAt: null,
    };
  }

  sweepExpired();
  const id = sessionIdFromRequest(req);
  if (!id) return null;
  const session = sessions.get(id);
  if (!session || session.expiresAt <= Date.now()) {
    if (session) sessions.delete(id);
    return null;
  }
  return session;
}

function publicSession(req, session) {
  const access = currentUserAccess(session.user);
  return {
    authenticated: true,
    authDisabled: Boolean(session.authDisabled),
    configured: true,
    siteName: siteName(),
    user: {
      ...session.user,
      roles: access.roles,
      permissions: access.permissions,
    },
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt ? new Date(session.expiresAt).toISOString() : null,
  };
}

function createSession(user, expiresInSeconds) {
  const now = Date.now();
  const configuredTtl = sessionTtlSeconds() * 1000;
  const providerTtl = Number(expiresInSeconds) > 0 ? Number(expiresInSeconds) * 1000 : configuredTtl;
  const id = randomToken();
  const session = {
    id,
    user,
    csrfToken: randomToken(24),
    authDisabled: false,
    createdAt: now,
    expiresAt: now + Math.min(configuredTtl, providerTtl),
  };
  sessions.set(id, session);
  return session;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJsonResponse(response, stage) {
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok || (data && data.error)) {
    const message =
      (data && (data.error_description || data.message)) ||
      `${stage}失败（HTTP ${response.status}）`;
    throw new OAuthError(message, response.status === 401 ? 401 : 502, data?.error || '');
  }
  if (!data || typeof data !== 'object') {
    throw new OAuthError(`${stage}返回了无法解析的数据`);
  }
  return data;
}

async function exchangeAuthorizationCode(config, code, redirectUri = config.redirectUri) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: config.clientId,
  });
  if (config.clientSecret) body.set('client_secret', config.clientSecret);

  let response;
  try {
    response = await fetch(`${config.baseUrl}/oauth2/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    throw new OAuthError('无法连接灵基令牌端点，请稍后重试', 502, err.name);
  }

  const data = await readJsonResponse(response, '令牌交换');
  if (!data.access_token || !/^bearer$/i.test(String(data.token_type || ''))) {
    throw new OAuthError('令牌响应缺少有效的 access_token 或 token_type');
  }
  return data;
}

async function createSessionFromCode(config, code, redirectUri) {
  const token = await exchangeAuthorizationCode(config, code, redirectUri);
  const userInfo = await fetchUserInfo(config, token.access_token);
  const user = provisionUserFromUserInfo(userInfo, token);
  return createSession({ ...user, sub: user.subject }, token.expires_in);
}

async function fetchUserInfo(config, accessToken) {
  let response;
  try {
    response = await fetch(`${config.baseUrl}/oauth2/userinfo`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    throw new OAuthError('无法连接灵基用户信息端点，请稍后重试', 502, err.name);
  }

  const data = await readJsonResponse(response, '用户信息获取');
  if (!data.sub) throw new OAuthError('用户信息缺少稳定用户标识 sub');
  return data;
}

function redirectToLoginError(res, returnTo, error, message) {
  const params = new URLSearchParams();
  params.set('returnTo', safeReturnTo(returnTo));
  params.set('error', String(error || 'oauth_error'));
  if (message) params.set('error_description', String(message).slice(0, 500));
  res.redirect(withBasePath(`/login.html?${params.toString()}`));
}

function redirectToStaticLoginError(res, error, message) {
  return redirectToLoginError(res, '/', error, message);
}

function redirectWithSessionFragment(res, session, target) {
  const path = withBasePath(target || '/');
  return res.redirect(`${path}#bridge_session=${encodeURIComponent(session.id)}`);
}

function oauthHeaders(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
}

export function requireOAuth(req, res, next) {
  if (isInternalRequest(req)) {
    req.internalAuth = true;
    req.authSubject = 'internal:platform';
    return next();
  }

  if (isAuthDisabled()) {
    const session = getSession(req);
    req.authSession = session;
    req.authSubject = session.user.sub;
    return next();
  }

  const config = oauthConfig();
  if (!config.configured) {
    return res.status(503).json({
      code: 'OAUTH_NOT_CONFIGURED',
      message: '管理台认证尚未配置',
      missing: config.missing,
    });
  }

  const session = getSession(req);
  if (!session) {
    return res.status(401).json({
      code: 'UNAUTHENTICATED',
      message: '登录状态已失效，请重新登录',
      loginUrl: withBasePath('/oauth/login'),
    });
  }
  if (isUserDisabled(session.user)) {
    sessions.delete(session.id);
    return res.status(403).json({
      code: 'USER_DISABLED',
      message: '当前用户已被停用',
    });
  }

  req.authSession = session;
  req.authSubject = session.user.sub;
  next();
}

export function requireCsrf(req, res, next) {
  if (isInternalRequest(req)) return next();
  if (isAuthDisabled() || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const session = req.authSession || getSession(req);
  if (!session) {
    return res.status(401).json({
      code: 'UNAUTHENTICATED',
      message: '登录状态已失效，请重新登录',
    });
  }
  const supplied = req.headers['x-csrf-token'];
  if (!safeEqual(supplied, session.csrfToken)) {
    return res.status(403).json({
      code: 'INVALID_CSRF_TOKEN',
      message: '请求校验失败，请刷新页面后重试',
    });
  }
  next();
}

export function createOAuthRouter() {
  const router = express.Router();
  router.use(oauthHeaders);

  router.get('/session', (req, res) => {
    const config = oauthConfig();
    const session = getSession(req);
    if (session) return res.json(publicSession(req, session));
    res.json({
      authenticated: false,
      authDisabled: isAuthDisabled(),
      configured: config.configured,
      missingConfig: config.missing,
      siteName: siteName(),
      user: null,
      csrfToken: null,
      expiresAt: null,
    });
  });

  router.get('/login', (req, res) => {
    const returnTo = safeReturnTo(req.query.returnTo);
    if (isAuthDisabled()) return res.redirect(withBasePath(returnTo));

    const config = oauthConfig();
    if (!config.configured) {
      return redirectToLoginError(
        res,
        returnTo,
        'oauth_not_configured',
        `缺少配置：${config.missing.join(', ')}`
      );
    }

    sweepExpired();
    const state = randomToken();
    pendingStates.set(state, {
      returnTo,
      expiresAt: Date.now() + STATE_TTL_MS,
    });

    const authorize = new URL(`${config.baseUrl}/oauth2/authorize`);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('client_id', config.clientId);
    authorize.searchParams.set('redirect_uri', config.redirectUri);
    authorize.searchParams.set('state', state);
    if (config.scope) authorize.searchParams.set('scope', config.scope);
    if (config.responseMode) authorize.searchParams.set('response_mode', config.responseMode);

    res.append('Set-Cookie', stateCookie(state));
    res.redirect(authorize.toString());
  });

  router.get('/callback', async (req, res) => {
    const config = oauthConfig();
    if (!config.configured) {
      return redirectToLoginError(res, '/', 'oauth_not_configured', `缺少配置：${config.missing.join(', ')}`);
    }

    const state = String(req.query.state || '');
    const pending = pendingStates.get(state);
    const cookieState = parseCookies(req)[STATE_COOKIE];
    res.append('Set-Cookie', clearCookie(STATE_COOKIE, cookiePath('/oauth/callback')));

    if (!pending || pending.expiresAt <= Date.now() || !safeEqual(state, cookieState)) {
      if (pending) pendingStates.delete(state);
      return redirectToLoginError(res, '/', 'invalid_state', '登录请求已失效，请重新发起登录');
    }
    pendingStates.delete(state);

    if (req.query.error) {
      return redirectToLoginError(
        res,
        pending.returnTo,
        req.query.error,
        req.query.error_description || '灵基账号授权未完成'
      );
    }

    const code = String(req.query.code || '');
    if (!code) {
      return redirectToLoginError(res, pending.returnTo, 'missing_code', '授权回调缺少 code');
    }

    try {
      const session = await createSessionFromCode(config, code, config.redirectUri);
      const maxAge = Math.max(1, Math.floor((session.expiresAt - Date.now()) / 1000));
      res.append('Set-Cookie', sessionCookie(session.id, maxAge));
      return redirectWithSessionFragment(res, session, pending.returnTo);
    } catch (err) {
      const message = err instanceof OAuthError ? err.message : '登录处理失败，请稍后重试';
      console.warn('[oauth] callback failed:', err instanceof OAuthError ? err.detail || err.message : err.message);
      return redirectToLoginError(res, pending.returnTo, 'oauth_failed', message);
    }
  });

  router.post('/logout', requireCsrf, (req, res) => {
    const id = sessionIdFromRequest(req);
    if (id) sessions.delete(id);
    res.append('Set-Cookie', clearCookie(SESSION_COOKIE));
    res.json({ ok: true });
  });

  return router;
}

export async function handleWebviewCallback(req, res) {
  const config = oauthConfig();
  if (!config.configured) {
    return redirectToStaticLoginError(
      res,
      'oauth_not_configured',
      `缺少配置：${config.missing.join(', ')}`
    );
  }

  if (req.query.error) {
    return redirectToStaticLoginError(
      res,
      req.query.error,
      req.query.error_description || '灵基账号授权未完成'
    );
  }

  const code = String(req.query.code || '');
  if (!code) return false;

  const existing = getSession(req);
  if (existing) {
    return redirectWithSessionFragment(res, existing, '/');
  }

  try {
    const webviewConfig = {
      ...config,
      clientId: config.webviewClientId,
      clientSecret: config.webviewClientSecret,
      redirectUri: config.webviewRedirectUri,
    };
    const session = await createSessionFromCode(webviewConfig, code, config.webviewRedirectUri);
    const maxAge = Math.max(1, Math.floor((session.expiresAt - Date.now()) / 1000));
    res.append('Set-Cookie', sessionCookie(session.id, maxAge));
    return redirectWithSessionFragment(res, session, '/');
  } catch (err) {
    const providerMessage = err instanceof OAuthError ? err.message : '登录处理失败，请稍后重试';
    const mismatch = /client mismatch|invalid_client/i.test(
      `${providerMessage} ${err instanceof OAuthError ? err.detail || '' : ''}`
    );
    const message =
      mismatch && config.webviewUsesDedicatedClient && !config.webviewClientSecret
        ? `${providerMessage}。WebView 授权使用了独立 OAuth 客户端，请配置 LINGEE_WEBVIEW_CLIENT_SECRET，或确认该客户端为公共客户端。`
        : mismatch && config.webviewClientId !== config.clientId
          ? `${providerMessage}。请确认 LINGEE_WEBVIEW_CLIENT_ID / LINGEE_WEBVIEW_CLIENT_SECRET 与灵基宿主授权使用的客户端一致。`
          : mismatch
            ? `${providerMessage}。根路径回跳必须使用灵基宿主授权的 OAuth 客户端兑换 code，请配置 LINGEE_WEBVIEW_CLIENT_ID / LINGEE_WEBVIEW_CLIENT_SECRET。`
            : providerMessage;
    console.warn('[oauth] webview callback failed:', {
      error: providerMessage,
      webviewClientId: config.webviewClientId || null,
      dedicatedClient: config.webviewUsesDedicatedClient,
      hasClientSecret: Boolean(config.webviewClientSecret),
    });
    return redirectToStaticLoginError(res, 'oauth_failed', message);
  }
}

export function authRuntimeInfo() {
  if (isAuthDisabled()) {
    return { mode: 'disabled', configured: true, missing: [], siteName: siteName() };
  }
  const config = oauthConfig();
  return {
    mode: 'oauth',
    configured: config.configured,
    missing: config.missing,
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    webviewClientId: config.webviewClientId,
    webviewRedirectUri: config.webviewRedirectUri,
    webviewUsesDedicatedClient: config.webviewUsesDedicatedClient,
    webviewHasClientSecret: Boolean(config.webviewClientSecret),
    siteName: siteName(),
  };
}
