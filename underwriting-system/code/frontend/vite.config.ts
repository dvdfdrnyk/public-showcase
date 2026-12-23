import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
// Port 5190 keeps SUS clear of standard-card (5173) and b2b-api-frontend (5180).
// The dev server (what start.cmd / start.sh run) listens on this machine only, never on the local
// network: a dev server is not hardened for exposure.
export default defineConfig({
  server: {
    host: "localhost",
    port: 5190,
  },
  preview: {
    host: "localhost",
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
