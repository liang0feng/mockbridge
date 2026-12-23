#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const providerPort = 8901;
const appPort = 8902;
const baseUrl = `http://127.0.0.1:${appPort}`;
const appBase = `${baseUrl}/mockbridge`;
const providerBase = `http://127.0.0.1:${providerPort}`;
const oauthBase = `${providerBase}/work`;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [];

function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) process.exitCode = 1;
}

function cookieValue(setCookie) {
  return String(setCookie || '').split(';')[0];
}

function sessionTokenFromLocation(location) {
  const parsed = new URL(String(location || '/'), baseUrl);
  return new URLSearchParams(parsed.hash.replace(/^#/, '')).get('bridge_session') || '';
}

function getCookies(response) {
  if (typeof response.headers.getSetCookie === 'function') return response.headers.getSetCookie();
  const raw = response.headers.get('set-cookie');
  return raw ? [raw] : [];
}

async function readJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function waitForHealth(attempts = 50) {
  for (let index = 0; index < attempts; index += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // 服务仍在启动。
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('MockBridge 未在预期时间内启动');
}

const provider = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/work/oauth2/token') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const params = new URLSearchParams(body);
      const browserGrant =
        params.get('grant_type') !== 'authorization_code' ||
        params.get('code') !== 'test-code' ||
        params.get('client_id') !== 'test-client' ||
        params.get('client_secret') !== 'test-secret' ||
        params.get('redirect_uri') !== `${appBase}/oauth/callback`;
      const webviewGrant =
        params.get('grant_type') !== 'authorization_code' ||
        params.get('code') !== 'webview-code' ||
        params.get('client_id') !== 'webview-client' ||
        params.get('client_secret') !== 'webview-secret' ||
        params.get('redirect_uri') !== `${appBase}/`;
      if (browserGrant && webviewGrant) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'invalid test grant' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          access_token: 'test-access-token',
          token_type: 'Bearer',
          expires_in: 3600,
          tenant_id: 'tenant-test',
        })
      );
    });
    return;
  }

  if (req.method === 'GET' && req.url === '/work/oauth2/userinfo') {
    if (req.headers.authorization !== 'Bearer test-access-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_token' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        sub: 'user-test-001',
        username: 'tester',
        display_name: '测试用户',
        tenant_id: 'tenant-test',
      })
    );
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not_found' }));
});

let child;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockbridge-oauth-check-'));

try {
  await listen(provider, providerPort);
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MOCKBRIDGE_PORT: String(appPort),
      MOCKBRIDGE_DATA_DIR: dataDir,
      MOCKBRIDGE_BASE_PATH: '/mockbridge',
      MOCKBRIDGE_PUBLIC_BASE_URL: appBase,
      MOCKBRIDGE_AUTH_DISABLED: '0',
      LINGEE_OAUTH_BASE_URL: oauthBase,
      LINGEE_CLIENT_ID: 'test-client',
      LINGEE_CLIENT_SECRET: 'test-secret',
      LINGEE_REDIRECT_URI: `${appBase}/oauth/callback`,
      LINGEE_WEBVIEW_CLIENT_ID: 'webview-client',
      LINGEE_WEBVIEW_CLIENT_SECRET: 'webview-secret',
      LINGEE_WEBVIEW_REDIRECT_URI: `${appBase}/`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverOutput = '';
  child.stdout.on('data', (chunk) => {
    serverOutput += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    serverOutput += chunk.toString();
  });

  await waitForHealth();

  const unauth = await fetch(`${baseUrl}/platform/v1/meta`);
  check('未登录访问管理 API 返回 401', unauth.status === 401, `status=${unauth.status}`);

  const login = await fetch(`${appBase}/oauth/login?returnTo=%2Fapis%3Fview%3Dall`, {
    redirect: 'manual',
  });
  const loginCookies = getCookies(login);
  const authorizeLocation = login.headers.get('location') || '';
  const authorizeUrl = new URL(authorizeLocation);
  const state = authorizeUrl.searchParams.get('state');
  check('登录入口跳转授权端点', login.status === 302 && authorizeUrl.pathname === '/work/oauth2/authorize');
  check('授权请求携带 state 与 redirect_uri', Boolean(state) && authorizeUrl.searchParams.get('redirect_uri') === `${appBase}/oauth/callback`);
  check('登录入口设置短期 state Cookie', loginCookies.some((item) => item.startsWith('mockbridge_oauth_state=')));

  const stateCookie = cookieValue(loginCookies.find((item) => item.startsWith('mockbridge_oauth_state=')));
  const callback = await fetch(`${appBase}/oauth/callback?code=test-code&state=${encodeURIComponent(state)}`, {
    redirect: 'manual',
    headers: { Cookie: stateCookie },
  });
  const callbackCookies = getCookies(callback);
  const sessionCookie = cookieValue(callbackCookies.find((item) => item.startsWith('mockbridge_session=')));
  const browserLocation = new URL(callback.headers.get('location') || '/', baseUrl);
  const browserSessionToken = sessionTokenFromLocation(callback.headers.get('location'));
  check(
    '授权回调回到原管理路径',
    callback.status === 302 &&
      browserLocation.pathname === '/mockbridge/apis' &&
      browserLocation.searchParams.get('view') === 'all' &&
      Boolean(browserSessionToken)
  );
  check('授权成功建立 HttpOnly 会话', Boolean(sessionCookie) && callbackCookies.some((item) => item.includes('HttpOnly')));

  const sessionResponse = await fetch(`${appBase}/oauth/session`, {
    headers: { 'x-mockbridge-session': browserSessionToken },
  });
  const session = await readJson(sessionResponse);
  check('会话接口返回用户身份', session.authenticated === true && session.user?.sub === 'user-test-001');
  check('会话接口返回 CSRF Token', typeof session.csrfToken === 'string' && session.csrfToken.length > 10);

  const platform = await fetch(`${baseUrl}/platform/v1/meta`, {
    headers: { 'x-mockbridge-session': browserSessionToken },
  });
  check('登录后可访问管理 API', platform.status === 200, `status=${platform.status}`);

  const webviewCallback = await fetch(`${appBase}/?code=webview-code&state=webview-state`, {
    redirect: 'manual',
  });
  const webviewCookies = getCookies(webviewCallback);
  const webviewSessionCookie = cookieValue(
    webviewCookies.find((item) => item.startsWith('mockbridge_session='))
  );
  const webviewLocation = new URL(webviewCallback.headers.get('location') || '/', baseUrl);
  const webviewSessionToken = sessionTokenFromLocation(webviewCallback.headers.get('location'));
  check(
    'WebView 根路径回跳使用独立客户端并进入概览',
    webviewCallback.status === 302 &&
      webviewLocation.pathname === '/mockbridge/' &&
      Boolean(webviewSessionToken)
  );

  const webviewSessionResponse = await fetch(`${appBase}/oauth/session`, {
    headers: { 'x-mockbridge-session': webviewSessionToken },
  });
  const webviewSession = await readJson(webviewSessionResponse);
  check(
    'WebView 回跳建立独立用户会话',
    webviewSession.authenticated === true && webviewSession.user?.sub === 'user-test-001'
  );

  const noCsrf = await fetch(`${baseUrl}/platform/v1/apis`, {
    method: 'POST',
    headers: { 'x-mockbridge-session': browserSessionToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'csrf-check' }),
  });
  check('管理写接口拒绝缺少 CSRF Token 的请求', noCsrf.status === 403, `status=${noCsrf.status}`);

  const gateway = await fetch(`${baseUrl}/gw/users`);
  check('API 网关继续走原认证插件', gateway.status === 401, `status=${gateway.status}`);

  const logout = await fetch(`${appBase}/oauth/logout`, {
    method: 'POST',
    headers: {
      'x-mockbridge-session': browserSessionToken,
      'x-csrf-token': session.csrfToken,
    },
  });
  check('退出登录成功', logout.status === 200, `status=${logout.status}`);

  const afterLogout = await fetch(`${appBase}/oauth/session`, {
    headers: { 'x-mockbridge-session': browserSessionToken },
  });
  const afterLogoutData = await readJson(afterLogout);
  check('退出后服务端会话失效', afterLogoutData.authenticated === false);

  check(
    '服务端未输出密钥或令牌',
    !serverOutput.includes('test-secret') &&
      !serverOutput.includes('webview-secret') &&
      !serverOutput.includes('test-access-token')
  );
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  if (child && !child.killed) {
    child.kill();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await close(provider);
  fs.rmSync(dataDir, { recursive: true, force: true });
}

const passed = checks.filter((item) => item.ok).length;
console.log(`\n${passed}/${checks.length} checks passed`);
