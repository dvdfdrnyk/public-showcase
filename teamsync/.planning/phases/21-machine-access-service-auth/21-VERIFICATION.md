---
phase: 21-machine-access-service-auth
verified: 2026-07-25T04:00:00Z
status: human_needed
score: 9/9 must-haves verified (structurally + by passing tests)
overrides_applied: 0
human_verification:
  - test: "Settings 'Automated Access' toggle — visual/persistence check"
    expected: "Toggle renders OFF by default, has a clear consent caption, persists on/off across reload, and no control exists anywhere to change another account's flag."
    why_human: "Visual rendering + durable-persistence UX cannot be confirmed by grep/tsc; deferred by explicit operator instruction (21-05-SUMMARY.md) to the end-of-buildout manual sweep."
  - test: "Live dev-server UAT probes — cookie-replay + host-escalation"
    expected: "`uat-machine-cookie-replay.ts` and `uat-machine-host-escalation.ts` (code/scripts/) both PASS against a running `pnpm dev:fresh` server with a real HTTP round-trip (not just the in-process vitest suite)."
    why_human: "Requires starting a live dev server and making real HTTP calls — outside a verifier's read-only/no-side-effect constraint. Deferred by explicit operator instruction (21-09-SUMMARY.md)."
  - test: "First real GitHub device-flow enrollment"
    expected: "`pnpm tsx scripts/machine-credential.ts mint` completes a real device-code browser authorization for a real example-org org member, and the resulting credential is added as a row to `service-account-inventory.md` §1."
    why_human: "Requires a human to open a browser, enter a device code, and click Authorize on GitHub — cannot be automated or simulated as evidence. Deferred by explicit operator instruction (21-08-SUMMARY.md); zero credentials exist against a real owner as of this verification."
---

# Phase 21: Machine-Access — Delegated Service Auth (TeamSync side) Verification Report

**Phase Goal:** The m365-mcp MCP can read TeamSync headlessly on behalf of a GitHub-authenticated
org member (read-only v1), via opaque machine credentials that structurally cannot be replayed as a
human session — no login backdoor.

**Verified:** 2026-07-25
**Status:** human_needed (all code-level truths VERIFIED; three pre-approved operator-deferred items remain, tracked below — not code gaps)
**Re-verification:** No — initial verification (no prior `21-VERIFICATION.md` existed)

**Scope note honored:** This verification covers the TeamSync side only, per phase boundary. MCP-repo-side items (device-flow *client*, Windows DPAPI store, in-memory-only handling, agent-side prompt-injection enforcement, SR-09 credential binding) are out of scope and are not scored here — they are a separate effort in `example-org/m365-mcp`.

## Goal Achievement

### Observable Truths (the 8 assigned must-haves + ROADMAP SC-9)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | No machine credential can authenticate a Server-Component render or a browser cookie session | ✓ VERIFIED | Opaque `mc_<selector>_<verifier>` format, never a JWT (`code/src/lib/machine-auth.ts:34-127`). `getAuthedUser()` (`code/src/lib/auth.ts:191-194`) calls **only** `resolveUserFromToken` — no code path to `resolveMachineCaller`. ESLint `no-restricted-imports` guard (`code/eslint.config.mjs:65-83`) — **live-tested in this verification**: a throwaway `src/app/**/*.tsx` file importing `@/lib/machine-auth` fails `eslint` with the exact SR-02 message, confirmed and reverted. Negative tests: `machine-auth.test.ts` (cookie-replay via both `resolveUserFromToken` and `getAuthedUser`), `machine-access.acceptance.test.ts` §5.4#1 (same, via the real `/api/machine/tags` route). All pass. |
| 2 | Every machine-authenticated request resolves to a named human caller whose live Account status is revalidated on that request | ✓ VERIFIED | `resolveMachineCaller()` re-reads the owner `Account` from the DB on every call and rejects any `status !== 'active'` (`code/src/lib/machine-auth.ts:165-166`). `withAuth`'s machine branch always dispatches the handler with this live-read `caller` (`code/src/lib/auth.ts:122-127`), never a value cached in the credential. Tests: `machine-auth.test.ts` (pending/suspended/denied/deleted-owner transitions each yield `null`), `machine-access.acceptance.test.ts` §5.4#2 (same request re-run after each status flip, no MCP-side change). |
| 3 | No machine-reachable surface can return `github_oauth_token_enc`, `github_oauth_refresh_token_enc`, or `password_hash` | ✓ VERIFIED | `code/src/lib/machine-projection.ts` is a positive projection (`MACHINE_ACCOUNT_FIELDS`, lines 54-65) that never names these three fields — excluded by absence, not a denylist. `code/src/lib/machine-access.acceptance.test.ts` §5.4#4 plants literal secret values (`should-never-leak-access`/`refresh`, `bcrypt$should-never-leak`) on a synthetic account, walks all 7 allowlisted routes, and asserts the combined JSON response never contains any of the three field names or the planted values. Passing. |
| 4 | No machine credential can reach a host-admin capability, regardless of the caller's own role | ✓ VERIFIED | `isHostAdminRoute(path)` (`code/src/lib/machine-allowlist.ts:166-168`) takes **only a path parameter** — no role/user argument, so it structurally cannot be role-gated. `withAuth`'s machine branch calls it as an **independent second guard** (`code/src/lib/auth.ts:111-113`) even though `isAllowlisted` already excludes the same set internally. Spot-checked 4 of the 12 `HOST_ADMIN_ROUTES` entries against their actual route files — each independently gates `role !== 'host'` (`code/src/app/api/accounts/[id]/route.ts:35`, `.../auth/accounts/[id]/status/route.ts:11`, `.../admin/cron-status/route.ts:81`, `.../modules/share/[inboxNumber]/route.ts:74`), confirming the enumeration is accurate. Test: `machine-access.acceptance.test.ts` §5.4#3 mints a credential owned by a synthetic `role: 'host'` Account and asserts 403 on **every** `HOST_ADMIN_ROUTES` pattern. Passing. |
| 5 | No account's email or github_login is returned unless that account's opt-in flag is explicitly true | ✓ VERIFIED | `Account.machine_access_opt_in` — additive, `default: false`, never backfilled (`code/src/models/Account.ts:80,166`). `projectMachineAccount()` (`code/src/lib/machine-projection.ts:87-90`) strips `email`/`github_login` unless `machine_access_opt_in === true`; an absent field (pre-existing doc) is treated identically to `false`. Applied to the roster (`getMachineRoster`), and to embedded project members (`code/src/app/api/machine/projects/route.ts:48-57`, `.../projects/[id]/route.ts`). Self-only setter `setMachineAccessOptIn` (`code/src/lib/actions/machine-opt-in.ts:28-33`) keys strictly to `getAuthedUser()._id` — no id parameter exists, so cross-account writes are structurally impossible. Tests: `machine-projection.test.ts`, `machine-opt-in.test.ts`, `machine-access.acceptance.test.ts` §5.4#6 (opted-in vs. opted-out synthetic accounts). Passing. |
| 6 | Machine-authenticated requests are logged with auth method, acting credential id, and on-behalf-of caller, and a logging failure is not silently discarded | ✓ VERIFIED | `RequestLog` gained `auth_method`/`acting_credential_id`/`on_behalf_of`/`source_ip`/`outcome` (`code/src/models/RequestLog.ts:18-30`, indexed on `auth_method`). `logMachineCall()` (`code/src/lib/machine-audit.ts:56-97`) is `await`-ed in `withAuth`'s machine branch (`code/src/lib/auth.ts:133-144`) — contrast with the human path's deliberate fire-and-forget silent `.catch(()=>{})` two lines below it in the same file (lines 169-171), which is explicitly NOT used for machine calls. On a `RequestLog.create` failure, `logMachineCall` emits a structured `dual_write_failed` console record instead of swallowing it. Tests: `machine-audit.test.ts`, `machine-access.acceptance.test.ts` §5.4#8 (both the fidelity-fields assertion and a separate induced-write-failure test proving `dual_write_failed` surfaces and the request still succeeds). Passing. |
| 7 | v1 grants no write capability of any kind | ✓ VERIFIED | `isWriteMethod(method)` (`code/src/lib/machine-allowlist.ts:122-124`) flags any non-GET/HEAD method; checked **first**, before allowlist/host-admin checks, in `withAuth`'s machine branch (`code/src/lib/auth.ts:94-96`) → 403. Test: `machine-access.acceptance.test.ts` §5.4#12 iterates every `MACHINE_ALLOWLIST` pattern plus a fabricated route × all 4 write methods (POST/PATCH/PUT/DELETE) and asserts 403 in every case. Passing. |
| 8 | Credentials are minted ONLY out-of-band (operator CLI) — no HTTP/UI/env-flag minting path; the minting util is excluded from the production bundle | ✓ VERIFIED | `code/scripts/machine-credential.ts` (mint\|list\|revoke) lives outside `src/app/**` and is never imported by it or by `code/server.ts` — confirmed live: `grep -rn "machine-credential" src/app server.ts` and `grep -rnE "mintSecret" src/app server.ts` both return zero matches. Next's build only bundles `src/app/**` route trees plus what they import, and the esbuild `server.ts` bundle only includes what `server.ts` imports — neither ever reaches this script, so it is structurally excluded from both build artifacts (not merely by convention). The one `mintSecret` call reachable from `src/app` is `code/src/lib/machine-token-exchange.ts` (`src/lib/`, not `src/app/**`) — this is a **reissue for an already-authenticated, already-existing owner** presented via a valid refresh credential (`reissueAccessToken`, no owner/identity argument exists anywhere in that path — G-03 holds structurally), not a "mint for a new identity" HTTP surface. This distinction is deliberate, documented, and consistent with SR-17's "revocation prevents further access-token issuance" (which requires *some* reissue path to exist). |
| 9 (ROADMAP SC-9) | The 12-scenario §5.4 adversarial suite passes against synthetic accounts/data | ✓ VERIFIED | `code/src/lib/machine-access.acceptance.test.ts` — all 12 named scenarios present as `describe` blocks matching the spec's own numbering (cookie replay, deactivated caller, host escalation, blob exfiltration, prompt injection, consent gate, deny-by-default, audit fidelity ×2, GitHub boundary, revocation, no-persistence, write denial). **Ran the full suite live in this verification**: `pnpm exec vitest run` → 147 test files / 1275 tests passed, 0 failed (matches 21-09-SUMMARY.md's claimed count exactly). Also ran the 9 machine-specific test files in isolation (84/84 pass) and the 3 machine-route test files (15/15 pass). `tsc --noEmit` clean; `pnpm lint` 0 errors (11 pre-existing, unrelated warnings). |

**Score:** 9/9 truths verified structurally and by passing, independently-run tests.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `code/src/models/MachineCredential.ts` | Opaque, hashed-at-rest credential collection | ✓ VERIFIED | `selector`+`verifier_hash` (Buffer, never plaintext), `owner_account_id: ref Account`, `kind`/`scope`/`token_type`, TTL index on `expires_at`. |
| `code/src/lib/machine-auth.ts` | Partitioned resolver + opaque primitives | ✓ VERIFIED | `mintSecret`/`hashVerifier`/`verifierMatches`/`parseBearer`/`resolveMachineCaller`; zero imports from `@/lib/auth`; no `SignJWT`/`jwtVerify` anywhere (grep-confirmed). |
| `code/eslint.config.mjs` | Import-graph/lint guard | ✓ VERIFIED | Live-tested in this verification — fails the build with the SR-02 message on any `src/app/**` import of `@/lib/machine-auth`. |
| `code/src/lib/machine-allowlist.ts` | Checked-in endpoint allowlist, deny-by-default | ✓ VERIFIED | 7 GET routes (repo file/structure deferred per operator confirm — commented out with rationale); `HOST_ADMIN_ROUTES` (12) + `INSTALLATION_TOKEN_ROUTES` (6) enumerated from the real route tree, spot-checked accurate. |
| `code/src/lib/machine-projection.ts` | Positive projection + opt-in PII gate | ✓ VERIFIED | `MACHINE_ACCOUNT_FIELDS`, `getMachineRoster()`, `projectMachineAccount()`. |
| `code/src/models/Account.ts` (`machine_access_opt_in`) | Per-account opt-in, default false | ✓ VERIFIED | Additive boolean, `default: false`, no backfill migration exists. |
| `code/src/lib/machine-audit.ts` + `RequestLog.ts` | Never-swallow machine audit logger | ✓ VERIFIED | `logMachineCall()` awaited; `dual_write_failed` escape hatch on write failure. |
| `code/src/lib/machine-rate-limit.ts` | Per-credential rate limit + anomaly signal | ✓ VERIFIED | Atomic Mongo fixed-window counter; anomaly flip writes both a `console.log` and a durable `AuditLog` row (`machine_rate_anomaly_detected`, wired in plan 21-09). |
| `code/src/app/api/machine/**` (7 routes) | Machine read surface | ✓ VERIFIED | All 7 allowlist entries have exactly one matching route file; each delegates to an existing lib-gate (no route reimplements projection/auth). |
| `code/src/lib/machine-content.ts` | Untrusted-content envelope (SR-08, TeamSync slice) | ✓ VERIFIED | `fenceUntrusted()` wraps Issue title/body on the two content-bearing routes; tested via §5.4#5 (embedded-instruction body returned as structured data, never a bare string). |
| `code/scripts/machine-credential.ts` | Operator-only mint\|list\|revoke CLI | ✓ VERIFIED | Outside `src/app/**`/`server.ts`'s import graph — grep-confirmed zero references from either build surface. |
| `code/src/lib/device-flow.ts` + `machine-token-exchange.ts` | Device-flow enrollment + reissue-only refresh exchange | ✓ VERIFIED | Injectable transport seam (18 offline tests); reissue path takes no identity argument. |
| `service-account-inventory.md` + `machine-credential-revocation-runbook.md` | SR-15/SR-16 governance artifacts | ✓ VERIFIED, committed | Both committed in `76cce68`. Inventory correctly shows zero rows (no real credential minted yet) — consistent, not a gap. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `withAuth` (`auth.ts`) | `resolveMachineCaller` (`machine-auth.ts`) | Bearer-header branch | ✓ WIRED | The ONE call site in the file; confirmed by reading `auth.ts:73-147`. |
| `withAuth` machine branch | `isWriteMethod`/`isAllowlisted`/`isHostAdminRoute` | Ordered guard chain | ✓ WIRED | Guard order matches the threat model 1:1 (write-denial → deny-by-default → host-admin → rate-limit → handler → audit). |
| `withAuth` machine branch | `overRateLimit`/`bumpLastUsed` | Direct calls | ✓ WIRED | 429 returned on limit-exceeded; `last_used_at` bumped on every accepted call. |
| `withAuth` machine branch | `logMachineCall` | `await`-ed, post-handler | ✓ WIRED | Confirmed awaited (not fire-and-forget) — the property the spec's T-08 threat targets. |
| `/api/machine/**` routes | `getMachineRoster`/`projectMachineAccount` | Direct import | ✓ WIRED | No route queries `Account` directly. |
| `/api/machine/*/inbox*` routes | `withFreshToken(caller's own Account)` | Reuse of Plan 17-02 lib-gate (`listIssues`/`getIssue`/`searchMyInbox`) | ✓ WIRED | Confirmed via grep — every GitHub call in `inbox/issues.ts`/`inbox/search.ts` is wrapped in `withFreshToken`; `getInstallationOctokit` is never called from any machine route. |
| Settings page toggle | `setMachineAccessOptIn` | Server Action | ✓ WIRED | `settings/page.tsx` imports and calls the action directly; keyed to session subject only. |

### Requirements Coverage

All 18 SR requirements (SR-01…SR-18) declared in phase plan frontmatters map to implemented, tested code as enumerated above. SR-09 (MCP-side credential binding) is explicitly out of scope for this repo per `21-CONTEXT.md` and is not scored here. No orphaned requirements found against `21-CONTEXT.md`'s success-criteria list.

### Anti-Patterns Found

None blocking. Scanned all Phase-21-touched files for `TBD`/`FIXME`/`XXX`/`TODO`/`HACK`/`PLACEHOLDER` and hardcoded-empty patterns — the only hits are (a) pre-existing, unrelated `'system'`-account placeholder comments in `Account.ts` and (b) legitimate HTML `placeholder=` input attributes in `settings/page.tsx` (name/color/URL/time-field hints) and one documentation comment in `verify-service-account-inventory.ts` describing intentional placeholder-row skipping. No `[CONFIRM-BEFORE-EXECUTION]` markers remain in shipped code — both were resolved and the resolution is recorded in `03-Sign-Off-Review.md`.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full repo test suite green | `pnpm exec vitest run` (from `code/`) | 147 files / 1275 tests pass, 0 failed | ✓ PASS |
| Machine-specific test files in isolation | `pnpm exec vitest run src/lib/machine-*.test.ts src/lib/auth.machine-branch.test.ts src/lib/device-flow.test.ts src/lib/machine-access.acceptance.test.ts src/lib/actions/machine-opt-in.test.ts` | 9 files / 84 tests pass | ✓ PASS |
| Machine API route tests | `pnpm exec vitest run src/app/api/machine` | 3 files / 15 tests pass | ✓ PASS |
| Type-check clean | `pnpm exec tsc --noEmit` | No output (clean) | ✓ PASS |
| Lint clean | `pnpm lint` | 0 errors, 11 pre-existing unrelated warnings | ✓ PASS |
| ESLint import-partition guard actually fires | Live-injected `@/lib/machine-auth` import into a throwaway `src/app/**/*.tsx` file, ran `eslint`, reverted | 1 error, exact SR-02 message | ✓ PASS |
| No HTTP/bundle minting path | `grep -rn "machine-credential" src/app server.ts`; `grep -rnE "mintSecret" src/app server.ts` | Zero matches both | ✓ PASS |
| Host-admin route enumeration accuracy | Spot-checked 4/12 `HOST_ADMIN_ROUTES` entries against their route files | All 4 independently gate `role !== 'host'` | ✓ PASS |

### Probe Execution

No `scripts/*/tests/probe-*.sh` convention exists in this repo for this phase; the phase's own probes are the two live UAT scripts (`code/scripts/uat-machine-host-escalation.ts`, `code/scripts/uat-machine-cookie-replay.ts`), which require a running dev server. Per this phase's own documented gate and the operator's standing batched-manual-sweep convention, live execution of these two scripts is deferred to the operator — see Human Verification below. This verifier did not start a dev server (outside the read-only/no-side-effect constraint), so these are NOT counted as passed automated evidence; they are listed as outstanding human verification.

### Human Verification Required

### 1. Settings "Automated Access" toggle — visual/persistence check

**Test:** Start `pnpm dev:fresh` (hard-reload the tab after), sign in, open `/settings`, confirm the new "Automated Access" section renders with a single toggle, OFF by default, with an explanatory caption. Toggle on, reload, confirm it persists; toggle off, confirm it persists off. Confirm there is no control anywhere to change another account's flag.
**Expected:** Toggle behaves exactly as described; durable across reload.
**Why human:** Visual rendering and durable cross-reload persistence cannot be confirmed by static analysis; explicitly deferred by the operator to the end-of-buildout manual sweep (21-05-SUMMARY.md).

### 2. Live dev-server UAT probes

**Test:** `pnpm --dir code dev:fresh`, then `pnpm tsx scripts/uat-machine-host-escalation.ts` and `pnpm tsx scripts/uat-machine-cookie-replay.ts` from `code/`.
**Expected:** Both scripts report PASS for every scenario against a real, running server (not the in-process vitest mocks).
**Why human:** Requires starting and probing a live server process — outside a read-only verifier's constraints; explicitly deferred to the operator's batched sweep (21-09-SUMMARY.md).

### 3. First real GitHub device-flow enrollment

**Test:** `pnpm tsx scripts/machine-credential.ts mint` (from `code/`), after confirming Device Flow is enabled on the `teamsync-app` web OAuth App and `GITHUB_OAUTH_CLIENT_ID` is set.
**Expected:** A real credential is minted against a real example-org org member's Account; the operator then adds a row to `service-account-inventory.md` §1.
**Why human:** Requires a human to complete a browser device-code authorization — cannot be simulated as evidence of real-world enrollment. Zero credentials exist against a real owner as of this verification (correct current state, not a gap).

### Deferred Items (pre-approved, tracked, not gaps)

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | 21-05 settings-toggle live visual verification | Deferred to operator sweep | `21-05-SUMMARY.md` "Deferred Checkpoint" section; automated self-checks (tsc/lint/targeted+full test suite) all passed. |
| 2 | Live dev-server UAT probe runs + first real device-flow enrollment | Deferred to operator sweep | `21-08-SUMMARY.md` / `21-09-SUMMARY.md` "User Setup Required" sections; requires the web OAuth App's Device Flow setting (a GitHub dashboard toggle, not in git) and a real human authorization. |
| 3 | Repo file/structure read routes (candidate allowlist entries 8-9) | Deferred out of v1 by operator confirm | `code/src/lib/machine-allowlist.ts:72-77` (commented-out entries with rationale); `03-Sign-Off-Review.md` Appendix (a). |
| 4 | GATE-4 (writes), GATE-5 (model-provider assessment), GATE-6 (counsel) | Deferred per signed-off gate dispositions | `02-Followup-Gate-Disposition.md`; `03-Sign-Off-Review.md` §E; tracked in `.planning/todos/pending/2026-07-24-mcp-teamsync-access-gates-4-5-6-resurface.md`. |

### Process/Governance Observation (informational — not scored against the assigned must-haves)

The authorizing chain for this build (`01-Security-Discussion-And-Build-Spec.md`, `02-Followup-Gate-Disposition.md`, `03-Sign-Off-Review.md` — the documents recording that David, as "the project's final approver," signed off Wave 2/3 execution, overriding the generic owner/delegate routing named in `CLAUDE.md`'s Non-Negotiables) are **currently untracked in git** (`git status` shows all three as `??`), unlike `service-account-inventory.md` and `machine-credential-revocation-runbook.md`, which ARE committed (`76cce68`). This means the durable audit record of *who approved minting capability, and on what authority* currently exists only in the working directory, not in version-control history. This is flagged for the operator's awareness — it does not affect any of the 9 scored truths above, and no real credential has been minted against a live owner in this build (every credential used anywhere in Phase 21's tests/scripts is synthetic), so no actual "credential minted without a committed approval record" scenario has occurred. Recommend committing the three CISO documents (or noting an intentional reason they're excluded, e.g. distribution-control per their own "Internal only — do not distribute externally" header) before or alongside the first real `mint` run.

### Gaps Summary

No must-have truth failed. All 8 assigned truths plus the ROADMAP's 9th success criterion (the 12-scenario adversarial suite) are structurally verified in the codebase and pass when the tests are independently re-run (not merely trusted from SUMMARY.md claims — `tsc --noEmit`, the full 147-file/1275-test suite, the 9 machine-specific test files in isolation, and a live ESLint-guard injection test were all executed fresh in this verification session). The three items listed under Human Verification are pre-approved, explicitly-documented operator deferrals (visual toggle check, live dev-server probes, first real device-flow enrollment) — consistent with this project's standing "batch manual verifies global sweep" convention — and are the reason for `status: human_needed` rather than `passed`, per the verification workflow's own rule that human-verification items take priority over an otherwise-clean score.

---

*Verified: 2026-07-25*
*Verifier: Claude (gsd-verifier)*
