# Phase 10: GitHub Auth + Storage Hybrid Foundation - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `10-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 10-github-auth-storage-hybrid-foundation
**Areas discussed:** #1 OAuth ↔ JWT integration, #2 Project ↔ Repo schema + v1/v2 coexistence, #3 Audit log location + schema, #4 v1 → v2 migration UX

**Areas at Claude's discretion (not discussed):** #5 Branch protection + signed commits enforcement, #6 Per-repo access denial UX

---

## Area #1 — OAuth ↔ JWT Integration

**Initial selection (gray-area pick):** Locked the "bridge model" recommendation: GitHub OAuth on sign-in mints our own JWT; existing `withAuth` HOF + cookie + RevokedToken denylist + DB status check pattern is preserved. Encrypted OAuth token stored on Account doc.

**Sub-decision asked:** How should v1 password-based accounts transition to GitHub OAuth at v2.0 cutover?

| Option | Description | Selected |
|--------|-------------|----------|
| One-time link prompt at next login | v1 password login stays for grace period. After user authenticates with password, server shows "Link your GitHub account to continue" — user does OAuth dance — server attaches `github_id` to existing Account doc — password deactivated. Account history preserved via same `_id`. | ✓ |
| Hard cutover — password sign-in disabled at v2.0 deploy | All users must sign in via GitHub OAuth at v2.0 deploy. Match v1 Accounts by `email` field; create new Account on no-match. Risk: edge case where v1 email ≠ GitHub email orphans v1 thread history. | |
| Maintain dual sign-in indefinitely | Both password + OAuth work forever. Simpler short-term; doubles auth surface long-term; complicates C-15 mitigation set. | |

**User's choice:** Option 1 (one-time link prompt).

**Notes:** Lowest-risk migration. Preserves all v1 account history (threads, replies, activity_logs) via the same MongoDB `_id`. Grace period length not explicitly defined — captured as Claude's discretion item; plan-phase researcher should propose a duration based on team size and rollout timing.

---

## Area #2 — Project ↔ Repo Schema + v1/v2 Coexistence

**Initial selection (gray-area pick):** Locked the presence-based recommendation: extend Project model with optional `github_repo` field; absence = v1 mode, presence = v2 mode; queries return both mixed.

**Sub-decision asked:** Lean schema vs forward-compatible-from-day-1 vs explicit storage_mode enum?

| Option | Description | Selected |
|--------|-------------|----------|
| Lean: single object, 3 fields | `github_repo: { owner, name, default_branch }`. Easiest in v2.0. v2.1 multi-repo migrates to array — needs schema migration script. | |
| Forward-compat: array from day 1 | `github_repos: [{ owner, name, default_branch }]`. v2.0 enforces length=1; v2.1 lifts constraint. Avoids future schema migration. | ✓ |
| Explicit storage_mode enum | `storage_mode: 'db' \| 'github'` + nullable `github_repo` field. Most explicit but adds redundant field; useful only for hypothetical v3 third mode. | |

**User's choice:** Option 2 (array from day 1).

**Notes:** Avoids the v2.1 migration script entirely. Captured in CONTEXT.md D-05 + D-06 with explicit `length === 1` validation requirement for all v2.0 route handlers.

---

## Area #3 — Audit Log Location + Schema

**Initial selection (gray-area pick):** Locked dual-write recommendation: new `AuditLog` MongoDB collection (365-day TTL, schema with `account_id`, `action`, `repo`, `target_path`, etc.) + structured `console.log` JSON lines for CloudWatch metric filters.

**Sub-decision asked:** What does the audit log capture — writes only, or also OAuth lifecycle, or also reads + fetches?

| Option | Description | Selected |
|--------|-------------|----------|
| Writes only | `git_commit`, `git_push`, `repo_link`, `repo_unlink`. Smallest CISO-review surface; meets letter of GHAUTH-06. Reads + signins go to RequestLog. | |
| Writes + OAuth lifecycle | Above + `oauth_signin`, `oauth_token_refresh`, `oauth_link`, `oauth_unlink`. Adds identity-event trail. Cleaner sign-in forensics. | ✓ |
| Full git activity — writes + reads + fetches | Every team-sync-originated GitHub API call audited. Most defensible at CISO review; high volume (READ-02 fetches scale with page views). Needs aggressive TTL trim or sampling. | |

**User's choice:** Option 2 (writes + OAuth lifecycle), with explicit note: "start with 2; note option 3 as a potential upgrade in later v2.x waves".

**Notes:** Pragmatic middle-ground. Option 3 captured as a v2.X upgrade trigger in CONTEXT.md Deferred Ideas. Trigger: CISO review requests it, OR observed audit gaps in v2.X incidents.

---

## Area #4 — v1 → v2 Migration UX

**Initial selection (gray-area pick):** Locked the per-project wizard recommendation: "Migrate to GitHub repo" button on Project detail page → 4-step modal (paste URL → profile → conventions → confirm) → no bulk migrate / no auto-prompt.

**Sub-decision asked:** How should the migration wizard handle empty-but-existing vs populated-existing repos — scaffold profile templates always, or only on empty repos, or never?

| Option | Description | Selected |
|--------|-------------|----------|
| Profile scaffolds only into empty repos | Empty repo gets full profile starter (README, docs/, src/ etc.) as first commit. Populated repo skips scaffolding; conventions just apply on render. Matches OQ-03 (profile = template AND render-config). | |
| Always offer scaffold (with merge prompt for non-empty) | Even on populated repo, wizard offers to add missing profile-template files with per-file merge-or-skip. More flexible; commits into a repo that might have its own conventions. | ✓ |
| Never scaffold — profile is render-config only | Profile never writes to repo; only affects rendering. Empty-repo case shows empty project; user adds files via Phase 12 editor. Loses "opt-in scaffold" half of OQ-03. | |

**User's choice:** Option 2 (always offer scaffold with merge prompt for populated repos).

**Notes:** User added strategic context that significantly shapes downstream phases:

> "the goal is to have a standardized base repo structure. any additional customizations on top of that are up to the user, but the potential 'own conventions' per repo should eventually be either phased out or merged into the default structure"

This means:
- Standardization is the long-term goal (canonical profile structures spread across all team-sync-backed repos)
- `.team-sync.yml` overrides are TRANSITIONAL (acceptable for now; eventually phase out or absorb into profile templates)
- Phase 11 should emit telemetry on per-repo convention deviations so we know what to absorb into profiles over time

Captured in CONTEXT.md D-13 + D-14 + Specifics section + Deferred Ideas (long-term phase-out trigger).

---

## Claude's Discretion (defaults locked without discussion)

### #5 — Branch protection + signed commits enforcement
- GitHub App's GPG bot signs ALL team-sync-originated commits (one identity, not per-user GPG)
- Branch protection documented in SETUP.md as a repo-admin checklist
- New on-demand `/api/admin/branch-protect-audit` endpoint inspects all linked repos for missing protections (read-only check; logs to AuditLog)
- Programmatic enforcement (rejecting writes to unprotected repos) deferred to v2.X CISO review pass

### #6 — Per-repo access denial UX
- Sign-in succeeds globally as long as user authenticates with GitHub OAuth in the example-org org
- Inaccessible v2-mode projects render inline "no-access" state: "You don't have access to this repo. Ask the project owner to add you on GitHub." + deep-link to repo + "Refresh" button
- OAuth callback failure (user not in example-org org at all) surfaces "Access denied: contact your team admin" with no session created

---

## Deferred Ideas

- **AuditLog Option 3 — full git-activity coverage** (v2.X upgrade trigger; CISO review request OR audit gaps observed in production)
- **Programmatic branch-protection enforcement** (v2.X CISO review pass; locked as the formal CISO action item per D-17)
- **`.team-sync.yml` per-repo overrides phase-out / absorption** into canonical profile templates (long-term; needs telemetry + admin "promote to canonical" mechanism)
- **Separate GitHub OAuth App** (the C-15/C-19 two-entity model) as a migration target if CISO review (v2.X) rejects the single-App model
- **OAuth grace period duration** — left for plan-phase researcher to propose based on team size and rollout timing

---

*Phase: 10-github-auth-storage-hybrid-foundation*
*Discussion logged: 2026-05-21*
