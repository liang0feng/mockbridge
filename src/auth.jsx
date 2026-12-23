import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Spin } from 'antd';
import { api, setCsrfToken, setUnauthorizedHandler } from './api.js';
import { appPath, stripBasePath } from './base-path.js';
import { clearSessionToken } from './session-token.js';

const INITIAL_STATE = {
  loading: true,
  authenticated: false,
  authDisabled: false,
  configured: true,
  missingConfig: [],
  siteName: 'MockBridge',
  user: null,
  expiresAt: null,
  error: null,
  loggingOut: false,
};

const AuthContext = createContext(null);

export function normalizeReturnTo(value, fallback = '/') {
  const target = String(value || '').trim();
  if (!target.startsWith('/') || target.startsWith('//')) return fallback;
  if (target.includes('\\') || /[\r\n]/.test(target)) return fallback;
  if (target.startsWith('/oauth/')) return fallback;
  return target;
}

function currentLocation() {
  return `${stripBasePath(window.location.pathname)}${window.location.search}${window.location.hash}`;
}

function returnToForLogin() {
  if (stripBasePath(window.location.pathname) === '/login') {
    const params = new URLSearchParams(window.location.search);
    return normalizeReturnTo(stripBasePath(params.get('returnTo')));
  }
  return normalizeReturnTo(currentLocation());
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(INITIAL_STATE);

  const loadSession = useCallback(async () => {
    setAuth((current) => ({ ...current, loading: true, error: null }));
    try {
      const data = await api.get('/oauth/session');
      setCsrfToken(data.csrfToken);
      setAuth({
        loading: false,
        authenticated: Boolean(data.authenticated),
        authDisabled: Boolean(data.authDisabled),
        configured: data.configured !== false,
        missingConfig: Array.isArray(data.missingConfig) ? data.missingConfig : [],
        siteName: data.siteName || 'MockBridge',
        user: data.user || null,
        expiresAt: data.expiresAt || null,
        error: null,
        loggingOut: false,
      });
    } catch (err) {
      setCsrfToken('');
      setAuth((current) => ({
        ...current,
        loading: false,
        authenticated: false,
        user: null,
        error: err.message || '无法检查登录状态',
      }));
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCsrfToken('');
      setAuth((current) => ({
        ...current,
        loading: false,
        authenticated: false,
        user: null,
        error: '登录状态已失效，请重新登录',
      }));
    });
    loadSession().catch(() => {});
    return () => setUnauthorizedHandler(null);
  }, [loadSession]);

  const login = useCallback((options = {}) => {
    const returnTo = normalizeReturnTo(options.returnTo || returnToForLogin());
    window.location.assign(appPath(`/oauth/login?returnTo=${encodeURIComponent(returnTo)}`));
  }, []);

  const logout = useCallback(async () => {
    setAuth((current) => ({ ...current, loggingOut: true, error: null }));
    try {
      await api.post('/oauth/logout');
    } catch {
      // 本地会话清理是最终目标；即使服务端会话已失效也继续回登录页。
    } finally {
      setCsrfToken('');
      clearSessionToken();
      setAuth((current) => ({
        ...current,
        authenticated: false,
        user: null,
        loggingOut: false,
      }));
      window.location.assign(appPath('/login'));
    }
  }, []);

  const value = useMemo(
    () => ({
      ...auth,
      hasPermission: (code) => {
        const permissions = auth.user?.permissions || [];
        return permissions.includes('*') || permissions.includes(code);
      },
      login,
      logout,
      reload: loadSession,
      returnTo: returnToForLogin(),
    }),
    [auth, loadSession, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function AuthLoading() {
  return (
    <div className="auth-loading">
      <div className="auth-loading-mark">
        <span />
        <span />
      </div>
      <Spin />
      <div>正在检查登录状态…</div>
    </div>
  );
}
