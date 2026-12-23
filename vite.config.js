import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { loadProjectEnv } from './server/env.js';

export default defineConfig(({ mode }) => {
  loadProjectEnv({ mode });
  const apiPort = Number(process.env.MOCKBRIDGE_PORT) || 28790;
  const apiTarget = `http://127.0.0.1:${apiPort}`;
  const basePath = String(process.env.MOCKBRIDGE_BASE_PATH || '')
    .trim()
    .replace(/\/+$/, '');
  const normalizedBase = !basePath || basePath === '/' ? '' : basePath.startsWith('/') ? basePath : `/${basePath}`;
  const proxy = {
    '^/platform/v1': apiTarget,
    '/admin': apiTarget,
    '/gw': apiTarget,
    '/mcp': apiTarget,
    '/oauth': apiTarget,
    '/public': apiTarget,
    '/upstream': apiTarget,
  };

  if (normalizedBase) {
    for (const prefix of ['platform/v1', 'admin', 'gw', 'mcp', 'oauth', 'public', 'upstream']) {
      proxy[`^${normalizedBase}/${prefix}`] = {
        target: apiTarget,
        rewrite: (path) => path.replace(new RegExp(`^${normalizedBase}`), ''),
      };
    }
  }

  return {
    base: normalizedBase ? `${normalizedBase}/` : '/',
    plugins: [react()],
    server: {
      port: Number(process.env.PORT) || 5173,
      strictPort: false,
      proxy,
    },
    build: {
      outDir: 'web-dist',
      chunkSizeWarningLimit: 4096,
    },
  };
});
