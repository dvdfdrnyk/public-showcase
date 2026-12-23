# Phase 14: SES Email Migration + Secrets Wiring - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `14-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 14-ses-email-migration-secrets-wiring
**Areas discussed:** #1 Email abstraction + local-dev story, #2 Secrets injection mechanism, #3 "From" address + SES production access path, #4 Bounce/complaint handling depth

**Areas at Claude's discretion (not discussed):** #5 Secret rotation policy, #6 Anthropic graceful-fallback verification methodology

---

## Area #1 — Email Abstraction + Local-Dev Story

**Initial selection (gray-area pick):** Locked the recommendation: extract `code/src/lib/email/transport.ts` provider abstraction with `EMAIL_PROVIDER=ses|smtp` env switch.

**Sub-decision asked:** How rich is the abstraction — narrow for digest only, generic for future PC-03, or full email framework with template engine?

| Option | Description | Selected |
|--------|-------------|----------|
| Generic `sendEmail({to, subject, text, html?, reply_to?})` | Single generic function ready for any email type. ~50 LOC. v2.1 PC-03 plugs in without refactor. | |
| Narrow `sendDigestEmail(account, threads)` for v2.0 | Tightly coupled to digest. ~30 LOC. v2.1 refactors to unify. | |
| Full email framework with template engine | Templates directory + engine (Handlebars/MJML/Mustache) + variable interpolation + named templates per type. ~200 LOC. Most future-proof. | ✓ |

**User's choice:** Option 3 (full email framework).

**Notes:** Scope expansion beyond C-03's "~1hr swap" estimate accepted. User invests in email infrastructure upfront so v2.1 PC-03 inbox emails plug in without refactor. Template engine choice deferred to plan-phase researcher (defaulting to Handlebars if no clear winner; alternatives: MJML for HTML-email-specific, Mustache for minimal). Captured in CONTEXT.md D-01..D-04 + Specifics.

---

## Area #2 — Secrets Injection Mechanism

**Initial selection (gray-area pick):** Locked the recommendation: App Runner's native Secrets Manager ARN env-var mapping (no container-side SecretsManagerClient calls).

**Sub-decision asked:** How should the JSON-structured `teamsync/github-app` secret be injected — per-key, whole-blob, or hybrid split?

| Option | Description | Selected |
|--------|-------------|----------|
| Per-key injection via App Runner JSON syntax | 5 separate env vars (GITHUB_APP_ID, GITHUB_INSTALLATION_ID, etc.) extracted from secret JSON via `:key::` syntax. Zero JSON parsing in code. Each var visible in App Runner UI. | |
| Whole-blob injection + container-side parse | Single env var `GITHUB_APP_SECRET` contains full JSON; container parses on boot. Resilient to secret-shape evolution. | ✓ |
| Hybrid: per-key for tokens, blob for PEM | Split into 2 separate Secrets Manager entries; cleanest separation. Requires re-splitting current consolidated secret. | |

**User's choice:** Option 2 (whole-blob injection) with note: "the anthropic API key still needs to be added soon, so the shape will definitely change soon."

**Notes:** Rationale: anticipated github-app secret shape evolution (webhook secret field for v2.1, additional fields as scope grows). Per-key CDK config would require CDK redeploy on every shape change. Blob injection isolates schema evolution to application code. Container `code/src/lib/github/app-secret.ts` parses on boot with shape validation; missing required fields → fail-fast (App Runner restarts; health-check fails until secret is fixed). Captured in CONTEXT.md D-05..D-08 + Specifics.

---

## Area #3 — "From" Address + SES Production Access Path

**Initial selection (gray-area pick):** Locked the recommendation: `noreply@teamsync.example.com` subdomain isolation; SES domain verification via GoDaddy TXT records; production access request 24-48hr AWS lead time.

**Sub-decision asked:** Reply-To header — replies bounce, self-loop to recipient, or land at a real human address?

| Option | Description | Selected |
|--------|-------------|----------|
| Same as From: noreply@ — replies bounce/auto-suppressed | Reply-To omitted or = From. Replies to noreply@ either bounce naturally (standard SMTP 550) or hit an SES inbound rule that auto-bounces with friendly message. Cleanest do-not-reply semantics. | ✓ |
| Reply-To = recipient's own address (self-loop) | Reply goes back to user's own inbox. Strange but harmless. | |
| Reply-To = real human address (team-admin@example.com) | Replies hit a real inbox where someone can triage. Risk: replies ignored if no triage owner. | |

**User's choice:** Option 1 (same as From, replies auto-bounce).

**Notes:** SES inbound rule for friendly bounce message is optional polish; default for v2.0 is standard SMTP 550 reject (free, slightly less friendly). Polish flagged as v2.X trigger. Captured in CONTEXT.md D-09..D-11.

---

## Area #4 — Bounce/Complaint Handling Depth

**Initial selection (gray-area pick):** Locked the recommendation: lightweight admin visibility — SNS → Lambda → `EmailEvent` MongoDB collection + admin Settings panel + auto-suppression.

**Sub-decision asked:** Auto-suppression thresholds — when does an account get auto-suppressed?

| Option | Description | Selected |
|--------|-------------|----------|
| Bounce: 3 hard bounces in 30d → suppress. Complaint: 1 occurrence → immediate | Bounces tolerate retries (transient mailbox-full etc.); complaints (spam markings) are zero tolerance to protect sender reputation. | ✓ |
| Bounce: 1 hard bounce → suppress immediately. Complaint: 1 → immediate | Most conservative; protects SES aggressively; risk of permanent suppression on transient bounces. | |
| Bounce: 5 in 30d. Complaint: 2 in 60d | Most lenient; risk of AWS SES throttling sending domain if complaint rate >0.1%. | |

**User's choice:** Option 1 (3 hard bounces in 30d + 1 complaint immediate).

**Notes:** Hard bounce = permanent (bad address); transient bounces (mailbox full, server down) get SES's own retry logic and do NOT count toward suppression. Zero tolerance for complaints aligns with AWS SES's domain-level 0.1% complaint-rate suspension threshold. Manual un-suppress via admin Settings UI. Suppression doesn't affect in-app notifications — user still sees digest in `/digest` page + notification badge. Captured in CONTEXT.md D-12..D-16.

---

## Claude's Discretion (defaults locked without discussion)

### #5 — Secret rotation policy
- Manual rotation for v2.0; operator updates Secrets Manager value + forces App Runner deployment to pick up new value
- Auto-rotation via Lambda flagged as v2.X CISO review wave trigger
- Special considerations for future auto-rotation: jwt-secret needs graceful overlap window (multiple valid keys); github-oauth-enc-key needs re-encryption of all stored OAuth tokens — both non-trivial

### #6 — Anthropic graceful-fallback verification methodology
- Phase 14 includes a verification task (`autonomous: false`):
  1. Confirm `ANTHROPIC_API_KEY` is NOT set in App Runner runtimeEnvironmentSecrets
  2. Deploy Phase 14 changes
  3. Manually trigger `runAutoDetect` via temporary admin route OR await nightly cron
  4. Confirm logs: `[auto-detect] Anthropic API key missing; synopsis fallback applied`
  5. Confirm MongoDB: new Update doc with `synopsis_fallback: true`
  6. Confirm AuditLog: new entry with `anthropic_unavailable_fallback` action (NEW enum entry)
  7. UI: project page shows thread with "Retry synopsis generation" button (v1 ThreadCard pattern)
- Marks OPS-02 as verified; documented in `14-VERIFICATION.md`

### Additional Claude discretion captured in CONTEXT.md
- **D-19: SES configuration set name** `TeamSync-DefaultConfigurationSet` — single config set for v2.0; per-template sets v2.X trigger
- **D-20: Local-dev template editing** — `.hbs` files version-controlled; `npm run dev` picks up changes on file save; production templates bundled into Docker image; runtime parse errors log + skip the email (per-message isolation)

---

## Deferred Ideas

### v2.X upgrade triggers
- Auto-rotation Lambdas for secrets (v2.X CISO review wave)
- Per-template SES configuration sets (5+ template types trigger)
- HTML email visual design polish (Claude Design audit wave)
- SES inbound rule for friendly noreply bounces (D-10 alternative)
- EmailEvent admin panel pagination + advanced filtering (when low-volume assumption breaks)

### v2.1+ feature waves
- PC-03 inbox templates (mention, task_assigned, task_due, etc.) — Phase 14 ships placeholder stubs; v2.1.1 PC-03 wires them
- Webhook secret field in `teamsync/github-app` (anticipated shape evolution)
- Anthropic API key restoration (v2.1 — D-18 verification confirms v2.0 fallback works)

### Cross-phase prereqs noted for downstream
- **Phase 15 OPS-02**: Phase 14 D-18 owns the Anthropic-fallback verification; Phase 15 OPS-02 marks as satisfied with reference back to Phase 14 evidence
- **Phase 10 D-19 carry-forward COMPLETED**: github-oauth-enc-key staged in Phase 14 D-07 ✓
- **Phase 13 D-15 carry-forward COMPLETED**: AppRunnerInstanceRole extended (NOT new role) in Phase 14 D-08 ✓
- **Phase 13 D-09 carry-forward**: SES per-service cost alarm pre-configured by Phase 13 starts firing once Phase 14 ships SES traffic

### Folded Todos
None — no pending todos had `resolves_phase: 14` after /gsd:new-milestone phase-link scan.

### Reviewed Todos (not folded)
- `2026-05-20-anthropic-teams-console-unification.md` — already deferred to v2.1 wave; not Phase 14 specifically. Phase 14 D-18 verifies fallback works correctly so v2.1 can build on that baseline.

---

*Phase: 14-ses-email-migration-secrets-wiring*
*Discussion logged: 2026-05-21*
