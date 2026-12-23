# Phase 21: Machine-Access — Delegated Service Auth (TeamSync side) - Research

**Researched:** 2026-07-24
**Domain:** Application auth / authorization — a NET-NEW machine (Bearer, non-JWT) auth surface bolted onto an existing GitHub-OAuth-cookie session model, structurally partitioned from it.
**Confidence:** HIGH on reuse points (verified against `main` this session), MEDIUM on two architectural reconciliations (enrollment-vs-mint boundary; per-credential rate-limit substrate) — both flagged in Assumptions Log.

> **Scope note.** The security *design* is already research-complete in the authoritative spec
> (`…/01-Security-Discussion-And-Build-Spec.md`): SR-01…18, G-01…12, T-01…12, §5.4 acceptance suite.
> This document does NOT re-derive the threat model. It answers **"how do I build each SR against
> THIS codebase, what do I reuse, and where are the landmines."** Where this file and the spec
> differ, **the spec wins**.

---

<user_constraints>
## User Constraints (from 21-CONTEXT.md)

### Locked Decisions (transcribed from spec §2.1 D-1…D-17 + gate disposition — spec IDs preserved)

- **D-6: Machine credentials are opaque, hashed-at-rest, DB-backed secrets — NOT JWTs.** The control the "no login backdoor" constraint depends on. A JWT-format credential is cookie-replayable → recreates the 410'd login endpoint. → SR-01, G-01.
- **D-3 / D-4: On-behalf-of delegation via GitHub OAuth device flow, per user.** Reuses `verifyOrgMembership` + `getPrimaryVerifiedEmail` verbatim. Caller's own status/role enforced per call. → SR-03, SR-04.
- **Resolver partition:** `resolveUserFromToken` (`code/src/lib/auth.ts:32`) is type-blind and shared by `withAuth` + `getAuthedUser`. The machine path uses a SEPARATE resolver; the human JWT-cookie path is unchanged. → SR-02, G-02.
- **D-8: Scope = caller perms ∩ machine allowlist; host-admin excluded permanently** for every credential incl. a host's own. `SystemConfig` excluded. → SR-05, G-07.
- **D-7 / D-17-schema: short-lived access token + longer-lived refresh; revocation = row delete; bounded access-token lifetime.** → SR-17.
- **D-9: `github_login` handle IS available (needed for @-mentions); the OAuth token blobs are NEVER returned** on any machine surface. → SR-06, G-06.
- **D-10: per-account opt-in toggle, DEFAULT OFF, gating that account's email + handle** — not backfilled; self-settable only. → SR-10, G-10.
- **Key separation:** `GITHUB_OAUTH_ENC_KEY` unreachable by any machine credential. → SR-07.
- **D-12: pass-through only; the MCP persists no TeamSync data** (MCP-side; TeamSync serves minimized fields). → SR-11.
- **D-13: route ALL tiers (incl. GitHub-backed data) through TeamSync; MCP holds no GitHub credential of its own.** Proxied reads use the caller's own user-to-server token. → SR-14, G-08.
- **D-17: harden machine-call audit** — auth method, acting credential id, on-behalf-of caller, source IP; no silent discard; per-credential rate limiting + anomaly alert + `last_used_at`; pin `algorithms:['HS256']` on the human `jwtVerify`. → SR-12, SR-13.
- **D-5 / D-16: reusable, endpoint-allowlisted service identity WITH a named accountable human owner; owner departure forces reassign-or-revoke; per-service registration.** → SR-15, SR-16.
- **D-18: out-of-band minting only** — operator CLI; no HTTP route / admin UI / env-flag; excluded from prod bundle. → SR-18, G-03, G-11.

### Gate Dispositions (from 02-Followup-Gate-Disposition.md)
- **GATE-1 = RESOLVED: local per-user for v1** (managed AWS host deferred).
- **GATE-2 = RESOLVED: Windows DPAPI / OS keychain** for the local MCP's refresh credential (MCP-side).
- **GATE-3 = N/A for v1.**
- **GATE-4 (writes) = DEFERRED**, **GATE-5 (model-provider assessment) = DEFERRED**, **GATE-6 (counsel) = DEFERRED** → build to the stricter (breach-notifiable) reading meanwhile.

### Claude's Discretion
- The concrete shape of the machine-credential collection fields (within SR-01's required set), the wire format of the opaque secret, the exact rate-limit substrate, and the enforcement mechanism for the resolver partition (lint vs test vs both) are implementation choices — recommendations below.

### Deferred Ideas (OUT OF SCOPE — do not plan)
- **All writes** (GATE-4). v1 grants no write capability; schema must *accommodate* writes (D-14) but no write scope is issued.
- **The MCP-repo side** entirely (device-flow client, Windows DPAPI store, in-memory handling, SR-08/G-05 untrusted-content fencing enforcement, SR-09 credential binding) — separate effort in `example-org/m365-mcp`. TeamSync should *label* content as untrusted where it serves it (a small TeamSync-side slice of SR-08), but the agent-side enforcement is MCP-side.
- Managed AWS host + network-path restriction; formal model-provider assessment; counsel determination.

> **EXECUTION IS GATED.** The spec is `DRAFT — awaiting the owner (or a delegate) sign-off`. Plan freely; do NOT execute any plan that mints/issues a credential until sign-off is on record.
</user_constraints>

---

<phase_requirements>
## Phase Requirements (TeamSync-side SR IDs — planner maps these to plans)

| ID | Behavior (spec §5.2, abbreviated) | Research Support (where/how to build it) |
|----|-----------------------------------|-------------------------------------------|
| SR-01 | Opaque ≥256-bit CSPRNG secret, hashed-at-rest, dedicated collection (id, owner ref, kind, scope, expires_at, revoked_at, last_used_at, created_by) | New `MachineCredential` model; `crypto.randomBytes(32)` + `crypto.createHash('sha256')` (built-ins, NO new dep). §Standard Stack, §Code Examples |
| SR-02 | Dedicated machine resolver; no import path from `getAuthedUser`/SSR/UI | New `lib/machine-auth.ts` resolver never imported by `auth.ts`'s `getAuthedUser`; eslint `no-restricted-imports` guard + negative test. §Pattern 2 |
| SR-03 | Device-flow, per-user; reuse `verifyOrgMembership` + `getPrimaryVerifiedEmail` unchanged; every request → one named human | Reuse `code/src/lib/github-app.ts` gates verbatim; adapt device-flow ceremony from the TeamSync CLI's GitHub App auth module. §Pattern 3, §Open Q1 |
| SR-04 | Live per-request revalidation: caller `status==='active'`, `role` re-read from DB | Machine resolver re-loads the owner `Account` every request (mirror `resolveUserFromToken:51-56`). §Pattern 2 |
| SR-05 | Scope = caller perms ∩ checked-in allowlist; host-admin excluded for all; `SystemConfig` excluded; deny-by-default | Checked-in allowlist module + deny-by-default in machine branch; host-admin exclusion is *unconditional* (not `role`-gated). §Pattern 4, route enumeration below |
| SR-06 | No machine surface returns `github_oauth_token_enc` / `_refresh_token_enc` / `password_hash`; positive projection everywhere | Extend the `lib/accounts.ts:36` positive-projection pattern to every machine read; a machine-facing serializer guard. §Don't Hand-Roll |
| SR-07 | `GITHUB_OAUTH_ENC_KEY` unreachable by any machine credential / MCP | No allowlisted route derives/returns key; MCP env holds no key (MCP-side). §Security Domain |
| SR-08 | (TeamSync slice) label human-authored content as untrusted where served | Add explicit `untrusted: true` / delimiter envelope on machine content responses. Agent-side enforcement is MCP-side (out of scope). §Open Q3 |
| SR-10 | Per-account boolean gating `email` + `github_login`; default false; not backfilled; self-settable only | Additive `machine_access_opt_in` on `Account` (default false; absent-reads-false → no backfill needed); self-only PATCH. §Pattern 5, §Pitfall 4 |
| SR-11 | Minimum fields per endpoint; documented field list per allowlisted route | Positive projection per machine endpoint. §Don't Hand-Roll |
| SR-12 | Log auth method / acting credential id / on-behalf-of / source IP / outcome; no silent discard on machine calls | Extend `RequestLog` (additive fields); machine branch must NOT `.catch(()=>{})`. §Pattern 6, §Pitfall 2 + 5 |
| SR-13 | Per-credential rate limit (429), volume-anomaly alert, `last_used_at`; pin `algorithms:['HS256']` on `jwtVerify` | No rate-lib exists → least-dep MongoDB fixed-window counter; one-line jwtVerify hardening. §Pattern 7, §Open Q2 |
| SR-14 | Proxied GitHub reads use caller's own user-to-server token, never installation token | `withFreshToken(user, …)` already does this (repo/file route). EXCLUDE installation-token routes from allowlist (list below). §Pattern 4, §Pitfall 3 |
| SR-15 | Named owner; owner-deactivation → reassign-or-revoke; written revocation runbook | `created_by` + `owner` refs on credential; runbook doc referenced from `incident_response.md`. §Governance |
| SR-16 | Service-account inventory (owner, scope, service, approval, issue date); per-service registration; owner approves each | Inventory as checked-in data/collection; CLI `list`. §Governance |
| SR-17 | Short-lived access + revocable refresh (row delete blocks reissue); no MCP persistence | Two-token model on `MachineCredential`; refresh-exchange endpoint (NOT a mint endpoint). §Pattern 3, §Open Q1 |
| SR-18 | Mint only via operator CLI; no HTTP/UI/env-flag; excluded from prod bundle | CLI in `code/scripts/` (tsx, never imported by `app/` or `server.ts`). §Pattern 8, §Pitfall 6 |
| GATE-4 | v1 grants NO write capability; every mutating route refuses a v1 credential | Machine branch denies all non-GET methods unconditionally. §Pattern 4 |

*SR-09 (MCP credential binding) is entirely MCP-side — out of this phase.*
</phase_requirements>

---

## Project Constraints (from CLAUDE.md)

| Directive | Impact on this phase |
|-----------|----------------------|
| **pnpm ONLY** — never `npm`/`npx --yes`/`yarn`/`bun` | Any install uses `pnpm add`. Operator CLI runs via `pnpm tsx scripts/…` (existing convention), not `npx`. |
| **7-day supply-chain cooldown is BINDING** (priority over task completion; never lower/route-around/self-approve) | **This phase needs NO new runtime dependency** (see Package Legitimacy Audit). If a plan proposes one, STOP and report — do not assume. |
| **Code lives in `code/`** | All paths below are under `code/`. |
| **Memory sub-tags** (the memory sub-tags file) | Only relevant if this session writes a memory; not a build constraint. |
| **Test-auth must stay out-of-band** (memory "no test auth backdoor in build") | The §5.4 adversarial suite must mint synthetic credentials via test utilities / the operator CLI — never via a shippable endpoint. Reinforces SR-18/G-03. |

---

## Summary

Phase 21 adds TeamSync's **first non-cookie authentication surface**: an `Authorization: Bearer <opaque>` path for the m365-mcp MCP, acting on behalf of a GitHub-authenticated org member. The entire security design is locked by the spec; the engineering job is to build it against a codebase whose auth is deliberately single-resolver and cookie-only. The single highest-consequence correctness property is **structural non-replayability**: because `resolveUserFromToken` (`auth.ts:32`) is type-blind and shared with the SSR render path (`getAuthedUser`), any long-lived JWT is a full browser session. The spec's answer — opaque, hashed, DB-backed credentials resolved by a **separate** resolver — makes the partition a property of the credential *format*, not a check a refactor can drop.

**Good news for the plan: nearly everything reuses existing, verified code and needs zero new dependencies.** CSPRNG + hashing + constant-time compare are Node built-ins (`crypto.randomBytes`, `createHash('sha256')`, `timingSafeEqual` — all confirmed present). The org + verified-email gates (`verifyOrgMembership`, `getPrimaryVerifiedEmail`) are production-proven in `github-app.ts` and reused *verbatim*. The device-flow ceremony has a complete dep-free reference implementation in the TeamSync CLI's GitHub App auth module (request/poll/classify/refresh with an injectable transport seam) to adapt into `code/src`. The positive-projection privacy pattern (`accounts.ts:36`) is exactly what SR-06/SR-11 extend. Caller's-own-token proxying (SR-14) is *already* the pattern at `repo/file/route.ts:97` via `withFreshToken`. The host-admin gate pattern (`if (user.role !== 'host') 403`) shows where privilege boundaries live.

The three genuinely net-new builds are: (1) the `MachineCredential` model + opaque-secret lifecycle (SR-01/17), (2) the machine resolver + `withAuth` Bearer branch + import-partition guard (SR-02), and (3) the checked-in endpoint allowlist with deny-by-default and unconditional host-admin/write exclusion (SR-05/GATE-4). Two areas need a decision the planner should lock early: the **enrollment-vs-mint boundary** (how the device flow and the "no HTTP mint" rule reconcile — recommended reading below) and the **rate-limit substrate** (none exists; recommend a least-dep MongoDB fixed-window counter given the App Runner `min=max=1` single-instance topology).

**Primary recommendation:** Build a self-contained `lib/machine-auth.ts` (resolver + hashing + Bearer extraction) that NEVER imports and is NEVER imported by `getAuthedUser`; enforce the partition with an eslint `no-restricted-imports` rule (built-in, no new dep) plus a real integration test proving a valid machine credential fails both an API route AND an SSR render; and drive minting through an operator `tsx` CLI in `code/scripts/` that runs the device flow, re-uses the two existing GitHub gates, and writes only a SHA-256 hash. Add no runtime dependency.

## Primary recommendation (one-liner)

Reuse the four verified seams (`github-app.ts` gates, `gh-app-auth.cjs` device flow, `accounts.ts` positive projection, `withFreshToken` caller-token proxying); build the opaque-credential model, the partitioned resolver, and the allowlist as net-new with **only Node built-ins**; enforce SR-02 with eslint `no-restricted-imports` + a negative integration test.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Opaque credential mint/hash/store (SR-01/17) | API/Backend (operator CLI, out-of-band) | Database (`MachineCredential` collection) | Minting is out-of-band (SR-18); the credential lives only as a hash in Mongo. |
| Bearer credential resolution (SR-02/04) | API/Backend (`withAuth` machine branch) | Database (live owner `Account` re-read) | Resolution belongs in the request path only — never SSR/UI (G-02). |
| Device-flow enrollment (SR-03) | API/Backend (operator CLI) | External (GitHub device-code endpoints) | Reuses existing org/email gates; browser step is the human authorizing on github.com. |
| Endpoint allowlist + intersection scope (SR-05) | API/Backend (checked-in data + machine branch) | — | Authorization is a single policy decision point in TeamSync (G-12). |
| PII opt-in gate (SR-10) | API/Backend (read serializers) | Database (`Account.machine_access_opt_in`) | Second authorization axis enforced server-side at every machine read. |
| Proxied GitHub reads (SR-14) | API/Backend (`withFreshToken`) | External (GitHub, caller's user token) | Caller's own token preserves per-caller authz at the GitHub boundary. |
| Audit + rate limit (SR-12/13) | API/Backend (`withAuth` machine branch) | Database (`RequestLog`, rate counter) | The audit trail is the *only* oversight control for a non-human identity. |
| Untrusted-content labelling (SR-08 TeamSync slice) | API/Backend (content serializers) | — | Agent-side enforcement is MCP-side (out of scope). |

---

## Standard Stack

### Core — everything is already installed (verified in `code/package.json`, `node -e` this session)

| Library | Version | Purpose | Why Standard (for THIS phase) |
|---------|---------|---------|-------------------------------|
| `node:crypto` (built-in) | Node 20 | CSPRNG (`randomBytes`), hashing (`createHash('sha256')`), constant-time compare (`timingSafeEqual`) | `[VERIFIED: node -e]` all four functions present. For a **high-entropy** (256-bit) secret, a fast SHA-256 is the correct at-rest hash — bcrypt/scrypt/argon2 exist to slow down brute force of *low-entropy* passwords; they are the wrong tool here. |
| `mongoose` | 9.3.0 | `MachineCredential` model, `Account` field, `RequestLog` extension | `[VERIFIED: package.json]` The whole persistence layer is Mongoose already. |
| `jose` | 6.2.1 | The human JWT path (untouched); SR-13 `jwtVerify` algorithm pin | `[VERIFIED: package.json]` Already used at `auth.ts:40`. Machine credentials are NOT jose tokens. |
| `zod` | 3.23.8 | Input validation on the (refresh-exchange) machine endpoint + CLI args | `[VERIFIED: package.json]` Existing validation dep. |
| `@octokit/rest` / `@octokit/app` | 22.0.1 / 16.1.2 | Reused via `github-app.ts` for `verifyOrgMembership` + `getPrimaryVerifiedEmail` + caller-token reads | `[VERIFIED: package.json]` No new GitHub client needed. |

### Supporting — existing code modules reused (NOT libraries)

| Module | Path | Reused for | Notes |
|--------|------|-----------|-------|
| org + email gates | `code/src/lib/github-app.ts:213` (`verifyOrgMembership`), `:236` (`getPrimaryVerifiedEmail`) | SR-03 enrollment gating | Reuse **verbatim** (spec D-4). Also `refreshUserToken:133`, `withFreshToken:348` for SR-14. |
| device-flow ceremony | the TeamSync CLI's GitHub App auth module (`requestDeviceCode:118`, `classifyPollResponse:160`, `pollForToken:192`, `refreshAccessToken:226`) | SR-03 enrollment CLI | **Reference to adapt**, not import — it's a CJS CLI with keychain/git-credential storage (MCP concerns). Copy the pure state-machine (has an injectable `deps.post` seam → unit-testable offline). |
| positive projection | `code/src/lib/accounts.ts:36` (`getAllAccounts`) | SR-06/SR-11 | The allowlist-of-fields pattern is exactly the model to extend; add opt-in gating on `email`/`github_login`. |
| AES-GCM token crypto | `code/src/lib/encryption.ts` (`encryptToken`/`decryptToken`, `GITHUB_OAUTH_ENC_KEY`) | SR-07 boundary | Do NOT expose this key path to any machine route. |
| host-admin gate pattern | `code/src/app/api/auth/accounts/[id]/status/route.ts:11` | SR-05 boundary reference | Shows every host-admin route uses `if (user.role !== 'host') 403`; the allowlist must exclude these routes *unconditionally* (not merely require host). |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| SHA-256 at-rest hash | scrypt/argon2 | Unnecessary CPU per request; high-entropy secrets don't need a slow KDF. SHA-256 keeps the hot resolver path fast. |
| MongoDB fixed-window rate counter | In-memory `Map` counter | In-memory works given App Runner `min=max=1` (single instance, HOST-03) BUT loses state on every deploy/restart and can't feed anomaly alerting durably. Mongo counter is auditable + survives restarts. See Open Q2. |
| eslint `no-restricted-imports` for SR-02 | `dependency-cruiser` import-graph assertion | dependency-cruiser is a **NEW dev dependency** → 7-day cooldown risk. eslint's built-in rule needs no new dep. Prefer eslint + a runtime negative test. |

**Installation:** none required. If any plan claims otherwise, STOP (CLAUDE.md 7-day cooldown is binding).

**Version verification:** all packages above already resident in `code/package.json` (verified this session); no registry fetch needed because nothing new is installed.

## Package Legitimacy Audit

**No external packages are installed by this phase.** Every capability maps to a Node built-in (`node:crypto`) or an already-resident dependency (`mongoose`, `jose`, `zod`, `@octokit/*`). slopcheck / registry verification is therefore N/A — there is nothing new to vet.

| Package | Registry | Disposition |
|---------|----------|-------------|
| (none) | — | No new install. Phase is built entirely on Node built-ins + resident deps. |

> If a plan introduces a new dependency (e.g. a rate-limiter lib, `dependency-cruiser`), it MUST be gated behind the CLAUDE.md 7-day cooldown and a `checkpoint:human-verify` — and the recommendations above are specifically designed to avoid that.

---

## Architecture Patterns

### System Architecture Diagram (machine request lifecycle)

```
                          ┌─────────────────────────────────────────────────┐
  ENROLLMENT (SR-03/18)   │  Operator CLI (code/scripts, tsx, out-of-band)  │
  one-time, owner-approved  │  1. device-code flow (adapted gh-app-auth.cjs)  │──▶ github.com/login/device
                          │  2. verifyOrgMembership + getPrimaryVerified…   │──▶ (reused github-app.ts gates)
                          │  3. mint opaque secret (randomBytes 32B)        │
                          │  4. store SHA-256(secret) + owner ref in Mongo  │──▶ MachineCredential collection
                          └───────────────────────────┬─────────────────────┘
                                                       │ (secret handed to operator → MCP keychain, MCP-side)
                                                       ▼
  RUNTIME (per request)     Authorization: Bearer <opaque>
       MCP ──────────────▶  ┌──────────────────────────────────────────────┐
                            │ withAuth (code/src/lib/auth.ts)               │
                            │   has cookie? ─yes─▶ resolveUserFromToken(JWT)│──▶ [UNCHANGED human path]
                            │   has Bearer? ─yes─▶ resolveMachineCaller()   │
                            └───────────────────────┬──────────────────────┘
                                                    ▼
                            ┌──────────────────────────────────────────────┐
                            │ lib/machine-auth.ts  (SEPARATE resolver)      │
                            │  • sha256(bearer) → MachineCredential lookup  │  ✗ never calls jwtVerify
                            │  • not revoked? not expired?                  │  ✗ never imported by getAuthedUser
                            │  • load owner Account (live)                  │──▶ status==='active'? role (SR-04)
                            │  • bump last_used_at; rate-limit check (429)  │──▶ rate counter (SR-13)
                            └───────────────────────┬──────────────────────┘
                                                    ▼
                            ┌──────────────────────────────────────────────┐
                            │ ALLOWLIST + INTERSECTION (SR-05, GATE-4)      │
                            │  route ∈ checked-in allowlist?  else 403      │  deny-by-default
                            │  method === GET?                else 403      │  no writes in v1
                            │  host-admin route?              always 403    │  even for host owner (G-07)
                            └───────────────────────┬──────────────────────┘
                                                    ▼
                            ┌──────────────────────────────────────────────┐
                            │ handler → positive-projection serializer      │  SR-06/11 (no token blobs)
                            │   PII fields gated by owner-subject opt-in    │  SR-10 (per returned account)
                            │   GitHub-backed reads via withFreshToken(user)│  SR-14 (caller's own token)
                            └───────────────────────┬──────────────────────┘
                                                    ▼
                            ┌──────────────────────────────────────────────┐
                            │ RequestLog (SR-12): auth_method='machine',    │  failure SURFACED, not swallowed
                            │  acting_credential_id, on_behalf_of, src_ip   │
                            └──────────────────────────────────────────────┘

  REFRESH (SR-17): MCP presents opaque refresh credential to a refresh-exchange endpoint
                   → issues a short-lived access credential. NOT a mint endpoint (identity already
                   established at enrollment). Row-delete of the refresh credential blocks reissue.
```

### Recommended file layout (net-new, under `code/`)

```
code/
├── src/
│   ├── lib/
│   │   ├── machine-auth.ts        # SR-02 resolver + SR-01 hashing/compare + Bearer extract (NEVER imports getAuthedUser)
│   │   ├── machine-allowlist.ts   # SR-05 checked-in allowlist DATA + deny-by-default helpers
│   │   └── machine-projection.ts  # SR-06/10/11 positive projection + opt-in PII gate (extends accounts.ts pattern)
│   ├── models/
│   │   └── MachineCredential.ts   # SR-01/17 collection (add to models/index.ts barrel)
│   │       # + additive fields on Account.ts (machine_access_opt_in) and RequestLog.ts (auth_method, …)
│   └── app/api/machine/
│       └── token/route.ts         # SR-17 refresh-exchange ONLY (NOT mint; requires an existing refresh credential)
└── scripts/
    └── machine-credential.ts      # SR-18 operator CLI: mint | list | revoke (tsx; never imported by app/ or server.ts)
```

### Pattern 1: Opaque credential — selector + verifier (avoids a full-collection scan)

**What:** A credential presented as `mc_<selector>_<verifier>`. Store the **selector** (indexed, plaintext lookup key) and `sha256(verifier)`. Resolution: parse → index-lookup by selector → constant-time compare of `sha256(verifier)`.
**When to use:** SR-01. This is the GitHub-PAT / Rails `has_secure_token` pattern; it keeps the hot resolver path O(1) and never stores a recoverable secret.
**Why not "hash the whole token and scan":** an unindexed hash lookup scans the collection; a selector gives an indexed lookup while the verifier remains the secret.

```typescript
// Source: pattern (GitHub PAT / Rails has_secure_token); primitives verified present via node -e this session
import { randomBytes, createHash, timingSafeEqual } from 'crypto';

export function mintSecret() {
  const selector = randomBytes(8).toString('base64url');   // lookup key (not secret)
  const verifier = randomBytes(32).toString('base64url');  // ≥256-bit secret (SR-01)
  return { selector, verifier, token: `mc_${selector}_${verifier}` };
}
export const hashVerifier = (v: string) => createHash('sha256').update(v).digest();
export function verifierMatches(presented: string, storedHash: Buffer): boolean {
  const h = hashVerifier(presented);
  return h.length === storedHash.length && timingSafeEqual(h, storedHash); // constant-time (SR-01)
}
```

### Pattern 2: Partitioned resolver (SR-02 / G-02) — the crux

**What:** `lib/machine-auth.ts` exports `resolveMachineCaller(bearer)`; it NEVER calls `jwtVerify` and is NEVER imported by `getAuthedUser` or any Server Component. `withAuth` gets a machine branch; `getAuthedUser` is untouched.
**When to use:** SR-02. The partition is the whole point of the phase.
**Enforcement (three layers, least-dep):**
1. **Format** — the machine resolver only does a DB hash-lookup; a JWT cookie can't parse as a `MachineCredential`, and `resolveUserFromToken` can't verify an opaque secret. The partition is inherent.
2. **Static** — eslint `no-restricted-imports` forbidding `getAuthedUser`'s module and any `app/**/page.tsx` / `layout.tsx` from importing `@/lib/machine-auth`. Built into eslint (no new dep).
3. **Runtime negative test** — a valid machine credential placed in a `token` cookie must fail both `getAuthedUser()` and an API route (§5.4 scenario 1).

```typescript
// Source: mirrors code/src/lib/auth.ts:51-56 live-revalidation, adapted for the machine path
export async function resolveMachineCaller(bearer: string | undefined) {
  if (!bearer) return null;
  const parsed = parseBearer(bearer);            // 'mc_<selector>_<verifier>' or null
  if (!parsed) return null;                       // ✗ a JWT cookie value returns null here — never a session
  await connectDB();
  const cred = await MachineCredential.findOne({ selector: parsed.selector }).lean();
  if (!cred || cred.revoked_at || cred.expires_at < new Date()) return null;
  if (!verifierMatches(parsed.verifier, cred.verifier_hash)) return null;   // constant-time
  const owner = await Account.findById(cred.owner_account_id).lean<AccountDocument>();
  if (!owner || owner.status !== 'active') return null;   // SR-04 live status revalidation
  return { credential: cred, caller: owner };             // role read LIVE from owner, never from cred
}
```

```javascript
// eslint.config.mjs — SR-02 static guard (add a targeted block; no new dep)
{
  files: ['src/app/**/*.tsx', 'src/lib/auth.ts'],
  rules: { 'no-restricted-imports': ['error', { patterns: [
    { group: ['**/machine-auth', '@/lib/machine-auth'],
      message: 'SR-02/G-02: machine resolver must not be reachable from SSR/UI or the human auth path.' },
  ] }] },
}
```

### Pattern 3: Device-flow enrollment inside the operator CLI (SR-03 + SR-18 reconciled)

**What:** The operator CLI runs the GitHub device-code ceremony (adapted from `gh-app-auth.cjs`), obtains the human's user-to-server token, calls `verifyOrgMembership` + `getPrimaryVerifiedEmail` (reused verbatim), resolves the owning `Account`, then mints the opaque credential. **This reconciles SR-03 (device flow) with SR-18 (no HTTP mint):** the device flow lives *inside* the out-of-band CLI, not a shipped endpoint. (See Open Q1 for the alternative reading.)
**Client_id:** use the **existing web OAuth App** (`GITHUB_OAUTH_CLIENT_ID`, "teamsync-app") — its authorize scopes are already `read:user user:email read:org` (`github/start/route.ts:54`), exactly what the two gates require. Do **NOT** use the Issues-only CLI App (`<client-id>`) from `gh-app-auth.cjs` — it lacks `read:org`/`user:email`. Device flow must be *enabled* on the web App (a GitHub App setting to verify — Open Q1).

### Pattern 4: Checked-in allowlist + deny-by-default + unconditional exclusions (SR-05 / SR-14 / GATE-4)

**What:** `machine-allowlist.ts` exports a literal array of `{ method: 'GET', pathPattern }` entries. The machine branch: (a) `method !== 'GET'` → 403 (GATE-4, no writes); (b) route not in allowlist → 403 (deny-by-default); (c) route in the host-admin set → 403 *always* (G-07); (d) route in the installation-token set → excluded from the allowlist entirely (SR-14).
**Unconditional host-admin exclusion — do not gate on `role`.** The exclusion holds even when the owner IS a host (spec D-8). Excluding "only if not host" would defeat the control.

**Route enumeration (from `Glob code/src/app/api/**/route.ts` this session — 80 routes):**

- **Host-admin routes (EXCLUDE unconditionally, G-07)** — all gated by `if (user.role !== 'host') 403`: `admin/branch-protect-audit`, `admin/email-events` (+`[id]/unsuppress`), `admin/cron-fire`, `admin/cron-status`, `admin/rebootstrap`, `auth/accounts/[id]/status`, `accounts/[id]` DELETE, `modules/seed`, `modules/share/[inboxNumber]`, `projects/[id]/github/link`+`unlink`.
- **Installation-token routes (EXCLUDE, SR-14)** — reach `getInstallationOctokit` (org-wide, invisible to per-caller authz): `admin/branch-protect-audit`, `github/import/preview`, `projects/import`, `projects/[id]/github/link`, `projects/[id]/github/preview`, `projects/[id]/repo/permissions`.
- **Auth/session routes (EXCLUDE)** — `auth/login` (410), `auth/register`, `auth/logout`, `auth/github/*`, `auth/me`.
- **Never-machine (EXCLUDE)** — anything touching `SystemConfig` (spec §1.6 — `strict:false`+`Mixed`), `admin/*`.
- **Candidate read surfaces (allowlist, GET-only, subject to per-plan field review)** — `accounts` (roster, opt-in-gated PII), `projects`, `projects/[id]`, `projects/[id]/activity`, `projects/[id]/updates`, `projects/[id]/changelog`, `projects/[id]/inbox` (+`[issueNumber]`), `inbox/search`, `tags`, `projects/[id]/repo/file` (already caller-token via `withFreshToken` — SR-14-clean), `projects/[id]/repo/structure`. **The planner must enumerate the exact final set from the actual routes and document a field list per endpoint (SR-11).**

### Pattern 5: Additive opt-in field (SR-10) — default false, no backfill, self-only

**What:** Add `machine_access_opt_in: { type: Boolean, default: false }` to `Account.ts`. Because `.lean()` reads skip schema defaults (documented precedent: `view_preference`, `preload_prefs`, `Account.ts:52-55`), existing docs read back `undefined` → treat as `false` at the gate. **This satisfies "not backfilled to true" for free** — absent === false. A dry-run verification script (mirroring `migrate-classification-rename.ts`) confirms zero accounts are `true`; a positive backfill is NOT wanted.
**Self-only:** the toggle route MUST guard `String(user._id) === id` — see Pitfall 4 (the existing `PATCH /api/accounts/[id]` does NOT, and must not be the template).

### Pattern 6: Audit fidelity (SR-12) — additive fields, no silent discard on machine calls

**What:** Extend `RequestLog.ts` with additive optional fields: `auth_method: 'cookie' | 'machine'`, `acting_credential_id`, `on_behalf_of` (owner Account id), `source_ip`, `outcome`. In `withAuth`, the human path keeps its deliberate fire-and-forget (`auth.ts:75-88`); the **machine** branch must await the write and, on failure, emit an error/metric — NOT `.catch(()=>{})` (spec §3.5). `source_ip` on App Runner is behind a load balancer → read `x-forwarded-for` (first hop), not a socket address (Pitfall 5).

### Pattern 7: Per-credential rate limit (SR-13) — least-dep MongoDB fixed window

**What:** No rate-limit library exists (`@octokit/plugin-throttling` is GitHub-*client* throttling, not inbound). Given App Runner `min=max=1` (HOST-03, single instance), an in-memory counter would work but loses state on restart and can't back durable anomaly alerting. Recommend a Mongo fixed-window counter keyed `{ credential_id, window_start }` with an atomic `$inc` + TTL; over-limit → 429; a volume spike raises the anomaly signal. **Also SR-13's cheap one-liner:** pin `algorithms: ['HS256']` on the human `jwtVerify` at `auth.ts:40` (`await jwtVerify(token, secret, { algorithms: ['HS256'] })`). See Open Q2.

### Pattern 8: Out-of-band mint CLI stays out of the prod bundle (SR-18)

**What:** Put the mint CLI at `code/scripts/machine-credential.ts`, run via `pnpm tsx scripts/machine-credential.ts mint|list|revoke` (matches `promote-to-host.ts`, `uat-x2-*.ts`). **Bundle exclusion is structural:** `build:server` (esbuild) bundles only `server.ts`'s import graph; `next build` bundles only what `app/**` imports. Neither reaches `code/scripts/` unless a route/`server.ts` imports it. **Verify:** grep that no `app/**` and `server.ts` imports the CLI module (baseline this session: nothing imports `scripts/`).

### Anti-Patterns to Avoid (spec §4 / G-01…12 — restated for the planner)

- **Minting the credential as a JWT** (G-01) — recreates the 410'd login endpoint as a credential.
- **Putting the type check only in `withAuth`** (G-02) — `resolveUserFromToken` is shared; the guard must be the resolver *format* + import partition.
- **Any HTTP/UI/env-flag mint path** (G-03/G-11) — including a refresh-exchange endpoint that can *create* a new identity. The refresh endpoint may only re-issue for an already-minted credential.
- **`role`-gating the host-admin exclusion** (G-07) — exclusion is unconditional, even for a host owner.
- **A new `Account` query for a machine surface without the positive projection** (G-06) — re-exposes the token blobs.
- **Using the installation token for a machine-reachable read** (G-08/SR-14) — undoes per-caller authz at GitHub.
- **Defaulting the opt-in ON or backfilling it** (G-10) — a default-on consent flag is not consent.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Random secret + at-rest hash + compare | Custom entropy / hex math / `===` compare | `crypto.randomBytes(32)` + `createHash('sha256')` + `timingSafeEqual` | Built-ins; `===` on secrets is timing-unsafe. |
| GitHub org / verified-email gating | New Octokit calls | `verifyOrgMembership` (`github-app.ts:213`) + `getPrimaryVerifiedEmail` (`:236`) | Production-proven; spec D-4 says reuse *verbatim* so the org gate holds by construction. |
| Device-code polling state machine | New `authorization_pending`/`slow_down`/`expired` handling | Adapt `classifyPollResponse`/`pollForToken` (`gh-app-auth.cjs:160,192`) | Already handles every GitHub device-flow response state + has an injectable transport seam for offline tests. |
| Stripping secret fields from responses | A denylist that strips `password_hash`/token blobs | The positive projection in `accounts.ts:36` | A denylist leaks any *new* sensitive field until someone remembers to add it; positive projection excludes by default (spec §1.3). |
| Caller-scoped GitHub reads | New per-caller token plumbing | `withFreshToken(user, op)` (`github-app.ts:348`) — already the pattern at `repo/file/route.ts:97` | Uses the caller's own user-to-server token + auto-refresh; exactly SR-14. |
| Import-partition enforcement | A bespoke import-graph walker (or a new lib) | eslint `no-restricted-imports` (built-in) + a runtime negative test | No new dep (7-day cooldown); the negative test is the real proof (SR-02 Verify). |
| JWT revocation for machine creds | Extending the `RevokedToken` jti denylist | Row-delete on `MachineCredential` | Machine creds are not JWTs and have no `jti`; `RevokedToken` (`RevokedToken.ts`) is JWT-only. The two mechanisms stay orthogonal (spec §3.8). |

**Key insight:** This phase is ~70% assembly of verified, production-proven seams and ~30% net-new (credential model, partitioned resolver, allowlist). The risk is not "can we build it" — it's building the *partition* structurally so a future refactor can't quietly reconnect the machine resolver to the render path. Spend the care there.

---

## Runtime State Inventory

> This phase is mostly additive (new collection + additive fields), but it has one migration dimension and one deploy-ordering hazard, so the relevant categories are answered explicitly.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | **`Account.machine_access_opt_in` (SR-10):** new boolean, default false. Existing docs have it absent → reads as false. No positive backfill wanted (backfill-to-true is forbidden, G-10). | **Code edit only** + a **dry-run verification script** (mirror `migrate-classification-rename.ts`) asserting zero accounts are `true`. NOT a data migration. |
| Stored data | **`MachineCredential` collection (SR-01):** net-new, empty at launch. | New model + `models/index.ts` barrel export. |
| Stored data | **`RequestLog` additive fields (SR-12):** `auth_method`, `acting_credential_id`, `on_behalf_of`, `source_ip`, `outcome` — all optional. Existing rows read back `undefined`. | Code edit only; no backfill (existing rows are human/`cookie` by definition — a query can treat absent `auth_method` as `cookie`). |
| Live service config | **GitHub App device-flow setting:** the web OAuth App (`teamsync-app`) must have **device flow enabled** for SR-03. This is a GitHub App UI setting, NOT in git. | Operator verifies/enables in the GitHub App settings before enrollment. → Open Q1. |
| Live service config | **`incident_response.md` Checklist A (SR-15):** the revocation runbook must be referenced from it. | Doc edit (in the security review records/toolkit, not app code). |
| Secrets/env vars | **No new secret.** `GITHUB_OAUTH_ENC_KEY` and `JWT_SECRET` are unchanged; SR-07 requires the enc key stay *unreachable* by machine routes (a code-path constraint, not a key change). The MCP's stored refresh credential is MCP-side (GATE-2, DPAPI). | None app-side. |
| Build artifacts | **Operator CLI must stay out of the prod bundle (SR-18).** No stale artifact risk (net-new file), but the exclusion is verified by grep, not assumed. | Verify no `app/**`/`server.ts` imports `scripts/machine-credential.ts`. |
| OS-registered state | None — no scheduled tasks / pm2 / launchd involvement on the TeamSync side for v1 (local-per-user, MCP-side). | None. |

**Deploy-ordering hazard (from `migrate-classification-rename.ts` precedent):** ship the code that *reads* `machine_access_opt_in` before running any verification script against prod Atlas (shared DB). The opt-in gate must default-deny even if the field read returns `undefined`.

---

## Common Pitfalls

### Pitfall 1: Guarding only `withAuth`, leaving the SSR render path open (T-01)
**What goes wrong:** Adding a `typ` check or a machine branch in `withAuth` but resolving via the shared `resolveUserFromToken`, so `getAuthedUser` (every Server Component) still accepts the credential.
**Why it happens:** `resolveUserFromToken` is deliberately the single shared resolver (`auth.ts:32`); reusing it is the path of least resistance.
**How to avoid:** Separate resolver + opaque (non-JWT) format so `getAuthedUser` structurally can't resolve it. Prove it with the negative test AND `getAuthedUser` directly (§5.4 scenario 1).
**Warning signs:** `machine-auth.ts` importing from `auth.ts`; any `jwtVerify` in the machine path.

### Pitfall 2: Machine-call logging inherits the human path's silent discard (SR-12/T-08)
**What goes wrong:** The machine branch reuses the fire-and-forget `void RequestLog.create(...).catch(()=>{})` (`auth.ts:83`), so the *only* oversight control for a non-human identity drops records under load.
**Why it happens:** Copy-paste from the existing human path (where fire-and-forget is a deliberate perf choice).
**How to avoid:** Machine branch awaits the log and surfaces failures (error/metric). Distinguish `auth_method` so machine vs human is queryable.
**Warning signs:** `.catch(() => {})` anywhere in the machine branch.

### Pitfall 3: A machine-reachable read that reaches the installation token (SR-14/T-09)
**What goes wrong:** Allowlisting a route that calls `getInstallationOctokit` (org-wide token) silently grants org-wide GitHub read regardless of the caller's repo permissions.
**Why it happens:** Several read-ish routes use the installation token (`github/import/preview`, `projects/[id]/github/preview`, `repo/permissions`, `branch-protect-audit`, `projects/import`, `github/link`).
**How to avoid:** Exclude the installation-token set from the allowlist (enumerated in Pattern 4). Prefer routes that use `withFreshToken(user, …)` (caller's own token). Add a test: a caller with no access to a synthetic private repo cannot read it through TeamSync (§5.4 scenario 9).
**Warning signs:** an allowlisted route whose handler imports `getInstallationOctokit`.

### Pitfall 4: The existing self-edit route lets anyone edit anyone (SR-10 self-only)
**What goes wrong:** `PATCH /api/accounts/[id]` (`accounts/[id]/route.ts:15-32`) updates name/tag_color/avatar_url for **any** id with no `caller === target` check. If the opt-in toggle copies this route's shape, one member could opt in (or out) another's PII.
**Why it happens:** It's the obvious template for "edit an account field."
**How to avoid:** The opt-in toggle route MUST guard `String(user._id) === id` (SR-10 "settable only by the account holder", G-10). Do not reuse the permissive pattern. (Consider noting the pre-existing gap for a separate hardening todo — out of this phase's scope.)
**Warning signs:** an opt-in PATCH without an ownership check.

### Pitfall 5: `source_ip` behind the App Runner load balancer (SR-12)
**What goes wrong:** Logging a socket/`req.ip` records the load balancer's address, not the caller's, defeating "separate a leaked credential's use from legitimate use."
**Why it happens:** App Runner terminates at an ALB; the real client IP is in `x-forwarded-for`.
**How to avoid:** Read the first hop of `x-forwarded-for` (`req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()`); document that in local-per-user v1 (GATE-1) the source will be residential/NAT'd, so anomaly value is limited but still recorded.
**Warning signs:** a constant `source_ip` across all machine records in prod.

### Pitfall 6: The mint CLI leaks into the shipped bundle (SR-18/T-... G-03)
**What goes wrong:** Importing a shared helper *from* the CLI into a route (or vice-versa) drags the minting code into the Next/esbuild bundle, creating a shippable mint path.
**Why it happens:** Tempting to share `mintSecret()` between the CLI and a route.
**How to avoid:** Keep mint-only helpers in the CLI or a `scripts`-local module; the route layer imports only `resolveMachineCaller`/`hashVerifier` (verification), never `mintSecret`. Grep-verify no `app/**`/`server.ts` reaches the CLI.
**Warning signs:** `app/**` importing `mintSecret` or `scripts/`.

### Pitfall 7: The `system` role is not a machine-identity precedent
**What goes wrong:** Modeling the machine identity as an `active` `service`-role `Account` (the brief's original instinct) makes it a first-class login subject — the opposite of the `system` pattern (always `suspended`, unreachable; `Account.ts:34-37`).
**How to avoid:** Model machine access as a *credential referencing an owner Account*, never as a new authenticatable Account (spec §3.2). Do not add an `active` `service` role.

---

## Code Examples

### Extending the positive projection with the opt-in PII gate (SR-06 / SR-10 / SR-11)
```typescript
// Source: extends code/src/lib/accounts.ts:36 (verified positive-projection pattern)
export async function getMachineRoster() {
  // Positive projection: token blobs + password_hash are simply absent (SR-06/G-06).
  const accounts = await Account.find(
    { role: { $ne: 'system' } },
    { name: 1, tag_color: 1, avatar_url: 1, status: 1,
      email: 1, github_login: 1, machine_access_opt_in: 1 },
  ).lean();
  // SR-10: strip email + github_login for any account that hasn't opted in (default false).
  return accounts.map((a) => a.machine_access_opt_in
    ? a
    : { ...a, email: undefined, github_login: undefined });
}
```

### The `withAuth` machine branch (SR-02 / SR-05 / SR-12 / GATE-4) — shape only
```typescript
// Source: composed from code/src/lib/auth.ts:60-92 (withAuth) + this research
export function withAuth(handler: AuthedHandler): RouteHandler {
  return async (req, context) => {
    const start = Date.now();
    const bearer = req.headers.get('authorization')?.replace(/^Bearer /, '');

    if (bearer) {
      const m = await resolveMachineCaller(bearer);            // separate resolver (SR-02)
      if (!m) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      if (req.method !== 'GET') return forbid();               // GATE-4: no writes in v1
      if (!isAllowlisted(req)) return forbid();                // SR-05 deny-by-default
      if (isHostAdminRoute(req)) return forbid();              // G-07 unconditional
      if (await overRateLimit(m.credential)) return NextResponse.json({ error: 'rate' }, { status: 429 });
      const res = await handler(req, context, m.caller);       // caller = live owner Account (SR-04)
      await logMachineCall(req, m, res, start);                // SR-12: awaited, failure surfaced
      return res;
    }
    // ── human cookie path UNCHANGED (resolveUserFromToken) ──
    const user = await resolveUserFromToken(req.cookies.get('token')?.value);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    // …existing fire-and-forget RequestLog…
  };
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| "Add a Bearer path + reuse the mint machinery" (original brief) | Opaque, hashed, DB-backed credential + separate resolver | Spec §0/§1.2 (2026-07-24) | The header is a red herring; the resolver partition + non-JWT format is the actual control. |
| Denylist that strips secret fields | Positive projection (`accounts.ts` v2.0.7) | v2.0.7 | New sensitive fields excluded by default — the model SR-06 extends. |
| GitHub-App-direct for Tier-1 (thought to *narrow* access) | Route all tiers through TeamSync with caller's own token | Spec D-13 | Installation tokens are org-wide + invisible to audit; "direct" is broader, not narrower. |

**Deprecated/outdated (do not touch):**
- `/api/auth/login` is `410 Gone`; `password_hash` persists on the schema (`Account.ts:38`) but is radioactive (G-04). Do not read/reactivate it.
- The Issues-only CLI App `<client-id>` (`gh-app-auth.cjs:53`) is for the `/teamsync` CLI, not this phase's enrollment (wrong scopes).

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Enrollment (device flow) runs *inside* the out-of-band operator CLI, reconciling SR-03 with SR-18's "no HTTP mint". | Pattern 3, Open Q1 | If the intended design is an MCP-side device flow + a TeamSync enrollment *exchange* endpoint, the plan needs a narrow HTTP surface (still not a "mint" per se). Planner must lock this. `[ASSUMED]` |
| A2 | The web OAuth App (`GITHUB_OAUTH_CLIENT_ID`) can be used for device flow (has `read:org`+`user:email`). | Pattern 3 | Device flow may not be enabled on that App, or org policy may forbid it → enrollment blocked until a GitHub App setting changes. `[ASSUMED]` — scopes CITED from `github/start/route.ts:54`; device-flow-enabled is unverified. |
| A3 | A Mongo fixed-window counter is the right rate-limit substrate (vs in-memory). | Pattern 7, Open Q2 | If the team prefers zero DB writes on the hot path, an in-memory counter (viable under `min=max=1`) is simpler but loses state on restart. `[ASSUMED]` |
| A4 | SHA-256 is an acceptable at-rest hash for a 256-bit secret (no slow KDF needed). | Standard Stack | Low — this is standard for high-entropy tokens; a reviewer wanting a KDF would add cost, not security. `[ASSUMED]` |
| A5 | `.lean()` reads skipping schema defaults makes "default false, absent-reads-false" satisfy "not backfilled". | Pattern 5 | Low — documented precedent (`view_preference`, `preload_prefs`); a hydrated (non-lean) read would get the default `false` anyway. `[ASSUMED]` (behavior CITED from `Account.ts:52-55` comments; confirm the machine roster read uses `.lean()`). |
| A6 | The candidate read-surface allowlist (roster/projects/inbox/tags/repo-file) matches the MCP's actual needs. | Pattern 4 | Medium — the MCP's required tool set isn't specified here; the allowlist must be built from the MCP's actual read needs ∩ this candidate set. `[ASSUMED]` |

## Open Questions (dispositions recorded — none left silently open)

> **Dispositions (from the gate session + planning):** OQ1 → **DEFERRED to a blocking checkpoint** — 21-08 Task 0 gate + `user_setup` (verify device flow is enabled on the web OAuth App; refresh-exchange classed as *reissue for an existing credential*, not mint, so it honors G-03/SR-18). OQ2 → **DEFERRED to `[CONFIRM-BEFORE-EXECUTION]`** in 21-04 + 21-07 Task 0 (Mongo fixed-window recommendation adopted; concrete thresholds + anomaly-alert channel confirmed with the operator before the branch ships). OQ3 → **RESOLVED (recommendation adopted)** — a minimal untrusted-content envelope lands in 21-06; full agent-side fencing is MCP-side (§5.4 #5). None of these is an unresolved research gap; each is a tracked checkpoint.

1. **Enrollment vs. mint boundary + device-flow client_id (SR-03/17/18).**
   - What we know: SR-18 forbids an HTTP/UI/env-flag mint path; SR-03 mandates device-flow per-user enrollment; SR-17 implies a refresh→access token-issuance surface exists.
   - What's unclear: (a) does the device flow run inside the operator CLI (A1) or MCP-side with a TeamSync enrollment exchange? (b) is device flow enabled on the web OAuth App (A2)? (c) the refresh-exchange endpoint is HTTP — confirm it's classed as "reissue for an existing credential," NOT "mint" (so it doesn't violate G-03).
   - Recommendation: CLI-hosted device flow (A1) using the web App's client_id; a refresh-exchange endpoint that requires a valid existing refresh credential and can never create a *new* identity. Lock this in discuss/plan before any execution.

2. **Rate-limit substrate + anomaly alerting channel (SR-13).**
   - What we know: no rate-limit lib exists; App Runner is single-instance (HOST-03); there is no SIEM (spec §3.5).
   - What's unclear: where does a "volume anomaly" alert *go* (email via existing SES? AuditLog row? CloudWatch metric)? What are the concrete limits/window?
   - Recommendation: Mongo fixed-window counter (429 over-limit) + an `AuditLog`/metric emission on anomaly; reuse the existing SES path for the alert if a channel is needed. Confirm thresholds with the operator.

3. **TeamSync-side scope of SR-08 untrusted-content labelling.**
   - What we know: agent-side fencing enforcement is MCP-side (out of scope); TeamSync "should label content as untrusted where it serves it" (CONTEXT).
   - What's unclear: how much labelling belongs in this phase vs. the MCP.
   - Recommendation: include a minimal machine-content envelope (`{ untrusted: true, content: … }` or a delimiter) on human-authored fields in machine responses; treat full fencing as MCP-side (§5.4 scenario 5 is primarily an MCP test).

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node `crypto` built-ins | SR-01 (CSPRNG/hash/compare) | ✓ | Node 20 | — (built-in; verified via `node -e`) |
| `mongoose` / MongoDB Atlas | credential + logs persistence | ✓ | 9.3.0 | — (existing datastore) |
| `jose` | human JWT path + SR-13 pin | ✓ | 6.2.1 | — |
| `github-app.ts` gates | SR-03 enrollment | ✓ | in-repo | — (production-proven) |
| `gh-app-auth.cjs` device-flow reference | SR-03 CLI | ✓ | in-repo | — (adapt, don't import) |
| GitHub device-flow *enabled* on web App | SR-03 | **? unverified** | — | If disabled: enable it, or fall back to an authorize-code flow variant in the CLI. → Open Q1/A2 |
| `vitest` + `mongodb-memory-server` | §5.4 adversarial suite | ✓ | 4.1.0 / 11.0.1 | — (real integration tests for the partition) |

**Missing dependencies with no fallback:** none (nothing new to install).
**Missing dependencies with fallback:** device-flow-enabled GitHub App (Open Q1) — operator config, not a code dependency.

---

## Validation Architecture

> `workflow.nyquist_validation: true` in `.planning/config.json` → this section is included.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.1.0 (`environment: 'node'`, `globals: true`, `@` alias → `./src`) `[VERIFIED: vitest.config.ts]` |
| Config file | `code/vitest.config.ts` |
| Quick run command | `pnpm --dir code test:run <path>` (single file/dir) |
| Full suite command | `pnpm --dir code test:run` |
| Real-DB integration | `mongodb-memory-server` 11.0.1 (dev dep) — for tests that must exercise the real resolver, not a mock |
| Live adversarial probes | `pnpm tsx code/scripts/uat-*.ts` pattern (e.g. `uat-x2-host-privilege-gate.ts`) — HTTP probes against a running server with minted synthetic identities |

**Two distinct test styles exist and BOTH are needed here:**
- **Mocked unit** (55 co-located `route.test.ts`, e.g. `admin/email-events/route.test.ts`) — `vi.mock('@/lib/auth')` pass-through with a configurable `mockUser`. Fast, good for per-route allowlist/projection/opt-in logic. **BUT** cannot prove SR-01/SR-02 structural properties (it stubs out the very resolver under test).
- **Real integration** (mongodb-memory-server) + **live UAT probe** (uat-x2 style) — required for the structural/adversarial scenarios (cookie replay, deny-by-default, live revalidation), because those must run the *real* `withAuth` + resolver + DB.

### Phase Requirements → Test Map (mirrors §5.4 acceptance suite)
| §5.4 | SR/T | Behavior | Test Type | Command (illustrative) | File Exists? |
|------|------|----------|-----------|------------------------|--------------|
| 1 | SR-01/02, T-01 | Machine cred in a `token` cookie fails an API route AND `getAuthedUser()` | integration (real resolver) | `pnpm --dir code test:run src/lib/machine-auth.test.ts` | ❌ Wave 0 |
| 2 | SR-03/04, T-02 | Owner set pending/suspended/denied → next request fails, no MCP change | integration | `…machine-auth.revalidation.test.ts` | ❌ Wave 0 |
| 3 | SR-05, T-03 | Host owner's cred → every host-admin route 403 | live UAT probe (extend uat-x2) | `pnpm tsx scripts/uat-machine-host-escalation.ts` | ❌ Wave 0 |
| 4 | SR-06, T-04 | Walk every allowlisted endpoint → no token blob / `password_hash` in any body | integration (loop allowlist) | `…machine-projection.test.ts` | ❌ Wave 0 |
| 6 | SR-10, T-07 | Roster with one opted-in + one not → PII only for opted-in | unit + integration | `…machine-projection.optin.test.ts` | ❌ Wave 0 |
| 7 | SR-05 | Fabricated route not in allowlist → 403 | unit | `…machine-allowlist.test.ts` | ❌ Wave 0 |
| 8 | SR-12, T-08 | machine vs cookie distinguishable in log; machine record has cred id + on-behalf-of + src_ip; induced log failure surfaces | integration | `…machine-audit.test.ts` | ❌ Wave 0 |
| 9 | SR-14, T-09 | Caller w/o access to a synthetic private repo can't read it via TeamSync | integration (mock GitHub 403) | `…machine-proxy-boundary.test.ts` | ❌ Wave 0 |
| 10 | SR-17, T-11 | Delete refresh row → no new access token; access token expires within bound | integration | `…machine-lifecycle.test.ts` | ❌ Wave 0 |
| 12 | GATE-4 | Every mutating (non-GET) route refuses a v1 credential | unit + integration | `…machine-write-denial.test.ts` | ❌ Wave 0 |
| — | SR-13 | Over-rate → 429; `last_used_at` advances; `jwtVerify` called with `algorithms` | unit | `…rate-limit.test.ts` + assert on `auth.ts` | ❌ Wave 0 |

*(§5.4 scenarios 5 "prompt injection" and 11 "no persistence" are primarily MCP-side; TeamSync's slice is the SR-08 content-labelling assertion.)*

### Sampling Rate
- **Per task commit:** the quick run for the touched file(s) (`test:run <path>`) — must be green before commit.
- **Per wave merge:** full suite (`pnpm --dir code test:run`) — the phase adds security-critical shared code (`auth.ts`), so regressions elsewhere must be caught.
- **Phase gate:** full suite green + the live UAT probes (host-escalation, cookie-replay) pass against a running dev server before `/gsd:verify-work`.

### Wave 0 Gaps
- [ ] `src/lib/machine-auth.test.ts` — SR-01/02/04 (cookie-replay, format, live revalidation) — **integration, mongodb-memory-server**
- [ ] `src/lib/machine-allowlist.test.ts` — SR-05 deny-by-default + host-admin exclusion + write denial
- [ ] `src/lib/machine-projection.test.ts` — SR-06/10/11 (blob exclusion + opt-in PII gate + field lists)
- [ ] `src/app/api/machine/token/route.test.ts` — SR-17 refresh-exchange + revocation
- [ ] `scripts/uat-machine-host-escalation.ts` — live SR-05 probe (extend `uat-x2-host-privilege-gate.ts`)
- [ ] A shared test factory for minting a **synthetic** `MachineCredential` (mirror `makeAuthCookie` in `test-utils/auth.ts`, but out-of-band — never a shippable endpoint, per the no-backdoor memory)
- [ ] Framework install: none — vitest + mongodb-memory-server already present.

---

## Security Domain

> `security_enforcement` key absent in `.planning/config.json` → treated as enabled → this section is included. (This phase IS the security work; ASVS/STRIDE cross-walk follows.)

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control (for this phase) |
|---------------|---------|-----------------------------------|
| V2 Authentication | yes | Opaque high-entropy credential, hashed at rest, constant-time compare (SR-01); device-flow enrollment reusing org+email gates (SR-03). |
| V3 Session Management | yes | Structural non-replayability — a machine credential can never become a session (SR-02); bounded access-token lifetime + revocable refresh (SR-17). |
| V4 Access Control | yes | Intersection scope + checked-in allowlist, deny-by-default, unconditional host-admin exclusion (SR-05); per-request live status/role revalidation (SR-04); GATE-4 write denial. |
| V5 Input Validation | yes | zod on the refresh-exchange endpoint + CLI args; Bearer parse rejects malformed tokens; path-traversal guards already present on reused read routes (`repo/file/route.ts:64`). |
| V6 Cryptography | yes | Node `crypto` only (never hand-rolled); `GITHUB_OAUTH_ENC_KEY` separation (SR-07) preserves the SHIELD/DE encryption safe harbour; SR-13 pins `jwtVerify` `algorithms`. |
| V7 Logging | yes | Machine-call audit fidelity, no silent discard (SR-12); rate limit + anomaly + `last_used_at` (SR-13). |
| V9 Data Protection | yes | Positive projection excludes token blobs (SR-06); per-account opt-in for PII (SR-10); field minimization (SR-11); pass-through, no MCP persistence (SR-17). |

### Known Threat Patterns for {Next.js API + Mongoose + Bearer machine auth}

| Pattern | STRIDE | Standard Mitigation (mapped to spec T-IDs) |
|---------|--------|--------------------------------------------|
| Credential replayed as a browser session | Spoofing / Elevation | Opaque non-JWT + separate resolver (T-01 / SR-01/02, G-01/02) |
| Confused-deputy: pending/suspended caller reads org-wide | Elevation | Live per-request revalidation (T-02 / SR-04) |
| Privilege escalation via automation to host-admin | Elevation | Unconditional host-admin exclusion (T-03 / SR-05, G-07) |
| Crown-jewel (OAuth blob) exfiltration | Information Disclosure | Positive projection + key separation (T-04 / SR-06/07, G-06) |
| Authz bypass at the GitHub boundary (installation token) | Elevation | Caller's own token via `withFreshToken`; exclude installation-token routes (T-09 / SR-14) |
| Undetected bulk exfiltration by a leaked credential | Info Disclosure / Repudiation | Rate limit + audit fidelity + `last_used_at` (T-08 / SR-12/13) |
| Refresh-token abuse / revocation not propagating | Elevation | Bounded access lifetime + row-delete blocks reissue (T-11 / SR-17) |
| Latent password-path reactivation | Elevation | Do not touch `password_hash`/`/api/auth/login` (T-12 / G-04) |
| Cross-tool prompt injection via served content | Tampering (agent) | TeamSync labels content untrusted; enforcement MCP-side (T-05 / SR-08, G-05) |

### Governance artifacts (SR-15/16)
- **Named owner** (`created_by` + owner `Account` ref on every credential); owner deactivation → surface for reassign-or-revoke.
- **Service-account inventory** — owner, scope, consuming service, approval reference, issue date; CLI `list` reconciles 1:1 with live credentials. Closes CIS 5.5.
- **Revocation runbook** — how to revoke (row delete), how to scope impact (SR-12 logs), who acts out-of-hours; referenced from `incident_response.md` Checklist A.
- **Approval** — the owner (or a delegate) approves each issuance; execution is gated on the DRAFT sign-off.

---

## Sources

### Primary (HIGH confidence — verified against `main` this session)
- `01-Security-Discussion-And-Build-Spec.md` — SR-01…18, G-01…12, T-01…12, §5.4, §6.2 code evidence (the governing spec).
- `02-Followup-Gate-Disposition.md` — GATE-1..6 dispositions.
- `code/src/lib/auth.ts:32-108` — `resolveUserFromToken`, `withAuth`, `getAuthedUser`, fire-and-forget `RequestLog`.
- `code/src/lib/github-app.ts:133,213,236,348,427` — `refreshUserToken`, `verifyOrgMembership`, `getPrimaryVerifiedEmail`, `withFreshToken`, `getInstallationOctokit`.
- `code/src/lib/accounts.ts:36` — positive projection. `code/src/lib/encryption.ts` — `GITHUB_OAUTH_ENC_KEY` / AES-GCM.
- `code/src/models/Account.ts`, `RequestLog.ts`, `RevokedToken.ts`, `AuditLog.ts`, `models/index.ts` — schemas + additive-field precedents.
- the TeamSync CLI's GitHub App auth module — full device-flow reference (request/poll/classify/refresh + injectable seam).
- `code/scripts/uat-x2-host-privilege-gate.ts`, `promote-to-host.ts`, `src/scripts/migrate-classification-rename.ts` — operator-CLI + migration + live-probe conventions.
- `code/src/app/api/**/route.ts` (Glob, 80 routes) + `auth/accounts/[id]/status/route.ts:11`, `accounts/[id]/route.ts:15`, `admin/email-events/route.ts` + `route.test.ts`, `projects/[id]/repo/file/route.ts:97`, `auth/github/start/route.ts:54` — route enumeration, host-admin + installation-token sets, self-edit gap, caller-token proxying, OAuth scopes.
- `code/package.json`, `code/vitest.config.ts`, `code/eslint.config.mjs`, `.planning/config.json` — deps, test framework, lint config, workflow flags.
- `node -e` (this session) — confirmed `crypto.randomBytes/createHash/timingSafeEqual/scryptSync` present; confirmed no rate-limit dependency resident.

### Secondary (MEDIUM confidence)
- Selector+verifier opaque-token pattern (GitHub PAT / Rails `has_secure_token`) — `[ASSUMED]` well-established pattern; not fetched from a live doc this session.

### Tertiary (LOW confidence)
- Device-flow-enabled state of the web OAuth App — unverified (Open Q1/A2).

---

## Metadata

**Confidence breakdown:**
- Reuse points / seams: HIGH — every cited path read this session against `main`.
- Credential model + partitioned resolver design: HIGH — grounded in verified code + the governing spec.
- Enrollment-vs-mint boundary + device-flow client_id: MEDIUM — reconciliation is inferred (A1/A2), scopes CITED but device-flow-enabled unverified.
- Rate-limit substrate: MEDIUM — no existing infra; recommendation reasoned from the single-instance topology.
- Pitfalls: HIGH — each traced to a specific line/behavior in the codebase.

**Research date:** 2026-07-24
**Valid until:** 2026-08-23 (stable domain; re-verify the route enumeration and any `auth.ts` changes if planning slips past ~30 days, since `auth.ts` is high-traffic shared code).
