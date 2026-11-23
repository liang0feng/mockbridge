import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, find, getSettings } from './store.js';
import { gatewayRouter } from './gateway.js';
import { createAdminRouter } from './routes.js';
import { handleMcpHttp } from './mcp.js';
import { upstreamRouter } from './upstream.js';
import { traceMiddleware, requestLogger } from './logging.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.MOCKBRIDGE_PORT) || 8790;

const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    req.headers['access-control-request-headers'] ||
      'Content-Type, Authorization, x-api-key, x-mcp-token, x-demo-token, x-app-key, x-signature, x-timestamp, x-trace-id, x-platform-api-version, mcp-session-id, mcp-protocol-version'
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
  platformRouter
);

/* ------------------------------ public docs ----------------------------- */

app.get('/public/meta', (req, res) => {
  const settings = getSettings();
  res.json({
    siteName: settings.siteName || 'MockBridge',
    version: '1.0.0',
    docs: all('docs')
      .filter((d) => d.status === 'published')
      .map((d) => ({ title: d.title, slug: d.slug, summary: d.summary, publishedAt: d.publishedAt })),
  });
});

app.get('/public/docs/:slug', (req, res) => {
  const doc = all('docs').find((d) => d.slug === req.params.slug && d.status === 'published');
  if (!doc) return res.status(404).json({ message: '文档不存在或未发布' });
  res.json({
    title: doc.title,
    slug: doc.slug,
    summary: doc.summary,
    content: doc.content,
    publishedAt: doc.publishedAt,
    updatedAt: doc.updatedAt,
    siteName: getSettings().siteName || 'MockBridge',
  });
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
  const status = err.type === 'entity.parse.failed' ? 400 : err.status || 500;
  res.status(status).json({ message: err.message || '服务器内部错误' });
});

app.listen(PORT, () => {
  const settings = getSettings();
  console.log('');
  console.log('  ' + (settings.siteName || 'MockBridge') + ' 已启动');
  console.log('  ------------------------------------------');
  console.log('  管理台 (dev) : http://localhost:5173');
  console.log('  API 网关     : http://localhost:' + PORT + '/gw');
  console.log('  MCP 端点     : http://localhost:' + PORT + '/mcp/<slug>');
  console.log('  健康检查     : http://localhost:' + PORT + '/health');
  console.log('');
});