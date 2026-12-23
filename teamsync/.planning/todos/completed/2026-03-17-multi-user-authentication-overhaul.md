---
created: 2026-03-17T03:18:39.118Z
updated: 2026-03-18
title: Multi-user authentication overhaul
area: auth
priority: high
status: decisions-made — ready to plan as Phase 6
files: []
---

## Problem

The application currently relies entirely on `.env.local` for user identity (credentials stored as environment variables on the host machine). When another user connects via the host's IP address, they inherit the host's `.env.local` identity — there is no per-user session or login flow. All connected clients are effectively the same user.

This makes the application single-user in practice, which defeats its core purpose as a team collaboration tool. Every person accessing the app over the network is indistinguishable from the host.

**This is a blocker for MVP.** Multi-user testing and real team usage cannot begin until this is resolved.

---

## Decisions Made (2026-03-18)

### Registration model
Self-registration is allowed, but access is withheld until the host manually approves the account.

**Account status field:** `status: 'pending' | 'active' | 'suspended' | 'denied'`
- `pending` — registered, awaiting host approval
- `active` — approved, full access granted
- `suspended` — immediately blocked (compromised or suspicious account); takes effect on the next request
- `denied` — registration rejected; user cannot access the app

No open self-service access — host controls who is in.

### Session mechanism
**JWT stored in httpOnly cookie.**
- httpOnly prevents XSS access to the token
- Works identically on local Node.js (MVP) and AWS ECS (production) — no infrastructure dependency
- Replaces the current `Authorization: Bearer <env-token>` pattern

### `withAuth` middleware — check order
Every authenticated request must pass all three:
1. Verify JWT signature against `JWT_SECRET`
2. Check `revoked_tokens` collection for `jti` (denylist check)
3. Fetch account from DB, verify `status === 'active'`

Step 3 ensures suspended/denied accounts are blocked immediately even with a valid unrevoked JWT.

### Logout/invalidation — MVP (Option B: JWT denylist)
- Each JWT carries a unique `jti` claim
- On logout: add `jti` to `revoked_tokens` collection + clear the httpOnly cookie
- `revoked_tokens` collection has a MongoDB TTL index set to the token expiry — auto-deletes expired entries
- Single JWT per session, ~24h expiry

### Logout/invalidation — Future upgrade (Option C + Option D borrow)
- Short-lived **access token** (15min, stateless) + long-lived **refresh token** (7–30 days)
- Refresh tokens stored in a `sessions` collection — one document per active session
- "Sign out all devices": delete all `sessions` for `account_id` + add all active JTIs to denylist
- Access token has a ~15min window after logout where it remains technically valid — acceptable trade-off

### Identity resolution
All `author_id` and `currentUserId` references throughout the app must resolve from the **JWT payload** at request time, not from `process.env`. This is the core breaking change from the current implementation.

---

## Key areas affected

- `src/lib/auth.ts` — replace static env-token check with JWT verification + account status check + denylist check
- New `src/app/api/auth/` routes — register, login, logout, approve/deny/suspend (host-only)
- New `revoked_tokens` Mongoose model with TTL index
- Account model — add `status` field + `password_hash` field
- All API route handlers that read `currentUserId` from env — switch to JWT payload
- Client-side token storage — remove env-based token; cookie is set/cleared by server
- New host admin UI — pending users list with approve/deny; suspend button on active accounts
- Holding page for pending users — "Your account is awaiting approval"
