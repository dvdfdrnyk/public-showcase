import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// SUS frontend test runner — mirrors the standard-card vite_react_shadcn_ts stack (D-03).
// jsdom + globals + a shared setup that wires @testing-library/jest-dom matchers.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    // setup-web-storage: jsdom's localStorage and sessionStorage on every Node version (Node 25+ has its own).
    setupFiles: ["./src/test/setup.ts", "./src/test/setup-web-storage.ts"],
  },
});
