---
created: 2026-07-06T15:30:00.000Z
title: Fix broken `next lint` (Next 16) + resolve react-hooks/set-state-in-effect debt
area: tooling
files:
  - code/package.json
  - code/src/components/MarkdownRenderer.tsx
  - code/src/components/repo/ProjectRepoView.tsx
---

## Problem

Two linked issues, surfaced 2026-07-06 while linting the v2.0.3 changes:

1. **`pnpm lint` is broken.** The `lint` script is `next lint`, which Next 16
   mis-parses — it treats the invocation as a project-directory arg and dies
   with `Invalid project directory provided, no such directory: code/lint`.
   So lint has effectively **not been running** (CI may be green only because
   it isn't actually linting).

2. **Latent `react-hooks/set-state-in-effect` errors.** Running `eslint`
   directly surfaces pre-existing violations (calling `setState` synchronously
   inside a `useEffect`):
   - `MarkdownRenderer.tsx:343` + `:397` — the collapse-all-token effects.
   - `ProjectRepoView.tsx:144` — the localStorage "show non-renderable" hydration.
   (The v2.0.3 fold-signal effect in `CodeFileTree.tsx` uses the same pattern but
   is scope-disabled with justification — a cross-component imperative signal
   genuinely needs an effect.)

## Solution

1. Migrate the `lint` script off the deprecated `next lint` to a direct ESLint
   CLI invocation (Next 16's recommended path; flat config already resolves via
   `pnpm exec eslint`). Confirm `pnpm lint` runs clean end-to-end.
2. Address the `set-state-in-effect` instances — either refactor to derive
   state without the effect (collapse-all could use a key/controlled prop;
   localStorage could use a lazy `useState` initializer) or scope-disable with a
   justification where an effect is genuinely required.
3. Wire the fixed lint into CI so it can't silently rot again.

## Origin

2026-07-06 resume-work sweep, during the v2.0.3 commit prep.

## Status — 2026-07-06 (v2.0.4 batch)

**Tasks 1 & 2 DONE** (commit `3eb0802`): `lint` script migrated off the broken
`next lint` → `eslint .` (+`lint:fix`); the set-state-in-effect debt resolved
(collapse-all via render-phase adjustment; genuine-effect sites scope-disabled
with justification). `pnpm lint` → 0 errors; `tsc --noEmit` → 0 errors.

**Remaining = task 3 only:** wire lint into CI. There is currently **no
test/typecheck CI workflow** to attach it to (only `deploy.yml` tag-build +
`supply-chain-cooldown.yml`). Follow-up: add `.github/workflows/ci.yml`
(checkout → corepack enable → `pnpm install --frozen-lockfile` → `pnpm lint` →
`pnpm exec tsc --noEmit`). This todo now tracks only that CI wire-up.
