---
phase: 09-risk-engine-b2b-api
plan: 04
subsystem: api
tags: [field-tiers, openapi, serializer, output-minimization, source-of-truth, owasp-api3, ecoa, d-29]

# Dependency graph
requires:
  - phase: 09-02
    provides: shared @23-street/risk-core engine extraction (RiskAssessment output the report fields mirror)
provides:
  - "FIELD_TIERS single source-of-truth map (D-02): 8 report fields at D-01 tiers (base/standard/full)"
  - "serialize(report, tier): runtime response serializer deriving the payload shape FROM the map (cumulative/inclusive, no per-field if)"
  - "buildTierSchema(tier) + buildAllTierSchemas(): OpenAPI SchemaObject generator over the SAME map (no Nest swagger dep yet)"
  - "FullReport/TieredReport/ReportEnvelope types"
  - "edit-only-the-map + serializer/schema no-drift acceptance tests (Req 4)"
affects: [09-06, 09-11, 09-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Single source-of-truth map drives both runtime serialization and OpenAPI doc generation (cannot drift)"
    - "Output minimization (OWASP API #3) via declarative tier map instead of per-role if/else field strip"
    - "Local minimal SchemaObject to defer the @nestjs/swagger dependency to Plan 11"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/underwrite/field-tiers.ts"
    - "4. Code/b2b-api/backend/src/underwrite/report.types.ts"
    - "4. Code/b2b-api/backend/src/underwrite/report.serializer.ts"
    - "4. Code/b2b-api/backend/src/underwrite/field-tiers.openapi.ts"
    - "4. Code/b2b-api/backend/src/underwrite/field-tiers.spec.ts"
  modified:
    - "4. Code/b2b-api/backend/src/underwrite/field-tiers.serializer.spec.ts"
    - "4. Code/b2b-api/backend/src/underwrite/field-tiers.sot.spec.ts"

key-decisions:
  - "Envelope fields (report_id, subject_ref, env, schema_version) are never tier-gated and are always prepended by the serializer/schema builder"
  - "Serializer source deliberately contains no literal report-field names (grep-enforced no-per-field-if discipline)"
  - "buildAllTierSchemas() exports UnderwriteReport_base/standard/full for Plan 11 to inject via getSchemaPath/oneOf"

patterns-established:
  - "FIELD_TIERS as the load-bearing SoT: adding a report field = one map edit, picked up by serializer + OpenAPI with no other code change"
  - "D-29 ECOA wrinkle comment stamped at the reason_codes entry so the compliance flag is visible in the SoT"

requirements-completed: ["Req 3", "Req 4", "Req 14", "D-01", "D-02", "D-25", "D-29"]

# Metrics
duration: 6min
completed: 2026-06-03
---

# Phase 09 Plan 04: FIELD_TIERS Single-Source-of-Truth + Serializer + OpenAPI Generator Summary

**A typed FIELD_TIERS map (D-02) that is the sole authority for output-field tier gating, with a runtime serializer and an OpenAPI buildTierSchema generator that both derive from it and provably cannot drift.**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-06-03T15:03:19Z
- **Completed:** 2026-06-03T15:09:05Z
- **Tasks:** 2 (TDD)
- **Files modified:** 7 (5 created, 2 RED-stub anchors turned GREEN)

## Accomplishments
- `FIELD_TIERS` map with exactly the 8 D-01 engine fields at base/standard/full tiers; `reason_codes` gated to `full` with the literal D-29 ECOA wrinkle comment in place.
- `serialize(report, tier)` derives the response shape by iterating FIELD_TIERS and filtering on the cumulative/inclusive `TIER_ORDER` — no per-field `if`, extended fields ABSENT (not null) below their tier. Replaces the apps/api per-role if/else field strip (server-side output minimization, OWASP API #3).
- `buildTierSchema(tier)` + `buildAllTierSchemas()` generate per-tier OpenAPI SchemaObjects from the SAME map; `reason_codes`→array-of-string, `inputs`→object, `env`→enum[sandbox,live]; envelope prepended; `required` = the four envelope keys. Uses a local minimal `SchemaObject` so this Wave-2 plan takes no swagger dependency (Plan 11 injects the real type).
- Edit-only-the-map (Req 4) + serializer/schema no-drift cross-check tests prove both consumers pick up one added map entry with no source edit. 21 assertions GREEN across the three field-tiers spec files.

## Task Commits

1. **RED — failing FIELD_TIERS serializer + buildTierSchema spec** - `b0c7c67` (test)
2. **Task 1: FIELD_TIERS map + report types + derive-from-map serializer** - `41e3595` (feat, GREEN)
3. **Task 2: buildTierSchema OpenAPI generator from the SAME map** - `6733061` (feat, GREEN)

_TDD: one RED commit then two GREEN feat commits (no refactor needed)._

## Files Created/Modified
- `4. Code/b2b-api/backend/src/underwrite/field-tiers.ts` - The SoT map (D-02): Tier, TIER_ORDER, ReportField, FIELD_TIERS (8 fields) + the D-29 ECOA comment on reason_codes.
- `4. Code/b2b-api/backend/src/underwrite/report.types.ts` - ReportEnvelope, FullReport, TieredReport.
- `4. Code/b2b-api/backend/src/underwrite/report.serializer.ts` - serialize(report, tier): map-driven, cumulative/inclusive, envelope always present.
- `4. Code/b2b-api/backend/src/underwrite/field-tiers.openapi.ts` - buildTierSchema + buildAllTierSchemas over the same map; local minimal SchemaObject.
- `4. Code/b2b-api/backend/src/underwrite/field-tiers.spec.ts` - primary Plan-04 spec (serializer + schema + SoT + no-drift).
- `4. Code/b2b-api/backend/src/underwrite/field-tiers.serializer.spec.ts` - Wave-0 RED anchor (Req 3) turned GREEN.
- `4. Code/b2b-api/backend/src/underwrite/field-tiers.sot.spec.ts` - Wave-0 RED anchor (Req 4) turned GREEN.

## Decisions Made
- The two Wave-0 RED stub anchors (`field-tiers.serializer.spec.ts`, `field-tiers.sot.spec.ts`) were turned GREEN in place (delegating to the implemented modules) rather than deleted, keeping the 09-VALIDATION.md test-map paths intact while the exhaustive assertions live in `field-tiers.spec.ts` — exactly the "may be folded into / re-exported from field-tiers.spec.ts" option the plan allowed.
- Envelope fields are prepended unconditionally by both consumers (never tier-gated), per Claude's-discretion report envelope in 09-CONTEXT.md.

## Deviations from Plan

None - plan executed exactly as written. Two minor in-test/in-comment adjustments were made within scope:
- The SoT cross-check test typed its cloned-map entries explicitly (`Record<string, {minTier; type}>`) so the `as const` spread did not infer `unknown` — a test-authoring fix, not a behavior change.
- The serializer casts through `unknown` to satisfy strict TS (`FullReport` has no index signature) — standard typed-projection idiom, no runtime effect.
- The `field-tiers.openapi.ts` header comment avoids the literal `@nestjs/swagger` string (says "the Nest swagger package") so the acceptance grep "does NOT import @nestjs/swagger" is unambiguous; there is no swagger import.

## Issues Encountered
- This worktree had no `node_modules`; ran `pnpm install --frozen-lockfile` (pnpm-only, no lockfile clobber — `git diff` confirms `pnpm-lock.yaml` unchanged across all 09-04 commits).

## Threat Surface
Mitigations applied per the plan threat register:
- **T-09-12** (over-returning fields) — server-side FIELD_TIERS serializer; base tier omits ltv/apr_bps/computedAt/reason_codes/inputs (absent, not null); tier resolved from key not client.
- **T-09-13** (reason_codes adverse-action leakage + ECOA tier-gating) — reason_codes gated to full tier; D-29 ECOA wrinkle commented at the SoT for launch counsel review.
- **T-09-14** (schema/serializer drift) — both derive from one map; no-drift cross-check test proves identical projection.

No new security surface beyond the threat register. No stubs.

## User Setup Required
None - pure transforms, no external service configuration. No DB, no Nest controller (wired in Plan 06; OpenAPI bootstrap injection in Plan 11).

## Next Phase Readiness
- Plan 06 (underwrite.service) can call `serialize(fullReport, tier)` to minimize the response by the key's output tier.
- Plan 11 (OpenAPI bootstrap) injects `buildAllTierSchemas()` into `document.components.schemas` and `$ref`s the three `UnderwriteReport_{tier}` keys via `getSchemaPath` + `oneOf`.
- The local `SchemaObject` is structurally compatible with the Nest swagger `SchemaObject`; Plan 11 may swap to the real type at injection.

## Self-Check: PASSED

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03*
