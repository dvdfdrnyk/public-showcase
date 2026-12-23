// Stub of `pg-boss` for Jest. The real package (v12) is pure ESM and ts-jest can't
// transform it through pnpm's nested .pnpm/ layout (same constraint as the jose
// stub). The async-bulk job class (Plan 10) is exercised in unit tests by INJECTING
// a mock pg-boss instance (the PG_BOSS provider token) — the real instance is never
// constructed under Jest. This stub just gives the static `import { PgBoss }` in
// jobs.service.ts a no-op class so the module loads; the live pg-boss queue is
// verified against the running standard_b2b Postgres (DB-backed run), never here.
// Mirrors test/__mocks__/jose.ts.

export class PgBoss {
  constructor(_opts?: unknown) {}
  async start(): Promise<this> {
    return this;
  }
  async stop(_opts?: unknown): Promise<void> {}
  async createQueue(_name: string, _opts?: unknown): Promise<void> {}
  async send(_name: string, _data?: unknown, _opts?: unknown): Promise<string | null> {
    return null;
  }
  async work(_name: string, ..._rest: unknown[]): Promise<string> {
    return 'stub-worker';
  }
}

export default PgBoss;
