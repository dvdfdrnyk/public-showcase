import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: true,
    // jsdom's localStorage and sessionStorage on every Node version (Node 25+ has its own),
    // and reduced motion by default in jsdom tests (src/test-utils/reduced-motion.ts).
    setupFiles: ['./src/test/setup-web-storage.ts', './src/test/setup-reduced-motion.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
