import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@realvilla/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) },
  },
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } },
  },
});
