/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Vite config for the Standard B2B developer dashboard (Plan 13).
 *
 * Dev server proxies the dashboard's /subscriber and /dev calls to the B2B
 * backend (its default port, 8090; override with B2B_API_URL). The dashboard
 * carries a SUBSCRIBER session (X-Subscriber-Session header), NOT a B2B sk_* key.
 *
 * /docs (+ /docs-json and the docs fonts) is also proxied so the API console
 * (public/api-harness.html) can embed the live Swagger UI in a same-origin
 * iframe — helmet's frame protection blocks cross-origin framing of the API.
 *
 * In the Docker stack, nginx serves the built dashboard and does the same
 * proxying (nginx.conf).
 */
const API = process.env.B2B_API_URL ?? 'http://localhost:8090';

export default defineConfig({
  plugins: [react()],
  server: {
    // Pinned to 5180 (NOT Vite's default 5173): the cardholder app also
    // defaults to 5173 and is often run in parallel. strictPort makes a clash
    // fail loudly rather than silently drift to 5174.
    port: 5180,
    strictPort: true,
    proxy: {
      '/subscriber': { target: API, changeOrigin: true },
      '/dev': { target: API, changeOrigin: true },
      '/v1': { target: API, changeOrigin: true },
      '/docs': { target: API, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
