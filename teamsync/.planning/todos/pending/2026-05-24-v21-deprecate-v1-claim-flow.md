---
date_filed: 2026-05-24
target_milestone: v2.1
severity: POLISH (dead-code cleanup)
surfaced_by: P10 UAT-5 automation + v1 data sweep (commit b55a6d0)
related_bugs:
  - "#35"  # decline-branch email collision; reclassified as dead-code defect post-sweep
---

# v2.1: Deprecate the v1-claim code path

## Why this is filed

Phase 10 introduced a "v1 claim" flow (D-NEW-1) to migrate password-auth
v1 Accounts to v2 GitHub OAuth identity. The flow has three moving parts:

  - `findOrClaimV1Account` in `code/src/lib/github-app.ts` — returns
    `was_claim: true` when an incoming GitHub email matches an existing
    Account with `github_id: null`.
  - The `was_claim: true` branch in
    `code/src/app/api/auth/github/callback/route.ts:166-194` — sets a
    short-lived `claim_pending` JWT and 302s to `/login/claim`.
  - `code/src/app/api/auth/github/callback/confirm-claim/route.ts` —
    handles accept/decline decisions.
  - `/login/claim` UI (server + client components).

On 2026-05-24 the operator swept all v1 data (`b55a6d0`): 7 v1 Accounts
(`github_id: null`) + 22 v1 Projects (`github_repos.length === 0`) + 19
cascade rows. The DB now contains only v2 OAuth Accounts.

**Production consequence:** the `was_claim: true` branch can no longer
fire. The findOrClaimV1Account query for "Account with same email + no
github_id" returns null for every incoming sign-in. The claim_pending
JWT is never issued; /login/claim is never reached; /confirm-claim is
never hit. The entire claim path is dead code.

This also retroactively closes #35 (the decline-branch email collision):
the bug exists in code but can never trigger.

## v2.1 scope

### Remove dead code paths

1. **`findOrClaimV1Account`** — collapse to "create new Account or return
   existing matched-by-github_id". Remove the email-match-with-null-github_id
   branch entirely.
2. **`/api/auth/github/callback`** — remove the `result.was_claim` branch
   (lines 166-194). The callback always proceeds to JWT mint.
3. **`/api/auth/github/callback/confirm-claim`** — delete the route file
   entirely.
4. **`/login/claim`** page + sub-pages — delete.
5. **Claim-related test fixtures** — `code/src/test-utils/` references,
   any mocks in route.test.ts files.
6. **AuditLogAction enum** — keep `oauth_link` (audit history references
   it); just stop emitting going forward.

### Update tests

Remove all tests that exercise the claim flow. Add a regression test:
"v1-shape Account (`github_id: null`) cannot be created at runtime"
backed by a server-level guard if appropriate (or just at the seed
script level — production never spawns v1 rows).

### Update docs

- Phase 10 CONTEXT.md D-NEW-1: mark as DEPRECATED + reference this todo.
- 10-UAT.md UAT-4 + UAT-5: mark N/A with reference to b55a6d0 + this todo.
  (Already done in 8067e87 follow-up.)
- 10-04 PLAN.md scaffold/claim references: audit + clean up.

### Optional defensive hardening

Add a server-startup guard or weekly cron that asserts no Account has
`github_id: null`. If found, audit-log + email host. Catches accidental
re-introduction of v1-shape rows.

## Dependencies

None. Pure code cleanup. Can land in any v2.1 wave.

## Related references

- v1 sweep commit: `b55a6d0`
- Bug log #35: `.planning/UAT-BUG-LOG-2026-05-22.md`
- D-NEW-1 origin: `.planning/phases/10-github-auth-storage-hybrid-foundation/10-CONTEXT.md`
