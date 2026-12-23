# Phase 09 — Deferred Items (out-of-scope discoveries during execution)

## From Plan 09-03 (API-key auth subsystem)

### `app.module.spec.ts` fails: "DATABASE_URL environment variable is required"

- **Discovered during:** 09-03 full-suite sampling run.
- **Status:** PRE-EXISTING, unrelated to Plan 03. Reproduced on the unmodified
  base files (commit 19c94c3) — `git checkout 19c94c3 -- src/app.module.ts
  src/app.module.spec.ts` then `jest app.module` fails identically.
- **Cause:** The Wave-0 smoke spec asserts that `Test.createTestingModule({
  imports: [AppModule] }).compile()` does NOT require a live DB (its comment
  claims PrismaService only connects in `onModuleInit`). Under Prisma v7
  (`@prisma/client@7.6.0`), `new PrismaService()` throws in its **constructor**
  when `DATABASE_URL` is unset (`prisma.service.ts:10`), so `.compile()` now
  fails before `onModuleInit`.
- **Why deferred:** Plan 03 codes against the `ApiKeyRepo` INTERFACE and never
  touches `app.module.ts`/`prisma.service.ts`. The Prisma wiring + APP_GUARD
  registration is explicitly Plan 08 territory (09-03-PLAN `<output>` note).
  Fixing it here would be scope creep into Plan 08's files.
- **Suggested fix (Plan 08):** either set a dummy `DATABASE_URL` in the jest
  test env, lazy-init the PrismaPg adapter in `onModuleInit`, or `@Public()`/
  mock PrismaService in the smoke spec.
