---
phase: 09-risk-engine-b2b-api
fixed_at: 2026-06-04T01:28:21Z
review_path: .planning/phases/09-risk-engine-b2b-api/09-REVIEW.md
iteration: 1
findings_in_scope: 16
fixed: 16
skipped: 0
status: all_fixed
---

# Phase 9: Code Review Fix Report

**Fixed at:** 2026-06-04T01:28:21Z
**Source review:** .planning/phases/09-risk-engine-b2b-api/09-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 16 (4 critical + 8 warning + 4 info; fix_scope = all)
- Fixed: 16
- Skipped: 0

All fixes were committed atomically on branch `reviewfix-09` (an isolated
worktree off `main`), one commit per finding. IN-01 was folded into the CR-02
commit (same code block). The four critical fixes plus WR-06 are flagged
**requires human verification** below because they change security/auth/logic
behavior that syntax + unit/e2e tests confirm structurally but a human should
confirm semantically.

**Regression gate (all run inside the worktree against the live standard_b2b DB):**
- `@23-street/b2b-api-backend` build — clean (nest build + tsc)
- b2b backend jest `--runInBand` (DB-backed e2e included) — **30 suites passed / 1 skipped, 181 tests passed, 7 skipped, 0 failed** (bola.e2e green, including the new CR-01/CR-04 regression tests)
- `@23-street/b2b-api-frontend` build — clean (tsc --noEmit + vite build)
- `@23-street/b2b-api-frontend` test — 6 passed
- Parity gate `node apps/api/tools/parity-harness.mjs` — **PASS (exit 0)**; engine untouched
- apps/api jest — 18/19 suites pass; the single failing suite (`risk-bus.spec.ts`) is a pre-existing precondition failure (needs apps/api's `DATABASE_URL`/23_street_dev, unset in this environment) and is identical in the clean main tree — NOT a regression from these fixes (no apps/api or packages/* files were touched).

## Fixed Issues

### CR-01: B2B `/v1/keys` controller is `@Public()` — unauthenticated key minting/revocation

**Files modified:** `4. Code/b2b-api/backend/src/keys/keys.controller.ts` (deleted), `4. Code/b2b-api/backend/src/keys/keys.module.ts`, `4. Code/b2b-api/backend/test/bola.e2e-spec.ts`
**Commit:** 6eb9a12
**Applied fix:** Deleted the `@Public()` `KeysController` entirely (it took `accountId` from the request body and had no replacement guard — full authn bypass on the key-lifecycle surface). The equivalent functionality already exists, correctly scoped, on `SubscriberController` behind `SubscriberAuthGuard`, which derives `accountId` from the authenticated session and `assertOwned`s every `:id` route. Removed the controller from `KeysModule` (still exports `KeysService` for the subscriber consumer). The frontend uses `/subscriber/keys` exclusively, so nothing depended on the deleted routes. Added a DB-backed e2e proving `POST /v1/keys` is 404 (not 201/401), the rotate/revoke routes are 404, and `/subscriber/keys` is 401 without a session.
**Status:** fixed: requires human verification (authn surface removal)

### CR-02: Rotation grace window never enforced — rotated-out secret valid forever

**Files modified:** `4. Code/b2b-api/backend/src/auth/api-key.registry.ts`, `4. Code/b2b-api/backend/src/auth/keys.lifecycle.spec.ts`
**Commit:** ce82ad0
**Applied fix:** `resolveKey` now returns null once `record.graceUntil` has lapsed, so a rotated key stops resolving when its grace window closes (previously the field was plumbed but never read at the resolve path — the grace window was a no-op and rotation gave no security benefit). This also folds in **IN-01**: the dead inner conditional whose only outcome duplicated the outer fallthrough, and its inaccurate grace comment, are collapsed into the real grace gate. Added a lifecycle test proving a grace-lapsed rotated key is rejected while a key with no `graceUntil` is unaffected. The existing rotate test (old key still honored DURING grace) stays green.
**Status:** fixed: requires human verification (credential-lifetime logic)

### CR-03: Per-IP rate-limit floor collapses to per-key — DoS floor defeated

**Files modified:** `4. Code/b2b-api/backend/src/ratelimit/api-key-throttler.guard.ts`, `4. Code/b2b-api/backend/src/ratelimit/api-key-throttler.guard.spec.ts`
**Commit:** bc33b91
**Applied fix:** `getTracker` still returns `apiKeyId` (per-key) for the tier/daily/burst throttlers with an IP fallback, but `handleRequest` now substitutes an IP-only tracker for the `per-ip` named throttler (`@nestjs/throttler` 6.5.0 carries `getTracker` on `requestProps`, so this is done without depending on the name being passed to `getTracker`). A single IP holding N keys no longer gets N× the per-IP allowance; the coarse DoS floor aggregates by source IP. Guard ordering (ApiKeyGuard before this guard) and D-11's full algo (per-min + daily 86_400_000 + burst) are unchanged. Added a test proving two distinct authenticated keys from the same IP both hit the same exhausted per-IP floor.
**Status:** fixed: requires human verification (rate-limit semantics)

### CR-04: Subscriber session credential is a bare account-id — tenant takeover

**Files modified:** `4. Code/b2b-api/backend/src/subscriber/subscriber-auth.guard.ts`, `4. Code/b2b-api/backend/src/dev/dev.controller.ts`, `4. Code/b2b-api/backend/src/dev/seed-roster.ts`, `4. Code/b2b-api/backend/test/bola.e2e-spec.ts`, `4. Code/b2b-api/frontend/src/api/client.ts`, `4. Code/b2b-api/frontend/src/api/types.ts`, `4. Code/b2b-api/frontend/src/auth/SubscriberAuth.tsx`
**Commit:** bb3ce5a
**Applied fix:** The `X-Subscriber-Session` value is now a SIGNED token, not the bare accountId. The token is `${accountId}.${base64url(HMAC_SHA256(SUBSCRIBER_SESSION_SECRET, accountId))}`; the guard splits it, recomputes the HMAC for the claimed accountId, and timing-safe-compares the signature, then verifies the accountId still exists. A guessed accountId without the server secret cannot authenticate, and the header value is never itself the tenant id. The secret defaults to a per-process random value (unguessable even unconfigured) and is overridable via `SUBSCRIBER_SESSION_SECRET`. The NODE_ENV-gated `/dev/roster` route hands out the per-account `sessionToken` (`mintSessionToken`), and the dashboard (`client.ts`/`SubscriberAuth.tsx`/`types.ts`) signs in with the token, keeping the demo flow working. Added an e2e proving the bare id and a tampered signature are 401 while the signed token is 200.
**Status:** fixed: requires human verification (multi-tenant authn boundary)

### WR-01: Access-group `keyIds` accept arbitrary cross-tenant key ids (latent BOLA)

**Files modified:** `4. Code/b2b-api/backend/src/subscriber/subscriber.controller.ts`
**Commit:** e3157fa
**Applied fix:** `createAccessGroup` now validates every supplied key id against `{ id in ids, accountId }` before persisting; a non-owned/unknown id yields a 403 with the same shape as not-found. Dedup-safe (compares against the distinct id count rather than the raw length, avoiding a false positive on duplicate ids).

### WR-02: `AuditService.queryByAccount` apiKeyId filter not ownership-checked (latent BOLA)

**Files modified:** `4. Code/b2b-api/backend/src/audit/audit.service.ts`
**Commit:** 4ff02ba
**Applied fix:** A supplied `filter.apiKeyId` is now intersected with the account's own key ids (`ownKeyIds ∩ requested`) instead of being trusted alone; a cross-tenant id resolves to an empty in-set (no rows), matching the method's tenant-scoped contract.

### WR-03: `prev_day_util` validated `@IsInt()` but is a 0..1 fraction

**Files modified:** `4. Code/b2b-api/backend/src/underwrite/dto/mode-a.dto.ts`
**Commit:** 4c5e5fe
**Applied fix:** Changed to `@IsNumber() @Min(0) @Max(1)` (swapped the `IsInt` import for `Max`). Realistic fractional utilisation (e.g. 0.6) now validates instead of 422-ing, so the dependent credit adjustment engages for real inputs.

### WR-04: `envInt` rejects `0`, making limits un-zeroable

**Files modified:** `4. Code/b2b-api/backend/src/ratelimit/throttler.config.ts`
**Commit:** 4965b40
**Applied fix:** Added `envLimit` (accepts `>= 0`) for the limit values so a configured `0` is honored as a hard kill-switch (previously `RATE_LIMIT_BASE=0` silently reverted to 6); kept `envInt` (`> 0`) for `BURST_TTL_MS` where a zero-length window is genuinely invalid.

### WR-05: `KEY_ROTATION_GRACE_MS` parsed once with `Number(undefined)` = NaN

**Files modified:** `4. Code/b2b-api/backend/src/keys/keys.service.ts`
**Commit:** da44a6a
**Applied fix:** Parse explicitly so unset/empty is distinct from malformed (`raw && raw.trim() !== '' ? Number(raw) : NaN`), then the existing positive-finite guard. Matters now that CR-02 makes `graceUntil` gate resolution.

### WR-06: `findByPrefix` uses `findFirst` on a non-unique prefix — collision can 401 a valid key

**Files modified:** `4. Code/b2b-api/backend/src/auth/key-repo.interface.ts`, `4. Code/b2b-api/backend/src/auth/prisma-key-repo.ts`, `4. Code/b2b-api/backend/src/auth/api-key.registry.ts`, `4. Code/b2b-api/backend/src/auth/api-key.registry.spec.ts`, `4. Code/b2b-api/backend/src/auth/keys.lifecycle.spec.ts`, `4. Code/b2b-api/backend/src/keys/keys.service.spec.ts`
**Commit:** 881aeff
**Applied fix:** `findByPrefix` now returns ALL rows sharing the prefix (`KeyRecord[]`) and `resolveKey` hash-compares each candidate (constant-time) to pick the right one, applying the status/grace/env gates to the matched record. A valid key is no longer rejected because a colliding-prefix sibling's row was picked. The interface, the Prisma impl, and the three in-memory test fakes were updated; added a registry test proving two active keys that share a prefix each resolve to their own principal.
**Status:** fixed: requires human verification (auth resolution path)

### WR-07: Idempotency mapping store is fire-and-forget — fast repeat can race

**Files modified:** `4. Code/b2b-api/backend/src/idempotency/idempotency.interceptor.ts`, `4. Code/b2b-api/backend/src/idempotency/idempotency.service.ts`
**Commit:** d7aa330
**Applied fix:** Softened the overstated "no double-meter" guarantee to best-effort in both the interceptor and service docstrings (and at the store call site), and noted the upfront `INSERT ... ON CONFLICT DO NOTHING` reservation as the deferred hard-guarantee upgrade. No behavior change — v1 accepts best-effort under concurrency, per the review.

### WR-08: `inputs_summary.totalValue` includes value the engine didn't score

**Files modified:** `4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts`
**Commit:** 569fd67
**Applied fix:** Documented that `summarize().totalValue` is the RAW SUBMITTED total (cash + all positions), NOT the scored collateral universe (the risk-input adapter drops non-equity/tickerless positions from the compute). Kept the field name to preserve the persisted `inputs_summary` contract + serializer + existing test expectations (renaming would break `idempotency.service.spec` and `underwrite.service.spec`); the review explicitly accepted labeling as an alternative to renaming.

### IN-01: `resolveKey` contains a dead/unreachable grace branch

**Files modified:** `4. Code/b2b-api/backend/src/auth/api-key.registry.ts`
**Commit:** ce82ad0 (folded into CR-02)
**Applied fix:** The dead inner conditional (whose only outcome was the same `return null` as the outer fallthrough) and its inaccurate `graceUntil` comment were removed as part of implementing the real grace gate for CR-02 — same physical code block, so fixed in one atomic edit.

### IN-02: `pollJob` audits with `subjectRef: id` (the job UUID, not a subject ref)

**Files modified:** `4. Code/b2b-api/backend/src/jobs/jobs.controller.ts`
**Commit:** 07e0ca3
**Applied fix:** Namespaced the job-poll audit `subjectRef` as `job:<id>` so the audit browser no longer mixes raw job ids with real subject refs in one column. No test asserted the old bare value.

### IN-03: `PLAID_CLIENT` factory silently returns a client with empty credentials

**Files modified:** `4. Code/b2b-api/backend/src/plaid/plaid-client.provider.ts`
**Commit:** 86c5828
**Applied fix:** Added a production-only startup assertion that throws when `PLAID_CLIENT_ID`/`PLAID_SECRET` (or `PLAID_SANDBOX_SECRET`) are missing, so a misconfiguration fails fast at boot instead of as a runtime 400 deep in a webhook/ingest path. The demo (non-production) still builds an empty-cred client so it does not hard-depend on live Plaid.

### IN-04: `getUsage` aggregates an in-memory meter that resets on restart

**Files modified:** `3. Compliance/policies/pre-launch-checklist.md`, `4. Code/b2b-api/backend/src/metering/metering.service.ts`
**Commit:** c15695b
**Applied fix:** No v1 behavior change required (cost is labeled `simulated`, no charge path). Filed the deferred durable-meter flush as launch-blocking item #2 in the pre-launch checklist (so it gates any real billing) and cross-referenced it from the metering service docstring, per the review's "ensure it's on the pre-billing checklist."

## Skipped Issues

None — all 16 in-scope findings were fixed.

---

_Fixed: 2026-06-04T01:28:21Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
