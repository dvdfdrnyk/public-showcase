---
target_milestone: v2.1
resolves_phase: 18
severity: low
created: 2026-05-26
source: Phase 18 gsd-verifier (18-AUTO-VERIFICATION.md — info note)
---

# Add registry.test.ts coverage for Phase 18 module registry

Phase 18 `code/src/lib/modules/registry.ts` is referenced as `registry.test.ts` in plan
comments, but the test file does not exist. Registry correctness is currently enforced
only via TypeScript typing + indirect coverage through install/content tests.

**Fix:** Add `code/src/lib/modules/registry.test.ts` covering: first-party Guides/Resources
entries resolve (`org.example.guides` / `org.example.resources`), `resolvePasteUrlManifest`
happy path + malformed-manifest rejection (422 `manifest_invalid`), and the canonical
`example-org/teamsync-modules` `guides/`+`resources/` sub-folder mapping.

Low severity — typing + indirect coverage hold today; this hardens the registry against
future drift.
