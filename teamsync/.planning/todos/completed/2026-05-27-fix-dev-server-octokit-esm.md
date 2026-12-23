---
target_milestone: v2.x
severity: high
created: 2026-05-27
source: operator preference 2026-05-27 (localhost-first workflow) + long-standing dev-server breakage
---

# Fix `npm run dev` — @octokit/app v16 ESM crash under tsx (unblocks localhost-first workflow)

## Problem

`npm run dev` (`tsx server.ts`) crashes on startup:
```
Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in
  .../node_modules/@octokit/app/package.json
  at tsx .../register-*.cjs ...
```
`@octokit/app` v16 is ESM-only (no CJS `require`/`exports.main`), and `tsx` resolving
`server.ts` as CJS can't load it. Documented broken since Phase 16; the team has been
testing on the live App Runner URL instead of localhost.

## Why it matters now

The operator wants **localhost-first** development (verify changes in a real local session
before deploying — see memory "localhost iterate before deploy"). That is
impossible while the dev server won't boot. This is the gateway task for:
- the service-worker update-nudge (`2026-05-27-v2x-service-worker-update-nudge.md`),
- and all future v2.x changes touching real GitHub calls / SW / auth that mocks don't cover.

## Constraints (hard — from prior incidents)

- **LM1: do NOT add `"type": "module"` to `code/package.json`.** That was tried (`abe8d74`)
  and reverted because esbuild bundles `server.ts` as CJS where `import.meta.url` is empty
  → production `build:server` crash. The canonical pattern is CJS-default + `declare const
  __dirname` for the loader. The prod build (`next build` + `build:server`) MUST stay green.

## Candidate fixes (investigate; pick the one that keeps prod build green)

1. **Pin `@octokit/app` to v15** (last CJS-compatible) if v16's features aren't needed.
2. **Dynamic `import()`** of `@octokit/app` at the call sites (works under both CJS bundling
   and tsx ESM resolution) instead of a top-level `import`.
3. Configure `tsx`/node ESM resolution for the dev entrypoint only (e.g. a dev-specific
   loader / `--import` flag) without changing the package type.
4. Switch the dev runner off `tsx server.ts` to `next dev` if `server.ts`'s custom logic
   can be made dev-optional.

## Acceptance

- `npm run dev` boots and serves the app on localhost (sign-in + project detail render).
- `next build` + `npm run build:server` (esbuild CJS prod bundle) BOTH still exit 0 (LM1 guard).
- Verify a real local session can reach a v2 project + the inbox/timeline/wikilink surfaces.
