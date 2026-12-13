import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The cloud service serves web/dist on :8080. `npm run dev:web` proxies the API to it.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, assetsDir: 'assets', sourcemap: false },
  server: {
    port: 5173,
    fs: { allow: ['..'] }, // /lang/*.json lives at the repo root
    proxy: { '/api': 'http://localhost:8080', '/test': 'http://localhost:8080' },
  },
});
