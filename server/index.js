import { envInfo } from './env-bootstrap.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, find, getSettings } from './store.js';
import { gatewayRouter } from './gateway.js';
import { createAdminRouter } from './routes.js';
import { handleMcpHttp } from './mcp.js';
import { upstreamRouter } from './upstream.js';
import { traceMiddleware, requestLogger } from './platform/logging/index.js';
import {
  authRuntimeInfo,
  createOAuthRouter,
  handleWebviewCallback,
  requireCsrf,
  requireOAuth,
} from './platform/auth/index.js';
import { BASE_PATH, publicBaseUrl } from './base-path.js';
import { getPhase2Config } from './base/config/phase2-config.js';
import {
  currentVersion,
  docPreviewContent,
  docPublicShape,
  publicDocumentBySlug,
  sendDocumentVersion,
} from './modules/document/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.MOCKBRIDGE_PORT) || 28790;

const app = express();
app.disable('x-powered-by');

if (BASE_PATH) {
  app.use((req, res, next) => {
    if (req.url === BASE_PATH || req.url.startsWith(`${BASE_PATH}/`)) {
      req.url = req.url.slice(BASE_PATH.length) || '/';
    }
    next();
  });
}

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    req.headers['access-control-request-headers'] ||
      'Content-Type, Authorization, x-api-key, x-mcp-token, x-demo-token, x-app-key, x-signature, x-timestamp, x-trace-id, x-platform-api-version, x-csrf-token, mcp-session-id, mcp-protocol-version'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, x-mockbridge-ms, x-auth-subject, x-trace-id, x-platform-api-version');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(traceMiddleware());

app.get('/health', (req, res) => {
  res.json({ ok: true, name: 'MockBridge', uptime: Math.round(process.uptime()) });
});

app.use('/oauth', createOAuthRouter());

app.get('/', (req, res, next) => {
  if (!req.query.code && !req.query.error) return next();
  handleWebviewCallback(req, res).catch(next);
});

app.use('/gw', gatewayRouter);
app.use('/upstream', upstreamRouter);

app.post('/mcp/:slug', (req, res) => {
  handleMcpHttp(req, res, req.params.slug).catch((err) => {
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: err.message }, id: null });
    }
  });
});
app.all('/mcp/:slug', (req, res) => {
  handleMcpHttp(req, res, req.params.slug).catch((err) => {
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: err.message }, id: null });
    }
  });
});

const platformRouter = createAdminRouter();

const platformVersion = (req, res, next) => {
  const requested = req.headers['x-platform-api-version'];
  if (requested && !['v1', '1'].includes(String(requested).toLowerCase())) {
    return res.status(400).json({
      code: 'unsupported_version',
      message: `不支持的平台 API 版本: ${requested}`,
      supported: ['v1'],
    });
  }
  res.setHeader('X-Platform-Api-Version', 'v1');
  next();
};

app.use(
  '/platform/v1',
  platformVersion,
  requestLogger('platform', {
    skip: (req) => {
      const path = req.path;
      return (
        path.startsWith('/logs') ||
        path.startsWith('/traces') ||
        path === '/meta' ||
        path === '/stats'
      );
    },
  }),
  requireOAuth,
  requireCsrf,
  platformRouter
);

// 兼容别名：UI 已全部使用 /platform/v1，这里仅保留历史路径
app.use(
  '/admin',
  (req, res, next) => {
    res.setHeader('Deprecation', 'true');
    res.setHeader('Link', '</platform/v1>; rel="successor-version"');
    res.setHeader('X-Platform-Api-Version', 'v1');
    next();
  },
  requestLogger('platform', {
    skip: (req) => {
      const path = req.path;
      return (
        path.startsWith('/logs') ||
        path.startsWith('/traces') ||
        path === '/meta' ||
        path === '/stats'
      );
    },
  }),
  requireOAuth,
  requireCsrf,
  platformRouter
);

/* ------------------------------ public docs ----------------------------- */

app.get('/public/meta', (req, res) => {
  const settings = getSettings();
  res.json({
    siteName: settings.siteName || 'MockBridge',
    version: '1.0.0',
    docs: all('docs')
      .filter((d) => d.status === 'published' && !d.deletedAt)
      .map((d) => ({
        ...docPublicShape(d),
        title: d.title,
        slug: d.slug,
        summary: d.summary,
        publishedAt: d.publishedAt,
      })),
  });
});

app.get('/public/docs/:slug', (req, res) => {
  const doc = publicDocumentBySlug(req.params.slug);
  if (!doc) return res.status(404).json({ message: '文档不存在或未发布' });
  res.json({
    title: doc.title,
    slug: doc.slug,
    summary: doc.summary,
    format: doc.format,
    editMode: doc.editMode,
    allowPublicPreview: Boolean(doc.allowPublicPreview),
    content: docPreviewContent(doc),
    currentVersion: currentVersion(doc),
    publishedAt: doc.publishedAt,
    updatedAt: doc.updatedAt,
    siteName: getSettings().siteName || 'MockBridge',
  });
});

app.get('/public/docs/:slug/content', (req, res, next) => {
  const doc = publicDocumentBySlug(req.params.slug);
  if (!doc) return res.status(404).json({ message: '文档不存在或未发布' });
  if (!doc.allowPublicPreview) {
    return res.status(403).json({ code: 'PUBLIC_PREVIEW_DISABLED', message: '该文档未开启公开预览' });
  }
  const version = currentVersion(doc);
  if (!version || !version.storageKey) {
    return res.status(404).json({ code: 'DOC_VERSION_NOT_FOUND', message: '文档版本不存在' });
  }
  try {
    return sendDocumentVersion(res, version, { download: false });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------ static web ------------------------------ */

const dist = path.join(ROOT, 'web-dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/admin') ||
      req.path.startsWith('/platform/v1') ||
      req.path.startsWith('/gw') ||
      req.path.startsWith('/mcp') ||
      req.path.startsWith('/oauth') ||
      req.path.startsWith('/public') ||
      req.path.startsWith('/upstream')
    ) {
      return next();
    }
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.use((req, res) => {
  res.status(404).json({ message: `Not Found: ${req.method} ${req.path}` });
});

app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  if (res.headersSent) return next(err);
  const fileTooLarge = err.code === 'LIMIT_FILE_SIZE' || err.type === 'entity.too.large';
  const status = err.type === 'entity.parse.failed'
    ? 400
    : fileTooLarge
      ? 413
      : err.status || 500;
  res.status(status).json({
    code: fileTooLarge ? 'FILE_TOO_LARGE' : undefined,
    message: fileTooLarge ? '上传文件超过服务端大小限制' : err.message || '服务器内部错误',
  });
});

app.listen(PORT, () => {
  const settings = getSettings();
  const phase2 = getPhase2Config();
  console.log('');
  console.log('  ' + (settings.siteName || 'MockBridge') + ' 已启动');
  console.log('  ------------------------------------------');
  console.log(
    '  运行环境     : ' +
      envInfo.mode +
      (envInfo.files.length ? `（${envInfo.files.map((file) => path.basename(file)).join(', ')}）` : '')
  );
  console.log('  管理台 (dev) : http://localhost:5173');
  const auth = authRuntimeInfo();
  console.log(
    '  管理认证     : ' +
      (auth.mode === 'disabled'
        ? '已禁用（MOCKBRIDGE_AUTH_DISABLED=1）'
        : auth.configured
          ? '灵基 OAuth 2.0'
          : `OAuth 未配置，缺少 ${auth.missing.join(', ')}`)
  );
  if (auth.mode === 'oauth' && auth.webviewUsesDedicatedClient) {
    console.log(
      '  WebView OAuth: ' +
        (auth.webviewClientId || '(未配置 ID)') +
        (auth.webviewHasClientSecret ? ' · 独立客户端密钥已配置' : ' · 未配置独立密钥，按公共客户端尝试')
    );
  }
  if (auth.mode === 'oauth' && auth.configured) {
    console.log('  OAuth Client : ' + (auth.clientId || '(未配置)') + ' → ' + auth.redirectUri);
    if (auth.webviewUsesDedicatedClient) {
      console.log('  WebView Client: ' + (auth.webviewClientId || '(未配置)') + ' → ' + auth.webviewRedirectUri);
    } else {
      console.log('  WebView Client: 与浏览器登录共用 → ' + auth.webviewRedirectUri);
    }
  }
  console.log('  对外地址     : ' + publicBaseUrl() + '/');
  console.log('  API 网关     : ' + publicBaseUrl() + '/gw');
  console.log('  MCP 端点     : ' + publicBaseUrl() + '/mcp/<slug>');
  console.log('  健康检查     : ' + publicBaseUrl() + '/health');
  if (!all('users').length && !phase2.superAdminPhones.length) {
    console.warn(
      '[rbac] 当前用户库为空且未配置 MOCKBRIDGE_SUPER_ADMIN_PHONE，登录用户无法自动获得超级管理员权限。'
    );
  }
  console.log('');
});
