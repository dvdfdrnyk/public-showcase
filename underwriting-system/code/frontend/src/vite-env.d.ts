/// <reference types="vite/client" />

// Typed import.meta.env for the SUS frontend (Plan 10-08). The Authorization-header
// API seam (apiConfig.ts) reads these; declaring them here gives `import.meta.env`
// a type under `tsc --noEmit` (the build's typecheck) and documents the contract.
interface ImportMetaEnv {
  /** API base URL override (no trailing slash). Defaults to http://localhost:3000. */
  readonly VITE_SUS_API_BASE?: string;
  /** Optional dev-convenience JWT, used only when localStorage has no signed-in token. */
  readonly VITE_SUS_DEMO_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
