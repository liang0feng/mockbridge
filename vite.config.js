import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: false,
    proxy: {
      '^/platform/v1': 'http://127.0.0.1:8790',
      '/admin': 'http://127.0.0.1:8790',
      '/gw': 'http://127.0.0.1:8790',
      '/mcp': 'http://127.0.0.1:8790',
      '/public': 'http://127.0.0.1:8790',
      '/upstream': 'http://127.0.0.1:8790',
    },
  },
  build: {
    outDir: 'web-dist',
    chunkSizeWarningLimit: 4096,
  },
});