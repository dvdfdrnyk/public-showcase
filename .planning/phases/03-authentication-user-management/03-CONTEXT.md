# Phase 3: Authentication & User Management — Context

**Gathered:** 2026-04-01
**Status:** Ready for planning

<domain>
## Phase Boundary

Build the identity layer that every subsequent backend phase depends on. This phase delivers:
- Amazon Cognito-backed email/password auth with JWT sessions
- User profile records in Prisma/Aurora (name, email, onboardingStatus, accountType)
- Session invalidation on logout (Cognito revocation + Redis blocklist)
- A seed script that creates 4 demo accounts for investor demos

**This phase is auth only.** No Plaid, no IBKR, no risk engine. The NestJS AuthModule and UserModule land here; domain modules from Phase 4+ build on top of the user identity this phase establishes.

**Three future consumers of what this phase builds:**
1. **All subsequent backend phases (4–8)** — Every protected endpoint uses the JWT guard from this module
2. **Phase 7 (Demo Experience)** — Demo accounts seeded here are the ones the mobile app logs into
3. **Phase 8 (Mobile Live Integration)** — APP-06 wires the real Cognito auth path established here

</domain>

<decisions>
## Implementation Decisions

### Cognito Integration Pattern

- **D-01:** **Client-side SDK for Phase 3 (MVP).** The React app authenticates directly with Cognito using AWS Amplify / Cognito SDK. NestJS receives the JWT as a Bearer token and verifies it against Cognito's JWKS endpoint. NestJS never handles passwords.
- **D-01-Rationale:** Standard SPA pattern — minimal NestJS auth code, Cognito handles credential lifecycle, easiest to implement correctly.
- **D-01-Upgrade-path:** As a deliberate future upgrade (not in this phase):
  - **Server-side admin flow** (Option 2): NestJS calls Cognito Admin API on behalf of the client. Adds control for compliance use cases, rate limiting, custom pre-auth logic.
  - **Cognito Hosted UI** (Option 3): OAuth2 redirect flow for SSO, social login, or stricter auth policy enforcement.
  - Do NOT implement these in Phase 3. Note upgrade path in code comments only.
- **D-02:** NestJS `AuthModule` implements a JWT guard using Cognito's JWKS endpoint (`cognito-identity-provider.{region}.amazonaws.com/{userPoolId}/.well-known/jwks.json`). The guard verifies signature, expiry, and `iss`/`aud` claims. Passport.js + `passport-jwt` strategy is the recommended implementation approach (Claude's discretion on exact library).
- **D-03:** Cognito User Pool is provisioned via CDK (in the Phase 2 `infra/` CDK app or a new `AuthStack`). Email/password auth only. No social providers in Phase 3.

### Onboarding Status States

- **D-04:** Full funnel — 6-state `OnboardingStatus` enum:

  | State | Set by | Trigger |
  |-------|--------|---------|
  | `REGISTERED` | Phase 3 | User completes Cognito signup |
  | `EMAIL_VERIFIED` | Phase 3 | Cognito confirms email address |
  | `PROFILE_COMPLETE` | Phase 3 | User submits profile (name, etc.) |
  | `PLAID_LINKED` | Phase 4 | First brokerage account successfully linked |
  | `IBKR_CREATED` | Phase 5 | IBKR custodial sub-account created |
  | `ACTIVE` | Phase 6 | Risk profile calculated, credit limit available |

- **D-04-Rationale:** Each state maps to a distinct phase. Fine granularity lets Phase 4+ know exactly where a user stalled. A user stuck at `PLAID_LINKED` vs `IBKR_CREATED` requires different recovery paths.
- **D-05:** Phase 3 owns transitions through `PROFILE_COMPLETE`. Phases 4–6 each own their own transition. State transitions are one-way (no rollback logic in Phase 3).
- **D-06:** Demo accounts seeded by the Phase 3 seed script are set to `ACTIVE` at creation — they skip the funnel entirely.

### Account Type

- **D-07:** `AccountType` enum: `DEMO | REAL`. All organic signups default to `REAL`. Demo accounts are `DEMO`.
- **D-08:** **Seed script** (`npm run seed:demo` or equivalent) creates the 4 demo accounts. No special signup code. No admin endpoint for type flipping in Phase 3. Passwords stored in AWS Secrets Manager.
- **D-09:** The 4 demo accounts mirror Phase 7's demo account table exactly (email, risk tier, portfolio):

  | Account | Email | accountType | onboardingStatus |
  |---------|-------|-------------|------------------|
  | Low Risk | lowrisk@demo.com | DEMO | ACTIVE |
  | Medium Risk | mediumrisk@demo.com | DEMO | ACTIVE |
  | High Risk | highrisk@demo.com | DEMO | ACTIVE |
  | Critical | criticalrisk@demo.com | DEMO | ACTIVE |

  Read Phase 7 CONTEXT.md and 07-01-PLAN.md for the full account specs (portfolio values, debt ratios, shared password policy). The seed script must produce accounts consistent with those specs.

### Session Invalidation

- **D-10:** **Two-layer invalidation on logout:**
  1. Call Cognito's `RevokeToken` API (invalidates the refresh token family)
  2. Add the access token's `jti` claim to a Redis sorted set with TTL matching the access token's `exp` minus `now`
- **D-11:** The NestJS JWT guard checks the Redis blocklist on every authenticated request. If the `jti` is present in Redis → reject with 401. Redis key pattern: `auth:blocklist:{jti}`.
- **D-11-Rationale:** Cognito's `RevokeToken` invalidates refresh tokens but access tokens remain valid until expiry. The Redis blocklist closes this window. Redis is already provisioned in Phase 2 (ElastiCache). PCI-DSS Requirement 8.2.6 mandates session invalidation on logout.
- **D-12:** Access token TTL: 15 minutes. Refresh token TTL: 30 days (Cognito default). Redis blocklist entries auto-expire at access token TTL — no manual cleanup needed.

### User Profile

- **D-13:** Prisma `User` model (additive migration on top of Phase 2's base schema):
  - `id` (UUID, PK)
  - `cognitoSub` (string, unique) — Cognito's subject identifier, the link between Cognito and the DB
  - `email` (string, unique)
  - `name` (string, nullable — set at PROFILE_COMPLETE)
  - `onboardingStatus` (enum, default `REGISTERED`)
  - `accountType` (enum, default `REAL`)
  - `createdAt`, `updatedAt`
- **D-14:** User record is created on first successful login (if `cognitoSub` not yet in DB). Cognito is the source of truth for credentials; Prisma is the source of truth for profile and application state.

### API Surface (Phase 3 scope)

- **D-15:** NestJS endpoints delivered in this phase:

  | Method | Path | Description |
  |--------|------|-------------|
  | POST | `/auth/logout` | Revoke token + add JTI to Redis blocklist |
  | GET | `/users/me` | Return authenticated user's profile |
  | PATCH | `/users/me` | Update name; advances to PROFILE_COMPLETE |

  Signup and login are handled client-side via Cognito SDK — NestJS does not expose `/auth/signup` or `/auth/login` endpoints in Phase 3.

### Claude's Discretion

- Exact Passport.js strategy vs. manual JWKS verification — either is acceptable
- NestJS `@UseGuards()` decorator placement pattern (module-level vs. controller-level)
- Prisma User model additional fields (phone, avatar URL, etc.) — keep minimal for Phase 3
- Seed script runner tool (`prisma db seed`, standalone TS script, or npm script)
- Error response shape for auth failures (401, 403) — follow existing NestJS exception filter pattern from Phase 2

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Architecture & Stack
- `1. Claude Context/1. Full Project Scope/aws_hosting_architecture.md` — VPC, EKS, ElastiCache, Secrets Manager layout Phase 3 deploys into
- `1. Claude Context/1. Full Project Scope/full_tech_stack.md` — Full service list; Cognito is the auth layer
- `.planning/phases/02-monorepo-infrastructure/02-CONTEXT.md` — Monorepo structure, CDK pattern, Redis/Aurora provisioning decisions this phase builds on

### Requirements
- `.planning/REQUIREMENTS.md` — AUTH-01 through AUTH-05, FOUND-04 are the acceptance criteria
- `.planning/ROADMAP.md` §Phase 3 — Goal, success criteria, dependencies

### Demo Accounts
- `.planning/phases/07-mobile-app-demo-experience/07-CONTEXT.md` — Demo account table (emails, risk tiers, portfolio values, shared password policy)
- `.planning/phases/07-mobile-app-demo-experience/07-01-PLAN.md` — Full demo account specs the seed script must match

</canonical_refs>

<code_context>
## Codebase Insights

- Backend is **greenfield** — Phase 2 has not been executed yet. No existing auth code. `AuthModule` and `UserModule` are new modules.
- Monorepo structure from Phase 2 CONTEXT: `apps/api/src/` will have one module per domain. Auth lands in `apps/api/src/auth/` and `apps/api/src/users/`.
- Prisma schema lives at `apps/api/prisma/schema.prisma`. Phase 3 adds the `User` model as an additive migration.
- Redis is available at the ElastiCache endpoint provisioned in Phase 2 — use `ioredis` or `@nestjs/cache-manager` with Redis adapter.
- Secret naming convention (from Phase 2 D-15): `23-street/{env}/{service}/{key}` — e.g., `23-street/staging/cognito/user_pool_id`, `23-street/staging/demo/password`.

</code_context>

<specifics>
## Specific Notes

- Demo account emails use `@demo.com` domain (not the company's domain) to clearly distinguish from real users in the DB
- `cognitoSub` is the canonical link between Cognito and Prisma — never use email as a join key (email can change)
- Redis blocklist key `auth:blocklist:{jti}` with TTL = access token remaining lifetime — zero-cost expiry, no cron job
- The Phase 2 CDK app (`infra/`) should include or extend with a Cognito UserPool CDK construct — plan this as part of Phase 3's infra scope
- Cognito JWKS endpoint is public — JWT guard can cache the JWKS in memory with a refresh interval (e.g., 1 hour) to avoid hammering the endpoint

</specifics>

<deferred>
## Deferred Ideas

- **Server-side admin Cognito flow** — Upgrade path noted in D-01. Build when stricter compliance is needed (post-funding). Do not implement in Phase 3.
- **Cognito Hosted UI / OAuth2 redirect** — Second upgrade path. Useful for SSO or social login. Deferred post-raise.
- **Admin endpoint for account type flipping** — `/admin/users/:id/set-demo` was considered but deferred. The seed script is sufficient for v1 demo scenarios.
- **MFA / TOTP** — Not in v1 scope. Cognito supports it natively — can be enabled in the User Pool config post-raise without code changes.
- **Progressive profile enrichment** — Additional profile fields (phone, address, income, broker preference) deferred to KYC phase (v2).
- **Refresh token rotation** — Cognito supports automatic refresh token rotation. Worth enabling post-raise but not a Phase 3 blocker.

</deferred>

---

*Phase: 03-authentication-user-management*
*Context gathered: 2026-04-01*
