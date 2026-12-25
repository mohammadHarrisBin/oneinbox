import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Node server (server/index.js) serves the built files in dist/ and owns /api,
// /webhook, /uploads and /demo. During `npm run dev:web`, Vite proxies those to it.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/uploads': 'http://localhost:3000',
      '/demo': 'http://localhost:3000',
      '/webhook': 'http://localhost:3000'
    }
  }
});
