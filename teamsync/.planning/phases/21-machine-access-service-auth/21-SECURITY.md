---
phase: 21
slug: machine-access-service-auth
status: verified
threats_open: 0
asvs_level: 2
created: 2026-07-25
verified_commit: cafb447
---

# Phase 21 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Register origin: authored at plan time across 9 plans (`21-01`…`21-09` `<threat_model>` blocks),
> sourced from the CISO spec `01-Security-Discussion-And-Build-Spec.md` §5.1 (T-01…T-12, authoritative
> IDs preserved). This audit **verifies** each declared mitigation exists in the implemented code —
> it does not invent new threats. Scope: TeamSync (`code/`) side only; the `m365-mcp` MCP client
> (device-flow client, DPAPI store, in-memory handling, agent-side content-fencing enforcement) is a
> separate repo/effort and is out of scope by design (`21-CONTEXT.md`).

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|----------------|
| Machine credential → human session path | An opaque, non-JWT machine secret must be structurally unable to authenticate a JWT-cookie session or SSR render. | Auth token / session identity |
| Resolver module reachability | `resolveMachineCaller` (machine resolver) must be unreachable by import from any SSR/UI module or the human resolver (`getAuthedUser`). | N/A (static/code boundary) |
| Machine caller → TeamSync route dispatch | Only explicit, checked-in, GET, non-host-admin, non-installation-token routes are reachable; everything else denies by default. | Application data (projects, inbox, roster, tags) |
| Account collection → machine response serializer | OAuth token blobs (`github_oauth_token_enc`/`_refresh_enc`) and `password_hash` must never cross this boundary; PII (`email`/`github_login`) crosses only with per-account subject consent. | Account PII + credential blobs |
| Machine serializer → token-encryption key | No machine surface may reach `GITHUB_OAUTH_ENC_KEY` / `decryptToken`. | Encryption key material |
| TeamSync → GitHub (on caller's behalf) | GitHub-backed reads proxied through TeamSync must use the caller's own user-to-server token, never the App installation token. | GitHub API scope/authorization |
| Human-authored content → LLM/agent context | Content served to a machine caller must be fenced as untrusted data (TeamSync-side half only). | Issue/comment prose |
| Standing machine credential → oversight | The audit log (`RequestLog`) is the only human-independent oversight of a non-human identity; must be attributable and non-droppable. | Request metadata (credential id, on-behalf-of, source IP) |
| Operator → credential minting | Minting happens only out-of-band via `scripts/machine-credential.ts`, gated on org+email verification; no HTTP/UI/env-flag path exists. | Credential issuance |
| MCP → refresh-exchange | `POST /api/machine/token` reissues bounded access credentials for an existing refresh credential but can never create a new identity. | Access-token reissuance |
| Standing machine identity → accountability | Every credential maps to a named human owner in an inventory reconciled 1:1 with the live `MachineCredential` collection. | Governance/ownership record |
| Unmanaged host → stored refresh credential | Out of TeamSync scope (MCP-side DPAPI/keychain storage); residual risk explicitly accepted (see Accepted Risks). | Refresh-credential secret at rest |

---

## Threat Register

Source: CISO spec §5.1 (T-01…T-12, IDs preserved verbatim). Disposition and evidence verified directly
against implemented code (grep + read, not doc/intent) on commit `cafb447`. Guardrail/gate cross-refs
(SR-NN/G-NN/GATE-NN) are the spec's own mitigation pointers, not separate threat IDs.

| Threat ID | Category | Component | Disposition | Mitigation | Status |
|-----------|----------|-----------|-------------|------------|--------|
| T-01 | Spoofing / Elevation | `machine-auth.ts` (opaque format) + `auth.ts` (resolver dispatch) + eslint partition guard | mitigate | Opaque non-JWT secret (`mc_<selector>_<verifier>`) whose `parseBearer` never matches a JWT (SR-01); separate `resolveMachineCaller` resolver, unreachable from `src/app/**` via `no-restricted-imports` (SR-02/G-01/G-02) | closed |
| T-02 | Elevation (confused deputy) | `resolveMachineCaller` live owner re-read; `withAuth` machine branch; device-flow enrollment gates | mitigate | Every resolution re-reads the live owner `Account` and rejects `status !== 'active'` (SR-04); enrollment gated on `verifyOrgMembership` + `getPrimaryVerifiedEmail` before any credential write (SR-03) | closed |
| T-03 | Elevation (privilege escalation) | `machine-allowlist.ts` `isHostAdminRoute` (unconditional) + `auth.ts` independent guard | mitigate | Host-admin route set excluded unconditionally — no `role`/caller argument in the check signature — applied as an independent second guard in `withAuth` even for a host owner's own credential (SR-05/G-07) | closed |
| T-04 | Information Disclosure | `machine-projection.ts` positive projection + all 7 `/api/machine/**` routes | mitigate | OAuth token blobs + `password_hash` excluded by absence from every machine field list (SR-06/G-06); no machine route queries `Account`/`Project` unprojected | closed |
| T-05 | Tampering (agent, prompt injection) | `machine-content.ts` `fenceUntrusted` + inbox detail/search routes | mitigate (TeamSync slice) | Human-authored Issue title/body wrapped in an explicit untrusted-data envelope with a standing do-not-execute label before reaching a machine response (SR-08/G-05); agent-side enforcement is MCP-side, out of scope | closed (TeamSync scope) |
| T-06 | Information Disclosure (credential theft at rest) | Unmanaged Windows machines holding refresh credentials (MCP-side) | accept (residual) + transfer (cross-repo) + mitigate (TeamSync-side bound) | GATE-1/GATE-2/SR-09/G-11 (DPAPI store, OS-user binding) are MCP-side, out of TeamSync scope. TeamSync-side bound: SR-17 short-lived access tokens + row-delete revocation (`machine-token-exchange.ts`, `MachineCredential` TTL index). Residual risk on ~5 unmanaged machines explicitly accepted in signed-off disposition | closed (accepted + cross-repo) |
| T-07 | Information Disclosure / Tampering | `machine-projection.ts` opt-in gate + `machine-opt-in.ts` self-only setter + settings toggle | mitigate | `email`/`github_login` withheld unless `machine_access_opt_in === true`; default off, not backfilled, absent-reads-false (SR-10/G-10); toggle settable only by the account holder via `getAuthedUser()`-keyed update | closed |
| T-08 | Information Disclosure / Repudiation | `machine-audit.ts` `logMachineCall` + `machine-rate-limit.ts` `overRateLimit`/anomaly | mitigate | Attributable, distinguishable, never-swallowed machine audit log (SR-12); per-credential rate limit (429) + once-per-window anomaly signal to both CloudWatch and a durable `AuditLog` row + `last_used_at` maintenance (SR-13) | closed |
| T-09 | Elevation (GitHub boundary bypass) | `machine-allowlist.ts` `INSTALLATION_TOKEN_ROUTES` exclusion + inbox routes via `withFreshToken` | mitigate | No machine route reaches `getInstallationOctokit`; GitHub-backed reads (inbox list/detail/search) proxy through the caller's own token via the existing lib-gate (SR-14); broader repo-file/-structure routes deferred out of v1 by operator confirm, re-add only as a reviewed allowlist diff | closed |
| T-10 | Repudiation (orphaned identity) | `service-account-inventory.md` + `machine-credential-revocation-runbook.md` + `verify-service-account-inventory.ts` + `MachineCredential.owner_account_id` (required ref) | mitigate | Schema-level "no credential without a resolvable owner" (`ref: 'Account', required: true`); checked-in inventory reconciled 1:1 by a read-only script; owner-deactivation surfaced for reassign-or-revoke; written, anchored revocation runbook (SR-15/SR-16) | closed |
| T-11 | Elevation (refresh-token abuse) | `machine-token-exchange.ts` `reissueAccessToken` + `MachineCredential` TTL + CLI `revoke` | mitigate | Bounded access-token lifetime (1h TTL) + longer-lived, row-delete-revocable refresh credential; reissue takes no identity argument (G-03); deleting the refresh row blocks all further reissue (SR-17) | closed |
| T-12 | Elevation (latent password-path reactivation) | `machine-auth.ts` / `machine-projection.ts` / `/api/auth/login` | mitigate | No machine code path reads or reactivates `password_hash`; `/api/auth/login` remains `410 Gone` (G-04) | closed |

**Related requirement (not a T-NN threat, verified alongside the register):** **GATE-4** (write denial) —
`isWriteMethod` + `withAuth` machine branch refuse every non-GET method unconditionally; v1 grants zero
write capability. Verified closed (`machine-allowlist.ts`, `auth.ts`, acceptance scenario #12).

*Status: closed · open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party/cross-repo)*

---

## Evidence Log (file:line / test citations)

| Threat ID | Evidence |
|-----------|----------|
| T-01 | `code/src/lib/machine-auth.ts:117-127` (`parseBearer` — a JWT never matches `mc_` prefix), `:149-169` (`resolveMachineCaller`); `code/eslint.config.mjs:66-82` (`no-restricted-imports` on `src/app/**/*.{ts,tsx}`); `code/src/lib/auth.ts:79-90` (Bearer dispatch, `getAuthedUser` untouched); `code/src/lib/machine-auth.test.ts` (13 tests); `code/src/lib/auth.machine-branch.test.ts` (9 tests, incl. cookie-replay 401); `machine-access.acceptance.test.ts` §5.4 #1 (L138-165) |
| T-02 | `code/src/lib/machine-auth.ts:165-168` (live owner re-read, `status !== 'active'` reject); `code/scripts/machine-credential.ts:101,110` (`verifyOrgMembership`/`getPrimaryVerifiedEmail` gates before any write); `machine-access.acceptance.test.ts` §5.4 #2 (L165-186, pending→suspended→denied) |
| T-03 | `code/src/lib/machine-allowlist.ts:166-168` (`isHostAdminRoute`, path-only signature, no `role` param); `code/src/lib/auth.ts:106-113` (independent guard, applied even when `isAllowlisted` already excludes it); `machine-allowlist.test.ts`; `auth.machine-branch.test.ts` (host-owner 403); `machine-access.acceptance.test.ts` §5.4 #3 (L186-206); `uat-machine-host-escalation.ts` (live probe) |
| T-04 | `code/src/lib/machine-projection.ts:54-104` (`MACHINE_ACCOUNT_FIELDS` positive list; blobs never named); all 7 `code/src/app/api/machine/**/route.ts` (thin controllers, no raw `Account`/`Project` query); `machine-projection.test.ts`; `accounts/route.test.ts`; `machine-access.acceptance.test.ts` §5.4 #4 (L206-333, walks all 7 endpoints) |
| T-05 | `code/src/lib/machine-content.ts:39-41` (`fenceUntrusted`); used in `.../inbox/[issueNumber]/route.ts` and `.../inbox/search/route.ts`; `machine-access.acceptance.test.ts` §5.4 #5 (L333-388) |
| T-06 | `03-Sign-Off-Review.md` §D.1 + §H (residual risk explicitly accepted, 2026-07-24); `code/src/lib/machine-token-exchange.ts` (bounded reissue); `code/src/models/MachineCredential.ts:59` (TTL index) |
| T-07 | `code/src/lib/machine-projection.ts:87-90` (`projectMachineAccount` gate); `code/src/lib/actions/machine-opt-in.ts:28-33` (self-only, `getAuthedUser()`-keyed, no id param); `code/src/app/settings/page.tsx:9,52,202,393` (toggle wiring); `machine-opt-in.test.ts`; `machine-access.acceptance.test.ts` §5.4 #6 (L388-422) |
| T-08 | `code/src/lib/machine-audit.ts:56-97` (`logMachineCall`, awaited, `dual_write_failed` surfacing, never a bare `.catch(()=>{})`); `code/src/lib/machine-rate-limit.ts:111-168` (`overRateLimit`, atomic `$inc`, anomaly flip → console.log + `recordAudit`); `code/src/lib/auth.ts:118-144` (awaited call sites); `machine-audit.test.ts`; `machine-rate-limit.test.ts`; `machine-access.acceptance.test.ts` §5.4 #8 (L440-509) |
| T-09 | `code/src/lib/machine-allowlist.ts:110-117,170-173` (`INSTALLATION_TOKEN_ROUTES`/`isInstallationTokenRoute`); `grep -rn "getInstallationOctokit" src/app/api/machine/` → zero production matches (test-only mock asserting non-invocation); inbox routes use `withFreshToken` via the Plan 17-02 lib-gate; `machine-access.acceptance.test.ts` §5.4 #9 (L509-542) |
| T-10 | `service-account-inventory.md`; `machine-credential-revocation-runbook.md`; `code/scripts/verify-service-account-inventory.ts` (read-only reconciliation, confirmed zero mutating calls); `code/src/models/MachineCredential.ts:43` (`owner_account_id` required ref) |
| T-11 | `code/src/lib/machine-token-exchange.ts:50-82` (`reissueAccessToken` — no identity argument, `token_type !== 'refresh'` rejected, 1h access TTL); `code/scripts/machine-credential.ts` (`revoke` verb, row delete); `code/src/app/api/machine/token/route.test.ts`; `machine-access.acceptance.test.ts` §5.4 #10 (L542-582) |
| T-12 | `grep -n "password_hash" code/src/lib/machine-auth.ts code/src/lib/machine-projection.ts` → no matches; `code/src/app/api/auth/login/route.ts` → `410 Gone`, unchanged |
| GATE-4 | `code/src/lib/machine-allowlist.ts:122-124` (`isWriteMethod`); `code/src/lib/auth.ts:94-96` (403 on write); `machine-access.acceptance.test.ts` §5.4 #12 (L614-end) |

**Independent verification run for this audit (commit `cafb447`):**
- `pnpm --dir code exec tsc --noEmit` → clean.
- `pnpm --dir code lint` → 0 errors (11 pre-existing warnings, unrelated files, out of phase scope).
- `pnpm --dir code test:run` (targeted: `machine-access.acceptance.test.ts`, `auth.machine-branch.test.ts`, `machine-auth.test.ts`, `machine-allowlist.test.ts`, `machine-projection.test.ts`, `machine-audit.test.ts`, `machine-rate-limit.test.ts`, `src/app/api/machine`) → **10 test files / 77 tests, all passed.**
- All 12 §5.4 acceptance scenarios confirmed present as named `describe` blocks in `machine-access.acceptance.test.ts` (grep-verified, not assumed from SUMMARY prose).
- `grep -rn "getAuthedUser" code/src/app/api/machine/` → zero matches (machine path never touches the SSR/session resolver).
- `grep -rn "machine-credential" code/src/app code/server.ts` and `grep -rnE "mintSecret" code/src/app code/server.ts` → zero matches (SR-18 bundle exclusion holds).

---

## Unregistered Flags

No SUMMARY.md across plans 21-01…21-09 contains a `## Threat Flags` section. Independently reviewing
every new attack surface introduced by this phase (7 `/api/machine/**` routes, the refresh-exchange
route, the operator CLI, two live UAT probe scripts under `code/scripts/`, the settings toggle, the new
`MachineRateWindow` collection, and the new `AuditLog` action `machine_rate_anomaly_detected`) — each
maps to an existing T-01…T-12 / GATE-4 entry above. One item flagged for awareness (not a gap):

- **`code/scripts/uat-machine-host-escalation.ts` / `uat-machine-cookie-replay.ts`** call `mintSecret`/
  `hashVerifier` directly (the same primitives the operator CLI uses) rather than going through
  `scripts/machine-credential.ts`. This is the same class of out-of-band, `tsx`-only, non-HTTP tooling
  as the sanctioned CLI (not reachable from `src/app/**` or `server.ts` — confirmed by grep), used only
  to mint synthetic/throwaway credentials for live probes and cleaned up on exit. Does not create a new
  minting surface distinct from what SR-18/G-03 already govern. **Informational, not a threat gap.**

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|--------------|------|
| AR-01 | T-06 | Refresh credentials live on ~5 unmanaged personal Windows machines (BitLocker/AV/patch status unverified, CIS 3.6 open High gap). Mitigated by OS-encrypted DPAPI store (MCP-side, cross-repo), short-lived access tokens + row-delete revocation (TeamSync-side SR-17), and per-OS-user credential binding (MCP-side SR-09). Blast radius bounded to one identity per host. | David (david@example.com), final approver | 2026-07-24 |
| AR-02 | GATE-5 (model-provider egress, referenced by T-07) | The MCP feeds TeamSync data to an LLM, making the model provider a sub-processor of employee PII. Interim: minimize by design now (SR-10/SR-11); formal vendor assessment deferred, tracked in `.planning/todos/pending/2026-07-24-mcp-teamsync-access-gates-4-5-6-resurface.md`. | David (david@example.com) | 2026-07-24 |
| AR-03 | GATE-6 (SHIELD §899-aa(1)(b)(2) legal question, referenced by T-04/T-06) | Whether an encrypted OAuth token-pair + email makes the `Account` collection breach-notifiable is an open legal question. Build proceeds on the stricter reading (assume yes; encryption-key separation maintained per SR-07). Counsel engagement is a separate, non-blocking track. | David (david@example.com) | 2026-07-24 |
| AR-04 | GATE-4 (write capability, referenced by GATE-4 row above) | v1 ships strictly read-only by design; schema (`token_type`, `scope`) is write-capable-ready but no write path is wired. Re-opening write capability requires a separate approval + reviewed diff. | David (david@example.com) | 2026-07-24 |

*Source: `03-Sign-Off-Review.md` §D, §E, §H — David is documented there as "the project's final approver," overriding the spec's generic owner/delegate routing.*

*If none: "No accepted risks." — not applicable here; see table above.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|----------------|--------|------|--------|
| 2026-07-25 | 12 (+ GATE-4) | 13 | 0 | gsd-security-auditor (independent code verification against commit `cafb447`) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log (AR-01…AR-04)
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-07-25 (security-audit pass; production credential-minting execution gate
and CISO capability sign-off were independently confirmed by the executing plans against
`03-Sign-Off-Review.md` §H — David, final approver, 2026-07-24 — prior to this audit; this audit
verifies the resulting *code*, not the sign-off record itself).

### Open operational items (not code gaps — tracked for completeness)

1. Live execution of the two UAT probes (`uat-machine-host-escalation.ts`, `uat-machine-cookie-replay.ts`)
   against a running dev server — deferred to the operator's batched manual-verification sweep.
2. The first real GitHub device-flow enrollment (`pnpm tsx scripts/machine-credential.ts mint`) — zero
   credentials minted against a real owner as of this audit; `service-account-inventory.md` §1 correctly
   shows zero rows.
3. The external, org-wide `incident_response.md` Checklist A should be updated with a forward-link to
   `machine-credential-revocation-runbook.md` — cannot be done from this repository.
4. GATE-6 counsel engagement (SHIELD §899-aa(1)(b)(2)) remains a separate, non-blocking legal track.

None of the above block `threats_open: 0` — they are operational/documentation follow-ups already
tracked in the phase's own SUMMARY files and `03-Sign-Off-Review.md`.
