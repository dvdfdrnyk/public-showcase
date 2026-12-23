---
title: DB-backed view mode preference
captured: 2026-03-16
---

Store the user's project view mode (grid/table/list) in their Account document in MongoDB so it persists across devices without a flash on first load.

Approach:
- Add `view_mode` field to Account model (default: 'grid')
- PATCH /api/accounts/:id when user changes view (alongside cookie write)
- SSR page reads cookie first (fast path), falls back to DB fetch if no cookie, sets cookie for next time
- This replaces the current cookie-only approach

This is a follow-up to the cookie-only fix implemented in the projects page view mode preference.
