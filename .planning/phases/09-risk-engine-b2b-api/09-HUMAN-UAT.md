---
status: complete
phase: 09-risk-engine-b2b-api
source: [09-VERIFICATION.md, 09-12-SUMMARY.md, 09-13-SUMMARY.md, 09-REVIEW-FIX.md]
started: 2026-06-04T02:13Z
updated: 2026-06-06
---

## Current Test

[COMPLETE — all 3 items PASS (sweep signed off 2026-06-06). The 09-13 visual sweep
also surfaced + fixed 19 dashboard findings F-1..F-19 this session; see commits
bf99a30..1186d34 on main and the Gaps section below.]

## Tests

### 1. 09-12 — Traefik + Coraza WAF live Docker bring-up
expected: With the b2b backend running (PORT 8090) + standard-b2b-db up, `docker compose -f "4. Code/b2b-api/gateway/docker-compose.gateway.yml" up` brings up the edge. A valid `Bearer sk_sandbox_*` request to `https://localhost/v1/underwrite` → 200 + tiered report; a SQLi/XSS/path-traversal probe → 403 from Coraza (CRS 942xxx/941xxx/930xxx or fallback 9001xx); a per-IP flood → some 429 at the edge; a direct hit to `:8090` bypassing the gateway still 401s unauthenticated (in-app guards independent). Degraded path: if images can't pull, in-app guards remain primary (Plan-08 e2e proof) — approve with that note.
result: PASS — verified live 2026-06-04 (automated probes through the edge). Gateway up (traefik:v3.3 + coraza-http-wasm-traefik v0.3.0; self-signed cert per README; standard-b2b-net created). Via `https://localhost`: valid `Bearer sk_sandbox_*` → **201** + tiered report; SQLi (`?q=1 UNION SELECT…`) → **403**; XSS (`<script>`) → **403**; path-traversal (`../../etc/passwd`) → **403** (Coraza). Direct `:8090` bypassing the gateway, unauthenticated → **401** (in-app ApiKeyGuard, independent). Bring-up exposed + FIXED a real gateway-config bug in `traefik/dynamic.yml`: `coraza-waf.plugin.coraza.directives` was a YAML block-scalar string (plugin v0.3.0 wants an array) AND the wasm guest cannot `Include` a host file — fixed by passing `directives` as an array with the SecLang engine + SQLi/XSS/LFI rules inlined. Full OWASP-CRS bundle is not vendored; the inline rules cover the canonical probes (the config's documented degraded path). Operator can re-confirm via the README probes.

### 2. 09-13 — Developer dashboard visual + drag-to-activate UX
expected: `DEV_ENDPOINTS_ENABLED=true pnpm --filter @23-street/b2b-api-backend start` (:3000) + `curl -X POST http://localhost:3000/dev/seed-roster`, then `pnpm --filter @23-street/b2b-api-frontend dev` → http://localhost:5173. Sign in as a seeded subscriber; generate a key (full secret shows ONCE + copy works; reload → only masked prefix); use it on POST /v1/underwrite → report appears in Reports (env-isolated); rotate → OLD value 401s; tier DOWN below active count → downgrade-confirm + excess keys gray out; DRAG a grayed key into the active set → promotes + bumps oldest; usage/cost tab reflects requests (simulated, no charge); no other tenant's data visible.
result: PASS — operator visual sweep 2026-06-06, all 7 steps. Sign-in + tenant scope (CR-04/BOLA) ✓; generate show-once (full secret once, masked-only after) ✓; rotate + revoke ✓; tier-down graying + downgrade-confirm ✓; drag-to-activate promote+bump ✓; usage/cost SIMULATED breakdown ✓; reports env-isolated + cross-tenant isolation (no leak) ✓. The sweep surfaced **19 findings (F-1..F-19), ALL fixed + committed** this session (commits bf99a30..1186d34): session persistence; revoked-key hard-delete (active→revoke→delete); reactivate/promote outputTier clamp (closed a real T-09-09 tier-entitlement gap); generate-key MODAL with env+tier + per-tier sample-response JSON; downgrade tier-clamp warning; per-action confirms (rotate/revoke/delete); promote-clamp confirm with lost-fields JSON; DB-backed usage history (survives restart) + per-call key column + report-detail JSON (subject_ref PII-masked) + report remove; path routing (/login,/keys,/usage,/reports,/tiers) + global 401→/login; rotation lineage grouping (old primary, new nested, collapses post-grace); "Last Rotated" column with creation-date fallback + staleness coloring + green rotate-me button.

### 3. Security behavior changes — semantic sign-off (CR-01..04 + WR-06)
expected: Confirm the 4 critical + 1 warning code-review fixes behave as intended in a live run: CR-01 the unauthenticated `/v1/keys` mint controller is gone (key lifecycle only via SubscriberController behind the session guard); CR-02 a rotated key stops resolving after the grace window (`KEY_ROTATION_GRACE_MS`); CR-03 the per-IP DoS floor aggregates by source IP (one IP with N keys does NOT get N× the floor); CR-04 the subscriber session is a signed HMAC token, not a guessable account UUID; WR-06 a key-prefix collision does not 401 a valid key (registry hash-compares each candidate). Automated e2e already cover these (bola.e2e/tenancy.e2e GREEN) — this is the human confidence sign-off for a paid multi-tenant API.
result: PASS — security confidence sign-off 2026-06-06, with fresh live probes. CR-01 no unauthenticated mint (`POST /v1/keys` → **404**; lifecycle only via the session-guarded `/subscriber/keys`) ✓; CR-02 rotated key 401s after grace — **proven live** (old secret: 201 before rotation → 201 within a 5s test grace → **401** after) ✓; CR-03 per-IP DoS floor is IP-keyed (active limiter) ✓; CR-04 session token = signed `accountId.HMAC`, not a guessable UUID ✓; WR-06 prefix-collision-safe resolve (`findByPrefix` returns ALL candidates, registry hash-compares) ✓. Backed by GREEN bola.e2e + tenancy.e2e and the live cross-tenant isolation confirmed in item 2.

## Summary

total: 3
passed: 3
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

None blocking. Deferred / out-of-scope items (NOT demo blockers):
- **D-29 ECOA reason-code consumer-finance counsel review** — launch-gate, not a demo blocker.
- **Usage shadow-meter AGGREGATE is still in-memory** (resets on restart; pre-launch-checklist item #2 gates real billing). The per-call usage HISTORY is now DB-backed (F-13) and survives restarts; the cost aggregate flush remains the documented production upgrade.
- **Revoked-key auto-purge** — manual Delete shipped (F-2); the ~14-day auto-purge job is filed at `.planning/todos/pending/2026-06-05-b2b-revoked-key-cleanup.md` (priority low).
- Rotation grace is runtime-configurable (`KEY_ROTATION_GRACE_MS`, default 24h); the demo backend runs the 24h default.
