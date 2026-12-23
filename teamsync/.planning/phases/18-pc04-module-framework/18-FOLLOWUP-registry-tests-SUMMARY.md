---
phase: 18
plan: FOLLOWUP-registry-tests
subsystem: module-framework
tags: [test, module-registry, paste-url, first-party]
type: followup
requires: [18-06]
provides: [registry-test-coverage]
affects: []
tech-stack:
  added: []
  patterns: [vitest, vi.hoisted-github-mock, parseManifest-roundtrip-drift-guard]
key-files:
  created: [code/src/lib/modules/registry.test.ts]
  modified: []
decisions:
  - Mocked withFreshToken + makeGitHubClient + encryptToken at the module boundary (mirrors notifications.test.ts) so no live token/Octokit needed.
  - Drift guard re-serializes each curated manifest to YAML and re-parses via parseManifest (the round-trip the registry.ts header references).
metrics:
  duration: ~10m
  completed: 2026-05-27
---

# Phase 18 Follow-up: Module Registry Test Coverage Summary

Adds the missing `code/src/lib/modules/registry.test.ts` (6 tests, all passing) covering the first-party Guides/Resources catalog and `resolvePasteUrlManifest`, closing the gap flagged in the v2.1 todo `2026-05-26-v21-module-registry-test-coverage.md` (info note from the Phase 18 gsd-verifier). New test file only — no source changes (LM4: no new packages).

## What Was Built

`registry.test.ts` exercises the two exported surfaces of `registry.ts`:

**First-party catalog (`FIRST_PARTY_MODULES`, `CANONICAL_MODULE_REPO`):**
- Test 1 — the Guides entry resolves to `org.example.guides`, points at `example-org/teamsync-modules` `guides/` sub-folder, requests only `read.repos` (auto-grantable per MODULE-09 / OD-1), navbar label `Guides`.
- Test 2 — the Resources entry resolves to `org.example.resources` over the `resources/` sub-folder with the same `read.repos` scope and navbar label `Resources`.
- Test 3 (drift guard) — each curated manifest is re-serialized to YAML and re-parsed through `parseManifest`; a typo'd curated manifest (bad id/version/module_type/path) would surface as a parse error. This is the round-trip the `registry.ts` header explicitly references ("registry.test.ts Test 2 guards against a typo'd curated manifest by re-serializing + re-parsing each one").

**Paste-URL resolution (`resolvePasteUrlManifest`):**
- Test 4 (happy path) — a base64 Contents-API blob decodes through `parseManifest` into a typed manifest; asserts the GitHub call is constructed via `makeGitHubClient` INSIDE `withFreshToken` (LM8) and defaults to fetching `module.yml`.
- Test 5 (malformed-manifest rejection) — a schema-invalid manifest (`module_type: code`, reserved for v2.2.X / T-18-03) returns `{ manifest: null, errors }` rather than installing.
- Test 6 (non-file rejection) — a directory / non-file Contents-API response (array) is rejected without reaching `parseManifest`.

## Approach

Followed the established `notifications.test.ts` harness exactly: `vi.hoisted` stubs for `mockRequest` / `mockMakeGitHubClient` / `mockWithFreshToken`, with `@/lib/github/client`, `@/lib/github-app`, and `@/lib/encryption` mocked at the module boundary. Tests match the real `registry.ts` signatures (read directly): `resolvePasteUrlManifest({ account, owner, name, path? })` returning `{ manifest, errors }`, and the `FirstPartyModule` shape (`id`, `manifest`, `first_party`).

## Verification

```
node node_modules/vitest/vitest.mjs run src/lib/modules/registry.test.ts
 Test Files  1 passed (1)
      Tests  6 passed (6)
```

The worktree had no `node_modules`; per the parallel-execution instructions a filesystem junction was created from `code/node_modules` to the main checkout's `node_modules` (no npm install). The junction is under the gitignored `node_modules/` path and was not committed.

## Deviations from Plan

None — task executed exactly as specified. No source changes; no new packages (LM4 honored).

## Known Stubs

None.

## Self-Check: PASSED

- `code/src/lib/modules/registry.test.ts` — FOUND
- Commit `860e9ae` — FOUND (test(module-registry): add registry.test.ts coverage...)
- No STATE.md / ROADMAP.md / REQUIREMENTS.md edits.
