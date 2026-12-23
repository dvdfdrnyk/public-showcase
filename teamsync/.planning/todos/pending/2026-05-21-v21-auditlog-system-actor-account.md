---
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-24
title: Replace SYSTEM_ACTOR_ID sentinel with a reserved system Account doc
area: schema / auditability
priority: low
status: blocked-on-prereq — Phase 10 not yet executed; AuditLog.ts + audit.ts don't exist in code yet
target_milestone: v2.1
discrepancy_source: Phase 10 HIGH-5 walkthrough decision 2026-05-21 (started with option 1 sentinel + SETUP.md doc; option 2 reserved Account doc deferred)
triage_log:
  - date: 2026-05-24
    by: v2.1 hygiene wave
    finding: |
      Verified neither code/src/models/AuditLog.ts nor code/src/lib/audit.ts exists in code yet.
      Phase 10 has PLAN.md files (10-01 through 10-06) but no SUMMARY.md files — phase has not executed.
      Note: code/src/jobs/auto-detect.ts uses its own SYSTEM_ACTOR_ID const (line 14) for
      notifications, NOT for AuditLog rows — that sentinel is independent of this todo's scope.
      This todo is correctly blocked on Phase 10 shipping. Will re-trigger naturally when
      Phase 10 lands and audit-log queries become a real CISO concern.
files:
  - code/src/models/AuditLog.ts (v2.0; created in Phase 10 Plan 10-01)
  - code/src/lib/audit.ts (v2.0; created in Phase 10 Plan 10-02)
  - SETUP.md (v2.0; audit-log section added in Phase 10 Plan 10-05)
---

## Problem (in v2.0)

Phase 10 v2.0 ships with `SYSTEM_ACTOR_ID = '000000000000000000000000'` as a named constant. AuditLog rows for sign-in failures that occur before an Account exists (org-gate rejection per D-NEW-2; no-verified-email per D-NEW-4) use this sentinel for `account_id`.

Query writers must remember to filter on the sentinel value. `.populate('account_id')` against sentinel rows silently returns `null` (no Account doc with that `_id` exists). CISO auditors running `AuditLog.find({}).populate('account_id')` will see blank populated entries and may not realize there's a hidden category of "no-account" events.

SETUP.md (per Plan 10-05 T5 in v2.0) documents the sentinel, so this is liveable for v2.0 — but the documentation-dependency on every query writer reading SETUP.md is fragile.

## v2.1 solution

On first deploy, seed a real Account doc with:
- `_id: ObjectId('000000000000000000000000')` (preserves backward-compat with existing AuditLog rows)
- `name: 'system'`
- `email: 'system@teamsync.local'` (or similar non-routable)
- `role: 'host'` (or new role 'system')
- `status: 'suspended'` (never reachable as a real user)
- `password_hash: null`
- `github_id: 0` (impossible GitHub ID; sentinel)

AuditLog rows for no-real-account events naturally `.populate()` to this doc. Auditors see `{ name: 'system', status: 'suspended' }` and immediately understand the row category. No filtering knowledge required.

Migration:
1. Add the doc via a one-shot migration script `code/src/scripts/seed-system-account.ts`.
2. Audit existing `account_id: SYSTEM_ACTOR_ID` rows — no schema change; they keep their existing `_id` reference.
3. Optionally introduce `role: 'system'` enum value to make filtering explicit.
4. Update SETUP.md audit-log section to reflect the new approach (sentinel still documented, but now backed by a real doc).

## Scope

~1 hour. Single migration script + tiny schema enum update + SETUP.md edit.

## Why deferred

- v2.0 sentinel approach is documented; CISO query writers who read SETUP.md will not get tripped up.
- No data-loss or security risk; this is a query-ergonomics upgrade.
- v2.1+ wave naturally includes refactors that touch AuditLog (e.g., wider read coverage per the AuditLog Option 3 deferred idea in Phase 10 CONTEXT line 191).

## Verification

- Migration script idempotent (re-runnable; no-op if doc already exists with `_id: 000000000000000000000000`).
- `AuditLog.find({ action: 'oauth_signin_failed_not_in_org' }).populate('account_id')` returns docs with `account_id.name === 'system'`.
- SETUP.md no longer instructs CISO query writers to filter on a raw ObjectId string.
