---
status: resolved
trigger: "Active worker avatars/indicators on project cards/rows on /projects don't appear even when team members have that project toggled as 'working on today'"
created: 2026-03-14T00:00:00Z
updated: 2026-05-24
resolved_at: 2026-05-24
resolved_in: 2103a4f
resolution_note: "fix(02-08): use account.working_on_today for active worker filter — replaced stale project.active_workers read with cross-collection lookup against Account.working_on_today. Archived in v2.1 hygiene wave."
---

## Current Focus

hypothesis: confirmed — active_workers on Project documents is never updated when accounts toggle working_on_today
test: traced full data path from /today PUT route through to ProjectCard rendering
expecting: n/a — root cause confirmed
next_action: apply fix

## Symptoms

expected: When a user toggles a project as "working on today" on /team, their avatar appears on that project card on /projects
actual: No avatars appear — active workers section always shows "0 active" / "—"
errors: none (silent mismatch)
reproduction: Toggle any project as "working on today" on /team, navigate to /projects
started: unknown — likely always been broken

## Eliminated

- hypothesis: accounts are not fetched on /projects page
  evidence: page.tsx line 17-20 fetches /api/accounts, passes to ProjectsPageClient, which passes to every ProjectCard/ProjectRow
  timestamp: 2026-03-14

- hypothesis: accounts prop not passed to ProjectCard/ProjectRow
  evidence: ProjectsPageClient.tsx lines 381, 392, 405 all pass accounts={accounts}
  timestamp: 2026-03-14

- hypothesis: matching logic uses wrong field on account (e.g. wrong field name)
  evidence: Both components correctly use account.working_on_today — but they DON'T. They use project.active_workers. See below.
  timestamp: 2026-03-14

## Evidence

- timestamp: 2026-03-14
  checked: ProjectCard.tsx line 30-32, ProjectRow.tsx line 30-32
  found: |
    const activeWorkers = accounts.filter((a) =>
      project.active_workers.includes(a._id)
    );
  implication: Components look for accounts whose _id appears in project.active_workers (a field on the Project document)

- timestamp: 2026-03-14
  checked: Project model (Project.ts line 10, 41)
  found: active_workers is a stored array of ObjectIds on the Project document, refs Account. It is NOT computed at query time.
  implication: active_workers must be explicitly written/synced when a user toggles today

- timestamp: 2026-03-14
  checked: /api/accounts/[id]/today/route.ts (full file)
  found: PUT handler only calls Account.findByIdAndUpdate with $set: { working_on_today: project_ids }. It does NOT touch Project.active_workers at all.
  implication: Project.active_workers is NEVER updated when a user sets working_on_today. The two fields are entirely independent.

- timestamp: 2026-03-14
  checked: /api/projects/route.ts + lib/projects.ts
  found: getActivitySortedProjects is a pure aggregation pipeline — it reads Project documents as-is and never joins/derives active_workers from Account.working_on_today
  implication: active_workers on every project remains whatever was last written there (likely empty []) forever unless explicitly updated

- timestamp: 2026-03-14
  checked: AccountListItem type (types/project.ts line 21-27)
  found: AccountListItem has working_on_today: string[] — so the accounts array in the client does carry this data
  implication: The fix could live entirely in the frontend filter logic, with no backend changes required

## Resolution

root_cause: |
  The components (ProjectCard, ProjectRow) filter accounts by checking whether the account's _id is in
  project.active_workers — a stored field on the Project MongoDB document that is NEVER updated when users
  toggle "working on today". The toggle only writes to Account.working_on_today.

  These are two completely independent data stores with no sync between them:
  - Account.working_on_today → updated by /api/accounts/[id]/today PUT
  - Project.active_workers   → never updated (stale / always empty)

  The filter logic in the components is backwards: instead of asking
    "which accounts have this project in their working_on_today?"
  it asks:
    "which accounts are in this project's active_workers list?"

  Since active_workers is never written, the answer is always zero.

fix: |
  Change the filter in both ProjectCard.tsx (line 30) and ProjectRow.tsx (line 30) from:

    accounts.filter((a) => project.active_workers.includes(a._id))

  to:

    accounts.filter((a) => a.working_on_today.includes(project._id))

  This reads the relationship from the correct side — it asks which accounts
  have this project in their today list, using the data that IS kept up to date.

  No backend changes are needed. The accounts array already carries working_on_today
  as string[] (AccountListItem type), and the optimistic update in handleTodayToggle
  (ProjectsPageClient.tsx lines 173-177) already mutates accounts.working_on_today,
  so the fix will work for both the initial render and live toggles.

verification: pending
files_changed:
  - code/src/components/ProjectCard.tsx
  - code/src/components/ProjectRow.tsx
