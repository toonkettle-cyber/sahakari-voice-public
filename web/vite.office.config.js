import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Office desk (ADR-04): served by the BRIDGE on the office PC at http://127.0.0.1:7070/office,
// never by the cloud. Built into bridge/service/office-dist (git-ignored), which the bridge console
// serves and the Windows installer ships next to sahakari-bridge.exe.
export default defineConfig({
  plugins: [react()],
  base: '/office/',
  publicDir: 'public',
  build: {
    outDir: fileURLToPath(new URL('../bridge/service/office-dist', import.meta.url)),
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    rollupOptions: { input: fileURLToPath(new URL('./office.html', import.meta.url)) },
  },
});
