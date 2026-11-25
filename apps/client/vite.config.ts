import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': resolve(__dirname, './src') },
  },
  server: {
    port: 5173,
    proxy: {
      '/v1':       { target: 'http://localhost:4000', changeOrigin: true },
      '/webhooks': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
  build: {
    outDir: resolve(__dirname, '../instance/client/dist'),
    emptyOutDir: true,
  },
});
