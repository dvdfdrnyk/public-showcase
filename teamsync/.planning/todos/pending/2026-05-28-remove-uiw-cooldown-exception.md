---
created: 2026-05-27
target_milestone: v2.1
trigger_date: 2026-05-28
type: security-hygiene
status: pending
---

# Remove the time-boxed @uiw cooldown exception

## Why

During the pnpm + 7-day release-age cooldown migration (branch `chore/supply-chain-hardening`,
2026-05-27), `@uiw/react-codemirror@4.25.10` and `@uiw/codemirror-extensions-basic-setup@4.25.10`
were published 2026-05-21 (only ~6 days old) and pinned `^4.25.10`, so there was **no in-range
version old enough** to satisfy the strict cooldown. With operator approval (David), they were added
as a **time-boxed exception** in `code/pnpm-workspace.yaml`:

```yaml
minimumReleaseAgeExclude:
  - '@uiw/codemirror-extensions-basic-setup@4.25.10'
  - '@uiw/react-codemirror@4.25.10'
```

## Trigger

These versions cross the 7-day line on **2026-05-28 ~16:02 EDT**. After that the exception is no
longer needed — the packages pass the cooldown on their own.

## Action (on/after 2026-05-28)

1. Delete the two `minimumReleaseAgeExclude` entries (and the explanatory comment block) from
   `code/pnpm-workspace.yaml`. **Note:** this file is protected by a supply-chain guard hook —
   a human must make this edit (it's the sanctioned, reviewed change per SUPPLY-CHAIN-HARDENING.md §9).
2. `cd code && corepack pnpm install --frozen-lockfile` → confirm it still passes the policy with the
   exception removed (the versions are now ≥7d old).
3. Commit. No version change expected.

If `minimumReleaseAgeExclude` becomes empty, the key can be removed entirely.
