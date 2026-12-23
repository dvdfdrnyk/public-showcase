---
phase: 09-risk-engine-b2b-api
reviewed: 2026-06-04T00:27:34Z
depth: standard
files_reviewed: 41
files_reviewed_list:
  - 4. Code/b2b-api/backend/src/auth/api-key.guard.ts
  - 4. Code/b2b-api/backend/src/auth/api-key.registry.ts
  - 4. Code/b2b-api/backend/src/auth/api-key.decorator.ts
  - 4. Code/b2b-api/backend/src/auth/key-repo.interface.ts
  - 4. Code/b2b-api/backend/src/auth/prisma-key-repo.ts
  - 4. Code/b2b-api/backend/src/auth/key-repo.module.ts
  - 4. Code/b2b-api/backend/src/auth/auth.module.ts
  - 4. Code/b2b-api/backend/src/keys/keys.service.ts
  - 4. Code/b2b-api/backend/src/keys/keys.controller.ts
  - 4. Code/b2b-api/backend/src/accounts/accounts.service.ts
  - 4. Code/b2b-api/backend/src/subscriber/subscriber-auth.guard.ts
  - 4. Code/b2b-api/backend/src/subscriber/subscriber.controller.ts
  - 4. Code/b2b-api/backend/src/reports/reports.repository.ts
  - 4. Code/b2b-api/backend/src/reports/reports.controller.ts
  - 4. Code/b2b-api/backend/src/audit/audit.service.ts
  - 4. Code/b2b-api/backend/src/ratelimit/api-key-throttler.guard.ts
  - 4. Code/b2b-api/backend/src/ratelimit/throttler.config.ts
  - 4. Code/b2b-api/backend/src/metering/metering.service.ts
  - 4. Code/b2b-api/backend/src/metering/pricing.config.ts
  - 4. Code/b2b-api/backend/src/idempotency/idempotency.interceptor.ts
  - 4. Code/b2b-api/backend/src/idempotency/idempotency.service.ts
  - 4. Code/b2b-api/backend/src/plaid/plaid-webhook.guard.ts
  - 4. Code/b2b-api/backend/src/plaid/plaid-webhook.controller.ts
  - 4. Code/b2b-api/backend/src/plaid/hosted-link.service.ts
  - 4. Code/b2b-api/backend/src/plaid/ingest.service.ts
  - 4. Code/b2b-api/backend/src/plaid/plaid-client.provider.ts
  - 4. Code/b2b-api/backend/src/underwrite/underwrite.controller.ts
  - 4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts
  - 4. Code/b2b-api/backend/src/underwrite/eligibility.adapter.ts
  - 4. Code/b2b-api/backend/src/underwrite/risk-input.adapter.ts
  - 4. Code/b2b-api/backend/src/underwrite/dto/mode-a.dto.ts
  - 4. Code/b2b-api/backend/src/underwrite/dto/mode-b.dto.ts
  - 4. Code/b2b-api/backend/src/underwrite/dto/mode-c.dto.ts
  - 4. Code/b2b-api/backend/src/common/all-exceptions.filter.ts
  - 4. Code/b2b-api/backend/src/jobs/jobs.controller.ts
  - 4. Code/b2b-api/backend/src/jobs/jobs.service.ts
  - 4. Code/b2b-api/backend/src/jobs/jobs.worker.ts
  - 4. Code/b2b-api/backend/src/dev/dev.controller.ts
  - 4. Code/b2b-api/backend/src/dev/seed-roster.ts
  - 4. Code/b2b-api/backend/src/app.module.ts
  - 4. Code/b2b-api/backend/src/main.ts
  - 4. Code/b2b-api/backend/src/prisma/prisma.service.ts
  - 4. Code/b2b-api/backend/prisma/schema.prisma
findings:
  critical: 4
  warning: 8
  info: 4
  total: 16
status: issues_found
---

# Phase 9: Code Review Report

**Reviewed:** 2026-06-04T00:27:34Z
**Depth:** standard
**Files Reviewed:** 41 (the b2b-api backend security surface)
**Status:** issues_found

## Summary

This is a paid, multi-tenant, API-key-gated B2B underwriting API, so I weighted authentication, multi-tenancy/BOLA, and rate-limiting findings heavily. The core machine-caller surface (the `/v1/underwrite*`, `/v1/reports/:id`, `/v1/jobs/:id` routes) is genuinely well built: the global `ApiKeyGuard` is correctly ordered before the throttler, hash-at-rest + timing-safe comparison are implemented, the report/job BOLA queries put ownership (`account_id + env`) in the WHERE clause and return an indistinguishable 403, provenance is resolved server-side (never from caller input), the Plaid webhook guard enforces ES256 + body-hash + a 5-minute replay window over the public_tokens array, the `AllExceptionsFilter` does not leak stacks, dev/seed routes are NODE_ENV-gated, and no raw holdings/PII are persisted. `.env.local` is gitignored (only `.env.example` is tracked) and contains only a local dev DB URL.

However, the **subscriber/dashboard and key-lifecycle surface is the weak flank**, and it contains shipping-blocking defects:

1. The B2B `KeysController` (`/v1/keys`) is `@Public()` with **no replacement guard** — unauthenticated, attacker-chosen-`accountId` key minting, rotation, and revocation against any tenant.
2. Key **rotation grace is never enforced** — a rotated-out secret stays valid forever, not for the grace window.
3. The **per-IP rate-limit floor collapses to per-key** because `getTracker` returns `apiKeyId` for every throttler including `per-ip`, defeating the documented hybrid DoS floor.
4. The **subscriber session credential is a bare, guessable account-id** with no secret, so any party that learns/guesses a seeded account UUID gets full dashboard control of that tenant.

Plus several latent BOLA gaps (access-group `keyIds`, audit `apiKeyId` filter) that are not yet wired to a controller but are coded to leak cross-tenant the moment they are, and one input-validation logic bug (`prev_day_util`).

## Critical Issues

### CR-01: B2B `/v1/keys` controller is `@Public()` — unauthenticated key minting/revocation for any tenant

**File:** `4. Code/b2b-api/backend/src/keys/keys.controller.ts:31-47`
**Issue:** `KeysController` is decorated `@Public()` (so the global `ApiKeyGuard` skips it) and carries NO replacement guard (`SubscriberAuthGuard` is applied to `SubscriberController`, not this one). The route `POST /v1/keys` takes `accountId` straight from the request body and mints a live or sandbox key for it, and `DELETE /v1/keys/:id` / `:id/rotate` / `:id/disable` operate on any key id with no ownership check. The class comment says it is "expected to be reachable only behind the dashboard boundary / not registered in the public /v1 surface," but it IS registered at `@Controller('v1/keys')` inside `AppModule` with no network-level guard — `@ApiExcludeController()` only hides it from OpenAPI, it does not block routing. An anonymous caller can mint `sk_live_*` keys for an arbitrary `accountId`, or revoke/rotate any victim tenant's keys by id. This is a full authentication bypass on the most sensitive lifecycle surface.
**Fix:** Do not ship a `@Public()` key-mint route. Either delete `KeysController` entirely (the equivalent functionality already exists, correctly scoped, on `SubscriberController` behind `SubscriberAuthGuard`), or guard it with `@UseGuards(SubscriberAuthGuard)` and derive `accountId` from `req.subscriber.accountId` (never the body), exactly as `SubscriberController.generateKey` does:
```ts
@ApiExcludeController()
@Public() // opt out of ApiKeyGuard...
@UseGuards(SubscriberAuthGuard) // ...but require subscriber auth instead
@Controller('v1/keys')
export class KeysController {
  @Post()
  generate(@Req() req: SubscriberRequest, @Body() body: { env?: KeyEnv; ... }) {
    const accountId = req.subscriber!.accountId; // NOT body.accountId
    return this.keys.generate(accountId, { ... });
  }
  // every :id route must assertOwned(accountId, id) before mutating
}
```

### CR-02: Rotation grace window is never enforced — the rotated-out secret is valid forever

**File:** `4. Code/b2b-api/backend/src/keys/keys.service.ts:87-101` and `4. Code/b2b-api/backend/src/auth/api-key.registry.ts:53-66`
**Issue:** `rotate()` mints a replacement and calls `setKeyGrace(apiKeyId, now + graceMs)` but never transitions the old key's `status` away from `active`. `ApiKeyRegistry.resolveKey` only checks `record.status !== 'active'` and **never reads `graceUntil`** (the field is plumbed through `KeyRecord`/`toRecord` but is dead at the resolve path — `grep` confirms no caller reads it for an expiry decision, and no scheduled job disables expired-grace keys). Net effect: after rotation the OLD secret remains `active` and resolvable indefinitely — the grace window is a no-op and the key is never invalidated. This is a credential-lifetime / D-06 violation: a rotated (intended-to-expire) secret never stops working, so rotation provides no security benefit.
**Fix:** Enforce the grace expiry at the resolve path AND/OR mark the old key for disable. Minimal correct fix in `resolveKey`:
```ts
if (!record || record.status !== 'active') return null;
if (record.graceUntil && record.graceUntil.getTime() < Date.now()) {
  return null; // grace window lapsed — old rotated key no longer honored
}
```
Better: have `rotate()` set the old key to a terminal state when grace lapses (a scheduled sweep, or transition to `disabled` immediately and honor only within `graceUntil` via the resolve-path check above). Either way, the `graceUntil` value must gate resolution.

### CR-03: Per-IP rate-limit floor collapses to per-key — DoS floor defeated for authenticated callers

**File:** `4. Code/b2b-api/backend/src/ratelimit/api-key-throttler.guard.ts:45-50`
**Issue:** `getTracker` returns `r.apiKeyId ?? (ips ?? ip)` for **every** throttler, but it is invoked per-named-throttler — including the `per-ip` throttler. So for any authenticated request the `per-ip` counter is keyed by `per-ip:<apiKeyId>`, not by IP. The documented hybrid design (config comment lines 10-12, guard comment lines 26-27) is a coarse per-IP safety cap "underneath the per-key tiers" — but as written, a single IP holding N distinct API keys gets N× the per-IP allowance, and the per-IP floor never actually aggregates traffic by source IP. The `per-ip` cap therefore provides no real per-source DoS protection for the authenticated surface; it only re-implements a redundant per-key cap.
**Fix:** Make `getTracker` throttler-name-aware so `per-ip` always tracks by IP regardless of `apiKeyId`. `getTracker` receives the throttler name via the base class (or thread it through), e.g.:
```ts
protected async getTracker(req, name?: string): Promise<string> {
  const r = req as AuthedRequest & { ip?: string; ips?: string[] };
  const ip = r.ips?.length ? r.ips[0] : (r.ip ?? 'unknown');
  if (name === 'per-ip') return ip;            // per-IP floor: ALWAYS by IP
  return r.apiKeyId ?? ip;                       // tiers/burst: per-key, IP fallback
}
```
(Confirm the installed `@nestjs/throttler` version passes the throttler name to `getTracker`; if not, override `generateKey`/`handleRequest` to substitute the IP tracker for the `per-ip` named throttler.)

### CR-04: Subscriber session credential is a bare account-id (no secret) — tenant takeover by id guess/disclosure

**File:** `4. Code/b2b-api/backend/src/subscriber/subscriber-auth.guard.ts:56-76`
**Issue:** `SubscriberAuthGuard` treats the raw `X-Subscriber-Session: <accountId>` header value as the entire credential: it verifies only that the accountId EXISTS in the `accounts` table and then attaches it as the session scope. There is no secret, signature, or password — possession of (or a correct guess at) an account UUID grants full dashboard control of that tenant: mint/rotate/revoke its keys (CR-01 path notwithstanding, the subscriber routes themselves), change its subscription tier, and read its reports/usage. Seeded account ids are fixed, non-random demo UUIDs (`seed-roster.ts:53,66,76,85` — e.g. `11111111-1111-4111-8111-111111111111`), so they are trivially enumerable. The file's own NOTE concedes "a signed session token ... is the production upgrade," but this is the multi-tenant authorization boundary for every `/subscriber/*` mutation; an un-authenticated equality check on a public-shaped identifier is not an acceptable authn boundary even for the demo posture because the ids are guessable and grant cross-tenant control.
**Fix:** Require a real secret bound to the account, not the account id itself. At minimum issue a high-entropy, server-stored session token at sign-in (not the accountId), compare it timing-safe, and map token → accountId server-side; or mint a short-lived signed JWT and verify its signature. The header value must never BE the tenant identifier. If this must stay a demo stub, gate the entire `SubscriberController`/guard behind the same `NODE_ENV`/`DEV_ENDPOINTS_ENABLED` gate used for `/dev/*` so it cannot exist in a live build.

## Warnings

### WR-01: Access-group `keyIds` accept arbitrary cross-tenant key ids (latent BOLA)

**File:** `4. Code/b2b-api/backend/src/subscriber/subscriber.controller.ts:310-326`
**Issue:** `createAccessGroup` writes `keyIds: body.keyIds ?? []` straight to the row with no validation that each id belongs to the calling `accountId`. A subscriber can register another tenant's key ids into its own access group. While `reports.findOwned` still gates report reads by `account_id`, the access-group `keyIds` set becomes an unvalidated cross-tenant reference that downstream access-group-scoped logic (the `accessGroup` branch in `reports.repository.ts:65-67`, Plan 13 wiring) may trust. Defense-in-depth and BOLA discipline require the membership check at write time.
**Fix:** Validate every supplied key id is owned before persisting:
```ts
const ids = body.keyIds ?? [];
if (ids.length) {
  const owned = await this.prisma.apiKey.findMany({
    where: { id: { in: ids }, accountId }, select: { id: true },
  });
  if (owned.length !== ids.length) throw new ForbiddenException('key not found');
}
```

### WR-02: `AuditService.queryByAccount` apiKeyId filter is not ownership-checked (latent BOLA)

**File:** `4. Code/b2b-api/backend/src/audit/audit.service.ts:71-86`
**Issue:** When `filter.apiKeyId` is supplied, the query uses it directly (`apiKeyId: filter.apiKeyId`) instead of intersecting it with `ownKeyIds`. A caller passing another tenant's `apiKeyId` would read that tenant's audit rows — a cross-tenant disclosure. It is currently not reachable (no controller wires `queryByAccount` yet; it is reserved for Plan 13), so this is a latent defect, but it is coded to leak the moment it is wired and contradicts the method's own "tenant-scoped" docstring.
**Fix:** Constrain the supplied id to the owned set, never trust it alone:
```ts
where: {
  apiKeyId: { in: filter.apiKeyId
    ? ownKeyIds.filter((id) => id === filter.apiKeyId) // owned ∩ requested
    : ownKeyIds },
},
```

### WR-03: `prev_day_util` validated as `@IsInt() @Min(0)` but semantically a 0..1 fraction — only 0 is ever accepted

**File:** `4. Code/b2b-api/backend/src/underwrite/dto/mode-a.dto.ts:172-176` (consumed at `risk-input.adapter.ts:61`)
**Issue:** The field is documented "Optional previous-day utilisation (0..1)" and is passed to the compute as `prevDayUtil`, but it is constrained `@IsInt()`. A utilisation fraction is a non-integer in `(0,1)`; the only integer in `[0,1)` that passes is `0` (and `1`). Any realistic fractional utilisation (e.g. `0.6`) is rejected as a 422, and the credit adjustment that depends on it silently never engages for real inputs. This is a validation/logic mismatch that quietly disables a feature.
**Fix:** Use `@IsNumber()` with a `@Max(1)` bound:
```ts
@IsOptional()
@IsNumber()
@Min(0)
@Max(1)
prev_day_util?: number;
```

### WR-04: `envInt` rejects `0`, making rate limits/quotas un-zeroable and silently reverting to defaults

**File:** `4. Code/b2b-api/backend/src/ratelimit/throttler.config.ts:24-29`
**Issue:** `envInt` returns the fallback unless `n > 0`. Operators cannot set any limit to `0` (a hard kill-switch / "block this tier") via env — a `0` silently reverts to the built-in default (e.g. `RATE_LIMIT_BASE=0` becomes `6`). This is surprising and could leave a tier open when an operator believed they had disabled it. Same pattern would also reject negative values (correct) but the `> 0` is too strict for a limit that legitimately may be zero.
**Fix:** Accept `>= 0` for limits (keep `> 0` only where a zero is genuinely invalid, e.g. TTLs):
```ts
return Number.isFinite(n) && n >= 0 ? n : fallback;
```

### WR-05: `KeysService` constructor reads `KEY_ROTATION_GRACE_MS` once at instantiation; `Number(undefined)` is `NaN`

**File:** `4. Code/b2b-api/backend/src/keys/keys.service.ts:57-58`
**Issue:** `Number(process.env.KEY_ROTATION_GRACE_MS)` is `NaN` when unset; `Number.isFinite(NaN)` is `false`, so it correctly falls back to `DEFAULT_GRACE_MS` — that part is fine. The latent issue is this is read once in the constructor, so a value of `0` or empty is indistinguishable from unset, and the grace is not re-read per call. Combined with CR-02 (grace is never enforced anyway) this is currently moot, but once CR-02 is fixed the config should parse robustly. Minor robustness concern.
**Fix:** Parse explicitly and document that `0` is not honored (or honor it as "no grace"): `const raw = process.env.KEY_ROTATION_GRACE_MS; const parsed = raw ? Number(raw) : NaN;` then the existing guard. Acceptable as-is once CR-02 lands; flagging for consistency.

### WR-06: `findByPrefix` uses `findFirst` on a non-unique prefix — a prefix collision returns only one record, can cause a spurious 401

**File:** `4. Code/b2b-api/backend/src/auth/prisma-key-repo.ts:40-45`
**Issue:** `displayPrefix` is indexed but not `@unique` (only `hash` is unique). `findByPrefix` does `findFirst`, returning an arbitrary single row on a prefix collision. The 14-char prefix is `sk_<env>_` (9-11 fixed chars) plus only ~3-5 random base64url chars, so the random entropy in the prefix is far smaller than the comment claims ("32-byte body"). If two active keys share a prefix, `resolveKey` fetches one row, the hash compare fails for the other key's holder, and a VALID key is rejected (401). Low probability but a correctness/availability bug, and the comment's entropy reasoning is wrong.
**Fix:** Either lengthen the random portion of `displayPrefix` materially, or have `findByPrefix` return all matches and let the registry hash-compare each:
```ts
async findByPrefix(p: string): Promise<KeyRecord[]> {
  const rows = await this.prisma.apiKey.findMany({ where: { displayPrefix: p } });
  return rows.map((r) => this.toRecord(r));
}
// registry: pick the row whose hash timing-safe-matches
```

### WR-07: Idempotency mapping store is fire-and-forget with no await — a fast repeat can race and recompute

**File:** `4. Code/b2b-api/backend/src/idempotency/idempotency.interceptor.ts:71-77`
**Issue:** On a MISS the interceptor does `void this.idempotency.store(scope, reportId)` in a `tap` without awaiting. A second request with the same Idempotency-Key arriving before the async `store` commits will MISS again and recompute + persist a second report (and double-meter). The unique constraint prevents a duplicate mapping row but not the duplicate compute. The idempotency guarantee ("no recompute, no double-meter") is therefore not actually held under concurrency. Functionally the comment "no double-meter" overstates the guarantee.
**Fix:** This is partly inherent to the post-hoc design, but at minimum document that idempotency is best-effort under concurrency, or move the dedupe to an upfront `INSERT ... ON CONFLICT DO NOTHING` reservation keyed by (account, key) before compute so the second caller observes the reservation and waits/short-circuits. If best-effort is acceptable for v1, soften the docstring claims in `idempotency.service.ts:8-9` and `interceptor.ts:71`.

### WR-08: `prev_day_util` and `cash_value` defaults silently coerce — `summarize` trusts `dto.positions` shape but compute path can diverge

**File:** `4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts:185-190` and `risk-input.adapter.ts:50-54`
**Issue:** `summarize` sums `p.value` over all positions for `totalValue`, but `risk-input.adapter.toComputeInput` drops non-equity / tickerless positions from the compute universe entirely (`isEquityLike(p.type) || !p.ticker` returns early). The persisted `inputs_summary.totalValue` therefore includes value the engine did not actually treat as collateral, so the summary and the computed `credit_limit` are derived from different position sets. Not a security issue, but the `inputs_summary` is misleading (it implies the full portfolio backed the decision). Worth aligning so the summary reflects what was actually scored, or labeling it as "submitted total" vs "scored total."
**Fix:** Either compute `totalValue` from the same equity/cash universe the engine consumed, or rename the field to make clear it is the raw submitted total, not the scored collateral.

## Info

### IN-01: `resolveKey` contains dead/unreachable grace branch

**File:** `4. Code/b2b-api/backend/src/auth/api-key.registry.ts:59-63`
**Issue:** The block `if (!record || record.status !== 'active') { if (record && record.status !== 'active') return null; return null; }` has an inner conditional whose only outcome is `return null`, identical to the outer fallthrough. It is dead code, and its comment about `graceUntil` describes behavior that does not exist (see CR-02). Misleading.
**Fix:** Collapse to `if (!record || record.status !== 'active') return null;` and remove the inaccurate grace comment (or implement the grace check per CR-02).

### IN-02: `pollJob` audits with `subjectRef: id` — the job UUID, not a subject reference

**File:** `4. Code/b2b-api/backend/src/jobs/jobs.controller.ts:138-144`
**Issue:** The audit row for a job poll sets `subjectRef: id` (the job id). The audit `subjectRef` column is meant to carry the pseudonymous subject reference; storing the job id there is a minor semantic inconsistency that will confuse the audit browser (it mixes job ids and subject refs in one column). Not a leak (the job id is opaque), but inconsistent with every other audit call site which passes a real `subject_ref`.
**Fix:** Either add a dedicated field for the resource id, or pass the report's `subjectRef` (when resolved) and a separate identifier for the job.

### IN-03: `PLAID_CLIENT` factory silently returns a client with empty credentials

**File:** `4. Code/b2b-api/backend/src/plaid/plaid-client.provider.ts:25-38`
**Issue:** When `PLAID_CLIENT_ID`/`PLAID_SECRET` are unset the factory builds a client with empty-string credentials (`?? ''`). The comment says this is intentional (the demo must not hard-depend on live Plaid; a live call simply 400s). Acceptable for the demo, but in a live/production build this defers a misconfiguration to a runtime 400 deep in a webhook/ingest path rather than failing fast at boot. Consider a startup assertion when `NODE_ENV === 'production'`.
**Fix:** Optionally: `if (process.env.NODE_ENV === 'production' && (!clientId || !secret)) throw new Error('PLAID_CLIENT_ID/PLAID_SECRET required in production');`

### IN-04: `getUsage` aggregates an in-memory meter that resets on restart and is not multi-instance safe

**File:** `4. Code/b2b-api/backend/src/subscriber/subscriber.controller.ts:223-258` and `metering.service.ts:16-19`
**Issue:** The shadow meter is in-memory (a `Map`), so `/subscriber/usage` returns zero after any restart and is wrong under multiple instances. The code documents this as a known v1 limitation ("flagged here, not built"), and the output is explicitly labeled `simulated`/no real billing, so it is not a correctness blocker — recording it so the deferred persistence upgrade is tracked before any real billing is wired.
**Fix:** None required for v1 (documented). Ensure the deferred "periodic flush to a `meter` table" is on the pre-billing checklist before metering drives any charge.

---

_Reviewed: 2026-06-04T00:27:34Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
