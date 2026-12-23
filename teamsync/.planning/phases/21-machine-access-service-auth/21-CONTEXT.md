# Phase 21: Machine-Access — Delegated Service Auth (TeamSync side) - Context

**Gathered:** 2026-07-24
**Status:** Decisions locked via a security-review discussion (2026-07-24, 8 rounds, 24 ambiguities) + a gate-disposition session. Ready for `/gsd:plan-phase 21`.
**Depends on:** Phase 10 (OAuth callback + `verifyOrgMembership` + `getPrimaryVerifiedEmail` + `refreshUserToken`/`withFreshToken` + `withAuth`/`resolveUserFromToken` + AuditLog + `encryptToken`), Phase 11 (RepoCache read path), Phase 17 (inbox surfaces the MCP will read).

> **AUTHORITATIVE SPEC (governs — this CONTEXT only summarizes):**
> `01-Security-Discussion-And-Build-Spec.md`
> — 18 requirements (SR-01…18, each with a Verify criterion), 12 guardrails (G-01…12),
> 12 threats (T-01…12), and a 12-scenario adversarial acceptance suite (§5.4).
> Gate dispositions: `…/02-Followup-Gate-Disposition.md`.
> **Planner: preserve the T-NN IDs into each plan's threat-model block so `/gsd:secure-phase`
> can map mitigations back.** Every SR/G/T in the spec is binding; where this CONTEXT and the
> spec differ, the spec wins.

> **EXECUTION IS GATED.** The spec is `DRAFT — awaiting the owner (or a teammate as
> delegate) sign-off`, and minting any machine credential is a Non-Negotiable requiring the owner's
> approval. Plan freely; do NOT execute plans that mint/issue credentials until sign-off is on record.

---

<domain>

## Phase Boundary

Phase 21 gives an **internal automated system (the m365-mcp MCP) headless, read-only access to
TeamSync on behalf of a GitHub-authenticated org member** — without a human completing the browser
OAuth flow, and without creating the credential-shaped login backdoor the locked constraint forbids.

Today the only way to get a TeamSync session is a human OAuth login → httpOnly `token` cookie. There
is **no machine path, no Bearer path, and no service-account concept** in the codebase. This phase
adds one, structurally partitioned from the human session path.

**This phase is the TeamSync side only.** The spec spans two repos; TeamSync owns the credential
model, the machine resolver, the endpoint allowlist, the per-account opt-in, the audit hardening,
device-flow enrollment, and proxied-GitHub reads. TeamSync **ships first** — the MCP has nothing to
authenticate against until it lands.

**In scope (TeamSync side, v1 READ-ONLY):**

- **Opaque machine-credential model** (SR-01, SR-17): high-entropy (≥256-bit CSPRNG) secrets stored
  **only as a hash**, in a dedicated collection (credential id, owner Account ref, kind
  `delegated|service`, scope, `expires_at`, `revoked_at`, `last_used_at`, `created_by`). NOT JWTs —
  so a machine credential can never be replayed as a `token` cookie. Short-lived access + longer-lived
  refresh; revocation = row delete.
- **Separate machine resolver + `withAuth` machine branch** (SR-02, G-02): a resolver reachable only
  from `withAuth`'s machine branch, with NO import path from `getAuthedUser` or any SSR/UI code. Bearer
  header carries the credential. Import-graph/lint guard + negative tests enforce the partition.
- **On-behalf-of delegation via GitHub device flow** (SR-03, SR-04): per-user enrollment reusing the
  existing org + verified-email gates; every machine request resolves to one named human whose live
  Account `status==='active'` and `role` are re-read per request (offboarding is automatic).
- **Intersection scope + checked-in endpoint allowlist** (SR-05): access = caller perms ∩ allowlist;
  deny-by-default; host-admin capabilities permanently excluded for ALL machine credentials (even a
  host's own). `SystemConfig` excluded. Allowlist built from an actual route enumeration.
- **Crown-jewel protection at machine surfaces** (SR-06, SR-07): no machine-reachable response may
  contain `github_oauth_token_enc`, `github_oauth_refresh_token_enc`, or `password_hash`; positive
  projection extended to every machine read; token-encryption key (`GITHUB_OAUTH_ENC_KEY`) unreachable
  by any machine credential.
- **Per-account opt-in, default off** (SR-10): a new boolean gating whether that account's `email` +
  `github_login` may be returned to a machine credential; not backfilled to true; self-settable only;
  settings-surface toggle.
- **Field minimization** (SR-11) + **proxied GitHub reads use the caller's own user-to-server token,
  never the App installation token** (SR-14).
- **Machine-call audit fidelity + rate limiting** (SR-12, SR-13): RequestLog gains auth method,
  acting credential id, on-behalf-of caller, source IP; no silent discard on machine calls;
  per-credential rate limits + volume-anomaly alerting + `last_used_at`; pin `jwtVerify` algorithms.
- **Out-of-band minting only** (SR-18): operator CLI to mint/list/revoke — no HTTP route, no admin UI,
  no env-flag; excluded from the production bundle.
- **Governance** (SR-15, SR-16): named human owner per credential + reassign-or-revoke on departure;
  service-account inventory + per-service registration; revocation runbook referenced from
  `incident_response.md` Checklist A.
- **Adversarial acceptance suite** (§5.4): the 12 scenarios (cookie replay, deactivated caller, host
  escalation, blob exfil, prompt injection, consent gate, deny-by-default, audit fidelity, GitHub
  boundary, revocation, no-persistence, write denial), synthetic data only.

**Out of scope (this phase):**

- **All writes** (GATE-4 deferred): v1 grants no write capability. The schema is designed to
  accommodate writes (D-14) so no later redesign is needed, but no write scope is issued. A write
  slice is separately approved with its own threat-model addendum.
- **The MCP-repo side** (device-flow client, Windows DPAPI/keychain store, in-memory-only handling,
  untrusted-content fencing SR-08/G-05, SR-09 binding): separate effort in `example-org/m365-mcp`
  (run `/gsd:spec-phase` there with the same spec as locked input). Fencing (SR-08/G-05) is primarily
  MCP-side but TeamSync should label content as untrusted where it serves it.
- **Managed AWS host + network-path restriction** (GATE-1 deferred to later, GATE-3 N/A for v1): v1 is
  local-per-user.
- **Formal model-provider sub-processor assessment** (GATE-5 deferred): proceed on minimization; close
  later via a vendor-risk review.
- **Counsel determination** (GATE-6 deferred): build to the stricter (breach-notifiable) reading.

## Success Criteria (what must be TRUE)

1. A machine credential presented as a `token` cookie fails on both an API route and an SSR page
   (structurally, not by a check a refactor can remove) — T-01/SR-01/SR-02.
2. Every machine-authenticated request resolves to a named human whose live Account status is
   revalidated on that request; a `pending`/`suspended`/`denied` caller is refused with no MCP-side
   change — SR-03/SR-04.
3. No machine-reachable surface returns `github_oauth_token_enc`, `github_oauth_refresh_token_enc`, or
   `password_hash`; the token-encryption key is unreachable — SR-06/SR-07.
4. No machine credential reaches a host-admin capability, including a host's own — SR-05/G-07.
5. An account's `email`/`github_login` is returned only when that account's opt-in flag is true
   (default off, not backfilled) — SR-10.
6. Machine calls are logged with auth method, acting credential id, and on-behalf-of caller; a logging
   failure on a machine call is surfaced, not swallowed — SR-12.
7. v1 grants no write capability of any kind; every mutating route refuses a v1 credential — GATE-4.
8. Credentials are minted only by an out-of-band operator CLI — no HTTP/UI/env-flag path — SR-18.
9. The 12-scenario adversarial suite (§5.4) passes against synthetic accounts/data.

</domain>

<decisions>

## Implementation Decisions

All decisions below are transcribed from the authoritative spec (§2.1 D-1…D-17) and the
gate-disposition follow-up. IDs are kept aligned with the spec.

### Auth model + credential format (the constraint-critical core)

- **D-6 (spec): Machine credentials are opaque, hashed-at-rest, DB-backed secrets — NOT JWTs.** This
  is the control the locked "no login backdoor" constraint depends on. A JWT-format credential (even
  minted out-of-band) is cookie-replayable → recreates the 410'd login endpoint. Opaque credentials
  cannot parse as a session cookie. → SR-01, G-01.
- **D-3 / D-4 (spec): On-behalf-of delegation via GitHub OAuth device flow, per user.** Not a bare
  service token. Reuses `verifyOrgMembership` + `getPrimaryVerifiedEmail` verbatim so the org gate
  holds by construction. Caller's own status/role enforced per call. → SR-03, SR-04.
- **Resolver partition** (spec §1.2/3.3): the risk is that `resolveUserFromToken` (`code/src/lib/auth.ts:32`)
  is type-blind and shared by `withAuth` + `getAuthedUser`. The machine path uses a SEPARATE resolver;
  the human JWT-cookie path (Phase 10 D-01) is unchanged. → SR-02, G-02.
- **D-8 (spec): Scope = caller perms ∩ machine allowlist; host-admin excluded permanently** for every
  credential incl. a host's own (an agent that can approve a `pending` account can admit an identity to
  the org boundary). → SR-05, G-07.
- **D-7 / D-17-schema (spec): short-lived access token + longer-lived refresh; revocation = row delete;
  bounded access-token lifetime.** → SR-17.

### Data protection + privacy

- **D-9 (spec): `github_login` handle IS available (needed for @-mentions); the OAuth token blobs are
  NEVER returned** on any machine surface. → SR-06, G-06.
- **D-10 (spec): per-account opt-in toggle, DEFAULT OFF, gating that account's email + handle** — a
  second authorization axis (caller authorized AND subject consented). Not backfilled. → SR-10, G-10.
- **Key separation** (spec §3.4): `GITHUB_OAUTH_ENC_KEY` (Phase 10 D-19) unreachable by any machine
  credential — preserves the SHIELD/DE encryption safe harbour. → SR-07.
- **D-12 (spec): pass-through only; the MCP persists no TeamSync data** (MCP-side, but TeamSync serves
  minimized fields). → SR-11.
- **D-13 (spec): route ALL tiers (incl. GitHub-backed data) through TeamSync; MCP holds no GitHub
  credential of its own.** Installation tokens are org-wide + invisible to audit → "direct" is broader,
  not narrower. Proxied reads use the caller's own user-to-server token. → SR-14, G-08.

### Governance, audit, ops

- **D-17 (spec): harden machine-call audit** — auth method, acting credential id, on-behalf-of caller,
  source IP; no silent discard (`code/src/lib/auth.ts:77-88` currently `.catch(()=>{})`). Distinguish
  machine vs human calls by query. + per-credential rate limiting + anomaly alert + `last_used_at`;
  pin `algorithms:['HS256']` on the human `jwtVerify`. → SR-12, SR-13.
- **D-5 (spec): non-human triggers (future) = narrow endpoint-allowlisted service identity WITH a named
  accountable human owner**; owner departure forces reassign-or-revoke. → SR-15, SR-16.
- **D-16 (spec): reusable capability** (deliberately designed, per-service registration) — closes the
  CIS 5.5 service-account-inventory gap. → SR-16.
- **D-18 (spec): out-of-band minting only** — operator CLI; no HTTP route / admin UI / env-flag;
  excluded from prod bundle. → SR-18, G-03, G-11.

### Gate dispositions (from `02-Followup-Gate-Disposition.md`)

- **GATE-1 = RESOLVED: local per-user for v1** (managed AWS host deferred). Blast radius = one identity
  per host.
- **GATE-2 = RESOLVED: Windows DPAPI / OS keychain** for the local MCP's refresh credential; never
  `.env`. (MCP-side.)
- **GATE-3 = N/A for v1** (network-path restriction only meaningful for a managed host).
- **GATE-4 (writes) = DEFERRED**, **GATE-5 (model-provider assessment) = DEFERRED**,
  **GATE-6 (counsel) = DEFERRED** → tracked in
  `.planning/todos/pending/2026-07-24-mcp-teamsync-access-gates-4-5-6-resurface.md`; build to the
  stricter (breach-notifiable) reading meanwhile.

### Anti-patterns (spec §4 → guardrails G-01…12) — planner MUST honor

Never: mint a machine credential as a cookie-verifiable JWT (G-01) · put the type check only in
`withAuth` instead of the resolver (G-02) · add any HTTP/UI/env-flag mint path (G-03/G-11) ·
reactivate `password_hash`/un-410 `/api/auth/login` (G-04) · treat TeamSync content as instructions
(G-05) · return the OAuth blob / query `Account` without the positive projection (G-06) · grant
host-admin to any machine credential (G-07) · give the MCP its own GitHub credential (G-08) · persist
TeamSync data in the MCP (G-09) · default the opt-in ON or backfill it (G-10) · re-implement
TeamSync's authz inside the MCP (G-12).

</decisions>
