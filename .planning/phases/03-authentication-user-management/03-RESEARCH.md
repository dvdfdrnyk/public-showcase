# Phase 3: Authentication & User Management - Research

**Researched:** 2026-04-01
**Domain:** AWS Cognito authentication, NestJS JWT guards, Prisma user models, Redis session blocklist
**Confidence:** HIGH

## Summary

Phase 3 builds the identity layer for Project 23-street: Amazon Cognito for credential management, NestJS Passport-JWT for backend token verification, Prisma for user profile persistence, and Redis for access token blocklisting on logout. The client-side (React) authenticates directly with Cognito via AWS Amplify v6 SDK, receiving JWTs that the NestJS backend verifies against Cognito's JWKS endpoint. This is a well-established SPA authentication pattern with mature library support.

The critical implementation detail is the two-layer session invalidation: Cognito's `RevokeToken` API invalidates the refresh token family, but access tokens remain valid until their 15-minute TTL expires. A Redis sorted set keyed by `jti` (JWT ID claim) closes this window. Cognito access tokens include `jti` and `origin_jti` claims when token revocation is enabled on the User Pool Client -- this must be explicitly enabled in the CDK construct via `enableTokenRevocation: true`.

The CDK infrastructure adds a Cognito User Pool and App Client to the existing Phase 2 `infra/` CDK app. The Prisma schema adds a `User` model with `cognitoSub` as the canonical link to Cognito. A seed script creates 4 demo accounts matching Phase 7's demo account specifications.

**Primary recommendation:** Use `@nestjs/passport` + `passport-jwt` + `jwks-rsa` for JWT verification (the standard NestJS pattern), NOT the `@nestjs-cognito/auth` wrapper -- the standard approach gives full control over the guard pipeline needed for the Redis blocklist check.

<user_constraints>

## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Client-side SDK (Amplify) for auth. NestJS receives JWT as Bearer token, verifies via JWKS. NestJS never handles passwords.
- **D-02:** NestJS AuthModule with JWT guard using Cognito JWKS. Passport.js + passport-jwt recommended.
- **D-03:** Cognito User Pool provisioned via CDK. Email/password auth only. No social providers.
- **D-04:** 6-state OnboardingStatus enum: REGISTERED, EMAIL_VERIFIED, PROFILE_COMPLETE, PLAID_LINKED, IBKR_CREATED, ACTIVE.
- **D-05:** Phase 3 owns transitions through PROFILE_COMPLETE. One-way only.
- **D-06:** Demo accounts seeded as ACTIVE (skip funnel).
- **D-07:** AccountType enum: DEMO | REAL. Organic signups default to REAL.
- **D-08:** Seed script creates 4 demo accounts. Passwords in AWS Secrets Manager.
- **D-09:** 4 demo accounts: lowrisk@demo.com, mediumrisk@demo.com, highrisk@demo.com, criticalrisk@demo.com. All DEMO + ACTIVE.
- **D-10:** Two-layer logout: Cognito RevokeToken + Redis JTI blocklist.
- **D-11:** JWT guard checks Redis blocklist on every request. Key pattern: `auth:blocklist:{jti}`.
- **D-12:** Access token TTL: 15 min. Refresh token TTL: 30 days. Redis entries auto-expire.
- **D-13:** Prisma User model: id (UUID), cognitoSub (unique), email (unique), name (nullable), onboardingStatus (enum), accountType (enum), createdAt, updatedAt.
- **D-14:** User record created on first successful login (if cognitoSub not in DB).
- **D-15:** API endpoints: POST /auth/logout, GET /users/me, PATCH /users/me. No signup/login endpoints on NestJS.

### Claude's Discretion

- Exact Passport.js strategy vs. manual JWKS verification
- @UseGuards() decorator placement (module-level vs. controller-level)
- Additional Prisma User model fields (keep minimal)
- Seed script runner (prisma db seed, standalone TS script, or npm script)
- Error response shape for auth failures (follow Phase 2 exception filter pattern)

### Deferred Ideas (OUT OF SCOPE)

- Server-side admin Cognito flow
- Cognito Hosted UI / OAuth2 redirect
- Admin endpoint for account type flipping
- MFA / TOTP
- Progressive profile enrichment (phone, address, income)
- Refresh token rotation

</user_constraints>

<phase_requirements>

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUTH-01 | User can sign up with email and password | Amplify v6 `signUp` API + Cognito User Pool CDK construct with email/password sign-in |
| AUTH-02 | User can log in with email and password and receive a JWT session token | Amplify v6 `signIn` + `fetchAuthSession` returns access/id/refresh tokens |
| AUTH-03 | User session persists across app refreshes via JWT refresh token | Amplify v6 handles token storage in browser (localStorage/cookies) and automatic refresh |
| AUTH-04 | User can log out and have session invalidated | NestJS POST /auth/logout: Cognito RevokeToken API + Redis JTI blocklist |
| AUTH-05 | User has a profile record (name, email, onboarding status, account type) | Prisma User model with onboardingStatus and accountType enums |
| FOUND-04 | Authentication handled via Amazon Cognito with JWT issued to clients | Cognito User Pool (CDK), Amplify client SDK, NestJS passport-jwt guard |

</phase_requirements>

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| @nestjs/passport | 11.0.5 | NestJS Passport integration | Official NestJS auth module; decorator-based guard system |
| passport | 0.7.0 | Authentication middleware | Industry-standard Node.js auth framework |
| passport-jwt | 4.0.1 | JWT strategy for Passport | Extracts and verifies JWTs from Bearer tokens |
| @types/passport-jwt | 4.0.1 | TypeScript types for passport-jwt | Type safety for strategy configuration |
| jwks-rsa | 4.0.1 | JWKS key retrieval and caching | Fetches Cognito's public keys, caches them, rate-limits requests |
| @nestjs/jwt | 11.0.2 | NestJS JWT utilities | Token decoding for extracting claims (jti) during logout |
| ioredis | 5.10.1 | Redis client | Redis blocklist for access token JTI invalidation |
| @aws-sdk/client-cognito-identity-provider | 3.1021.0 | Cognito server-side SDK | RevokeToken API call on logout |
| aws-amplify | 6.16.3 | Client-side Cognito SDK | React SPA sign-up, sign-in, token management |
| @prisma/client | 7.6.0 | Prisma ORM client | User model queries and mutations |
| aws-cdk-lib | 2.246.0 | CDK constructs | Cognito UserPool and UserPoolClient infrastructure |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| tsx | latest | TypeScript execution | Running seed scripts without compilation step |
| class-validator | latest | DTO validation | Validating PATCH /users/me request body |
| class-transformer | latest | DTO transformation | Transforming request/response objects |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| passport-jwt + jwks-rsa | @nestjs-cognito/auth (v2.5.1) | Simpler setup but abstracts away the guard pipeline; harder to inject custom Redis blocklist check. Use standard passport-jwt for full control. |
| passport-jwt + jwks-rsa | aws-jwt-verify (v5.1.1) | AWS's own JWT verifier; simpler API. But does not integrate with NestJS Passport guard pattern. Could be used as a manual alternative if Passport is not desired. |
| ioredis | @nestjs/cache-manager + Redis adapter | Cache-manager adds abstraction overhead; ioredis is more direct for the simple SET/GET/TTL operations needed for the blocklist. |

**Installation (NestJS backend):**
```bash
npm install @nestjs/passport @nestjs/jwt passport passport-jwt jwks-rsa ioredis @aws-sdk/client-cognito-identity-provider
npm install -D @types/passport-jwt
```

**Installation (React client -- Phase 8 wires this, but Amplify config lands in Phase 3 CDK):**
```bash
npm install aws-amplify
```

## Architecture Patterns

### Recommended Project Structure

```
apps/api/src/
  auth/
    auth.module.ts           # AuthModule: imports PassportModule, JwtModule, RedisModule
    auth.controller.ts       # POST /auth/logout
    auth.service.ts          # Token revocation logic (Cognito + Redis)
    strategies/
      jwt.strategy.ts        # PassportStrategy extending passport-jwt with JWKS
    guards/
      jwt-auth.guard.ts      # Custom guard: extends AuthGuard('jwt') + Redis blocklist check
    decorators/
      current-user.decorator.ts  # @CurrentUser() parameter decorator
    dto/
      logout.dto.ts          # Refresh token DTO for logout
  users/
    users.module.ts          # UserModule: imports PrismaModule
    users.controller.ts      # GET /users/me, PATCH /users/me
    users.service.ts         # User CRUD, onboarding state transitions
    dto/
      update-user.dto.ts     # PATCH body validation (name)
  redis/
    redis.module.ts          # Global Redis connection module (ioredis)
    redis.service.ts         # Redis operations wrapper
apps/api/prisma/
  schema.prisma              # User model with enums
  seed.ts                    # Demo account seed script
infra/
  lib/
    auth-stack.ts            # Cognito UserPool + UserPoolClient CDK construct
```

### Pattern 1: JWT Strategy with JWKS

**What:** Passport-JWT strategy that fetches Cognito's signing keys via jwks-rsa with caching.
**When to use:** Every authenticated request passes through this strategy.
**Example:**
```typescript
// Source: NestJS docs + jwks-rsa docs pattern
import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { passportJwtSecret } from 'jwks-rsa';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    const cognitoRegion = configService.get('COGNITO_REGION');
    const cognitoUserPoolId = configService.get('COGNITO_USER_POOL_ID');
    const issuer = `https://cognito-idp.${cognitoRegion}.amazonaws.com/${cognitoUserPoolId}`;

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['RS256'],
      issuer,
      secretOrKeyProvider: passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        jwksUri: `${issuer}/.well-known/jwks.json`,
      }),
    });
  }

  async validate(payload: CognitoAccessTokenPayload) {
    // Return value becomes req.user
    return {
      cognitoSub: payload.sub,
      email: payload.email || payload.username,
      jti: payload.jti,
    };
  }
}
```

### Pattern 2: Custom JWT Guard with Redis Blocklist

**What:** Extends the standard AuthGuard to add a Redis blocklist check after JWT signature verification.
**When to use:** Applied to all protected routes. This is the key differentiator from a vanilla JWT guard.
**Example:**
```typescript
// Source: Custom pattern combining NestJS guard with Redis check
import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly redisService: RedisService) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Step 1: Standard JWT verification (signature, expiry, issuer)
    const isValid = await super.canActivate(context);
    if (!isValid) return false;

    // Step 2: Check Redis blocklist for revoked tokens
    const request = context.switchToHttp().getRequest();
    const jti = request.user?.jti;
    if (jti) {
      const isBlocked = await this.redisService.get(`auth:blocklist:${jti}`);
      if (isBlocked) {
        throw new UnauthorizedException('Token has been revoked');
      }
    }

    return true;
  }
}
```

### Pattern 3: Logout with Two-Layer Invalidation

**What:** Revokes refresh token via Cognito API and blocklists access token JTI in Redis.
**When to use:** POST /auth/logout endpoint.
**Example:**
```typescript
// Source: AWS Cognito RevokeToken docs + Redis TTL pattern
import { CognitoIdentityProviderClient, RevokeTokenCommand } from '@aws-sdk/client-cognito-identity-provider';

async logout(refreshToken: string, accessTokenJti: string, accessTokenExp: number): Promise<void> {
  // Layer 1: Revoke refresh token family in Cognito
  const client = new CognitoIdentityProviderClient({ region: this.region });
  await client.send(new RevokeTokenCommand({
    Token: refreshToken,
    ClientId: this.cognitoClientId,
  }));

  // Layer 2: Blocklist access token JTI in Redis
  const now = Math.floor(Date.now() / 1000);
  const ttl = accessTokenExp - now;
  if (ttl > 0) {
    await this.redis.set(`auth:blocklist:${accessTokenJti}`, '1', 'EX', ttl);
  }
}
```

### Pattern 4: User Record Creation on First Login

**What:** Upsert user record when JWT is valid but no matching `cognitoSub` exists in the database.
**When to use:** After JWT validation, before returning user profile.
**Example:**
```typescript
// Source: D-14 from CONTEXT.md
async findOrCreateUser(cognitoSub: string, email: string): Promise<User> {
  return this.prisma.user.upsert({
    where: { cognitoSub },
    update: { email }, // Email sync from Cognito
    create: {
      cognitoSub,
      email,
      onboardingStatus: 'REGISTERED',
      accountType: 'REAL',
    },
  });
}
```

### Pattern 5: CDK Cognito User Pool

**What:** CDK construct for the Cognito User Pool with email/password auth.
**When to use:** Infrastructure provisioning in `infra/lib/auth-stack.ts`.
**Example:**
```typescript
// Source: AWS CDK Cognito module docs
import * as cognito from 'aws-cdk-lib/aws-cognito';

const userPool = new cognito.UserPool(this, 'TwentyThreeStreetUserPool', {
  userPoolName: `23-street-${env}-user-pool`,
  selfSignUpEnabled: true,
  signInAliases: { email: true },
  autoVerify: { email: true },
  standardAttributes: {
    email: { required: true, mutable: true },
  },
  passwordPolicy: {
    minLength: 8,
    requireLowercase: true,
    requireUppercase: true,
    requireDigits: true,
    requireSymbols: true,
  },
  accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
  removalPolicy: cdk.RemovalPolicy.RETAIN,
});

const userPoolClient = userPool.addClient('TwentyThreeStreetAppClient', {
  authFlows: {
    userPassword: true,    // Allow USER_PASSWORD_AUTH for Amplify
    userSrp: true,         // Allow USER_SRP_AUTH (default Amplify flow)
  },
  enableTokenRevocation: true,  // CRITICAL: enables jti + origin_jti in tokens
  accessTokenValidity: cdk.Duration.minutes(15),
  refreshTokenValidity: cdk.Duration.days(30),
  idTokenValidity: cdk.Duration.minutes(15),
});
```

### Anti-Patterns to Avoid

- **Using email as a join key between Cognito and Prisma:** Email can change. Always use `cognitoSub` (the `sub` claim in the JWT) as the canonical link.
- **Calling Cognito Admin APIs from the client:** Phase 3 uses client-side SDK only. NestJS never handles passwords.
- **Storing JWTs in NestJS sessions:** Tokens live client-side (Amplify manages storage). NestJS is stateless -- it only verifies incoming tokens.
- **Skipping `enableTokenRevocation` on the User Pool Client:** Without this, Cognito tokens will not include `jti`/`origin_jti` claims, breaking the Redis blocklist strategy entirely.
- **Hardcoding demo passwords in source code:** Store in AWS Secrets Manager under `23-street/{env}/demo/password`. The seed script reads from Secrets Manager (or a local env var for development).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JWKS key fetching and caching | Custom HTTP client to download and cache Cognito public keys | `jwks-rsa` library with `passportJwtSecret()` | Handles key rotation, caching, rate limiting. Manual implementations miss edge cases (key rotation during deploy). |
| JWT signature verification | Manual `jsonwebtoken.verify()` with downloaded keys | `passport-jwt` Strategy with `jwks-rsa` provider | Passport integration gives free NestJS guard pattern, request context injection. |
| Token refresh in browser | Custom refresh token interceptor | AWS Amplify `fetchAuthSession()` | Amplify handles token storage, automatic refresh before expiry, retry logic. |
| Cognito User Pool provisioning | CloudFormation YAML or manual console setup | AWS CDK `UserPool` construct | Type-safe, version-controlled, reusable across environments. |
| Password hashing | Any server-side password handling | Cognito handles this entirely | Client sends credentials to Cognito directly. NestJS never sees passwords. |
| Email verification flow | Custom email sending + verification codes | Cognito built-in email verification | Cognito sends verification email, handles code validation, transitions user state. |

**Key insight:** Cognito and Amplify handle the entire credential lifecycle (signup, email verification, password reset, token issuance/refresh). NestJS's only job is to verify incoming tokens and manage the application-level user profile.

## Common Pitfalls

### Pitfall 1: Token Revocation Not Enabled

**What goes wrong:** The Redis blocklist strategy relies on the `jti` claim in access tokens. If `enableTokenRevocation` is not set to `true` on the Cognito User Pool Client, tokens may not include `jti` and `origin_jti` claims.
**Why it happens:** Token revocation is a User Pool Client setting, not a User Pool setting. It is easy to miss in CDK configuration.
**How to avoid:** Explicitly set `enableTokenRevocation: true` on the `addClient()` call. Verify by decoding a test token and confirming `jti` is present.
**Warning signs:** `jti` is `undefined` when parsed from the JWT in the guard.

### Pitfall 2: Cognito Sub vs. Username Confusion

**What goes wrong:** Cognito's `sub` claim is a UUID. The `username` claim may be the email (if email is the sign-in alias) or a generated UUID. Code that uses `username` as the identifier will break in some configurations.
**Why it happens:** Cognito has two identity fields with subtly different semantics depending on configuration.
**How to avoid:** Always use `sub` as the canonical Cognito identifier. Map it to `cognitoSub` in Prisma. Never use `username` or `email` as a join key.
**Warning signs:** User lookups returning null after Cognito config changes.

### Pitfall 3: JWKS Endpoint Throttling

**What goes wrong:** If the JWT guard fetches the JWKS document on every request without caching, Cognito may throttle requests, causing 5xx errors on auth.
**Why it happens:** JWKS endpoint is public but rate-limited. High-traffic apps without caching hit the limit.
**How to avoid:** Configure `jwks-rsa` with `cache: true` and `rateLimit: true`. The library caches keys in memory and only re-fetches on cache miss or key rotation.
**Warning signs:** Intermittent 500 errors on authenticated endpoints; `jwks-rsa` error logs about request failures.

### Pitfall 4: Access Token Still Valid After Logout

**What goes wrong:** User logs out, but can still make API calls with the access token until it expires (up to 15 minutes).
**Why it happens:** Cognito's `RevokeToken` only invalidates the refresh token family. Access tokens are self-contained JWTs -- Cognito cannot retroactively invalidate them.
**How to avoid:** This is exactly why D-10/D-11 specify the Redis blocklist. The guard MUST check Redis on every request. This is not optional -- PCI-DSS 8.2.6 requires immediate session invalidation.
**Warning signs:** Automated tests showing successful API calls after logout.

### Pitfall 5: Amplify v6 Breaking Changes from v5

**What goes wrong:** Code examples using `Auth.signIn()`, `Auth.currentSession()`, or `Auth.signOut()` fail.
**Why it happens:** Amplify v6 restructured all auth APIs. `Auth.signIn()` became `signIn()` from `aws-amplify/auth`. `Auth.currentSession()` became `fetchAuthSession()`. There is no more `CognitoUser` return type.
**How to avoid:** Use only Amplify v6 import paths: `import { signUp, signIn, signOut, fetchAuthSession } from 'aws-amplify/auth'`. Do not reference v5 patterns.
**Warning signs:** Import errors, undefined `Auth` object, TypeScript type mismatches.

### Pitfall 6: Prisma Enum Migration Ordering

**What goes wrong:** Adding new enum values to `OnboardingStatus` in a later phase causes a migration error if the migration tries to alter the enum type while rows with the old values exist.
**Why it happens:** PostgreSQL enum types are immutable -- you can add values but not remove them. Prisma migrations handle this, but ordering matters.
**How to avoid:** Define all 6 enum values in Phase 3's initial migration, even though only REGISTERED/EMAIL_VERIFIED/PROFILE_COMPLETE are used in this phase. This prevents ALTER TYPE issues in Phase 4-6.
**Warning signs:** Migration failures in staging when Phase 4+ adds new onboarding states.

### Pitfall 7: Demo Account Seed Script and Cognito Sync

**What goes wrong:** Seed script creates Prisma User records but not corresponding Cognito users. Or creates Cognito users but doesn't capture the `sub` to link to Prisma.
**Why it happens:** Demo accounts must exist in BOTH Cognito (for login) and Prisma (for profile). The seed script must create the Cognito user first (via Admin API), capture the `sub`, then create the Prisma record.
**How to avoid:** Seed script uses `AdminCreateUser` + `AdminSetUserPassword` Cognito APIs, then reads back the user's `sub` to insert into Prisma. Sequence: Cognito first, Prisma second.
**Warning signs:** Demo accounts can log in (Cognito works) but GET /users/me returns 404 (no Prisma record), or vice versa.

## Code Examples

### Prisma Schema: User Model

```prisma
// Source: D-13 from CONTEXT.md
enum OnboardingStatus {
  REGISTERED
  EMAIL_VERIFIED
  PROFILE_COMPLETE
  PLAID_LINKED
  IBKR_CREATED
  ACTIVE
}

enum AccountType {
  DEMO
  REAL
}

model User {
  id               String            @id @default(uuid())
  cognitoSub       String            @unique @map("cognito_sub")
  email            String            @unique
  name             String?
  onboardingStatus OnboardingStatus  @default(REGISTERED) @map("onboarding_status")
  accountType      AccountType       @default(REAL) @map("account_type")
  createdAt        DateTime          @default(now()) @map("created_at")
  updatedAt        DateTime          @updatedAt @map("updated_at")

  @@map("users")
}
```

### Amplify v6 Client-Side Configuration

```typescript
// Source: AWS Amplify v6 docs
import { Amplify } from 'aws-amplify';

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID!,
      userPoolClientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID!,
    },
  },
});
```

### Amplify v6 Sign-Up / Sign-In

```typescript
// Source: AWS Amplify v6 auth API
import { signUp, signIn, signOut, fetchAuthSession } from 'aws-amplify/auth';

// Sign up
await signUp({
  username: email,
  password,
  options: { userAttributes: { email } },
});

// Sign in
const { nextStep } = await signIn({ username: email, password });

// Get tokens (for API calls)
const session = await fetchAuthSession();
const accessToken = session.tokens?.accessToken?.toString();
// Send as: Authorization: Bearer {accessToken}
```

### Demo Account Seed Script Pattern

```typescript
// Source: Pattern combining Cognito Admin API + Prisma
import { CognitoIdentityProviderClient, AdminCreateUserCommand, AdminSetUserPasswordCommand, AdminGetUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { PrismaClient } from '@prisma/client';

const DEMO_ACCOUNTS = [
  { email: 'lowrisk@demo.com', name: 'Low Risk Demo' },
  { email: 'mediumrisk@demo.com', name: 'Medium Risk Demo' },
  { email: 'highrisk@demo.com', name: 'High Risk Demo' },
  { email: 'criticalrisk@demo.com', name: 'Critical Risk Demo' },
];

async function seed() {
  const cognito = new CognitoIdentityProviderClient({ region });
  const prisma = new PrismaClient();
  const password = await getSecretValue('23-street/{env}/demo/password');

  for (const account of DEMO_ACCOUNTS) {
    // 1. Create Cognito user
    await cognito.send(new AdminCreateUserCommand({
      UserPoolId: userPoolId,
      Username: account.email,
      UserAttributes: [
        { Name: 'email', Value: account.email },
        { Name: 'email_verified', Value: 'true' },
      ],
      MessageAction: 'SUPPRESS', // Don't send welcome email
    }));

    // 2. Set permanent password
    await cognito.send(new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: account.email,
      Password: password,
      Permanent: true,
    }));

    // 3. Get cognitoSub
    const user = await cognito.send(new AdminGetUserCommand({
      UserPoolId: userPoolId,
      Username: account.email,
    }));
    const sub = user.UserAttributes?.find(a => a.Name === 'sub')?.Value!;

    // 4. Create Prisma record
    await prisma.user.upsert({
      where: { cognitoSub: sub },
      update: {},
      create: {
        cognitoSub: sub,
        email: account.email,
        name: account.name,
        onboardingStatus: 'ACTIVE',
        accountType: 'DEMO',
      },
    });
  }
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Amplify v5 `Auth.signIn()` | Amplify v6 `signIn()` from `aws-amplify/auth` | 2023 (Amplify v6 GA) | All auth APIs restructured; v5 patterns will not compile |
| `advancedSecurityMode` on UserPool | `standardThreatProtectionMode` / `customThreatProtectionMode` | CDK v2.190+ (2025) | Old enum deprecated; new threat protection API. Not needed for Phase 3 but avoid using deprecated property. |
| `prisma db seed` in package.json | `prisma.config.ts` seed command | Prisma v7 (2025) | Seed config moved from package.json to prisma.config.ts |
| CognitoUser return from signIn | `nextStep` pattern | Amplify v6 | No CognitoUser object; auth state managed internally |

**Deprecated/outdated:**
- `@aws-cdk/aws-cognito` (v1 CDK module): Replaced by `aws-cdk-lib/aws-cognito`
- Amplify v5 import patterns (`import { Auth } from 'aws-amplify'`): Replaced by modular v6 imports
- `advancedSecurityMode` CDK property: Deprecated in favor of threat protection mode properties

## Open Questions

1. **Cognito email sender configuration**
   - What we know: Cognito sends verification emails by default using its built-in sender (from `no-reply@verificationemail.com`)
   - What's unclear: Whether Phase 3 should configure a custom SES sender for branded emails, or defer to post-raise
   - Recommendation: Use Cognito's default email sender for Phase 3. Custom SES sender is a polish item, not a blocker. Note as TODO.

2. **Access token `jti` claim presence guarantee**
   - What we know: AWS docs state `jti` and `origin_jti` are added "when token revocation is enabled." The sample payloads always show them.
   - What's unclear: Whether `enableTokenRevocation: true` is sufficient or if there are edge cases where `jti` is absent
   - Recommendation: Enable token revocation in CDK, then verify `jti` presence in a deployed test token. Add a runtime guard that logs a warning if `jti` is missing.

3. **Prisma seed script execution environment**
   - What we know: Prisma v7 uses `prisma.config.ts` for seed configuration. The seed script needs both Cognito Admin API access and Prisma DB access.
   - What's unclear: Whether `prisma db seed` is the right runner, or a standalone `tsx` script is cleaner given the Cognito dependency
   - Recommendation: Use a standalone `tsx prisma/seed.ts` invoked via `npm run seed:demo`. Register it in `prisma.config.ts` as well for `prisma migrate reset` integration.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Jest (NestJS default) |
| Config file | None -- Wave 0 must create `apps/api/jest.config.ts` |
| Quick run command | `npx jest --testPathPattern=auth --no-coverage` |
| Full suite command | `npx jest --coverage` |

### Phase Requirements to Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUTH-01 | Sign up creates Cognito user | integration (mocked Cognito) | `npx jest auth.service.spec.ts -t "signup"` | No -- Wave 0 |
| AUTH-02 | Login returns JWT, guard validates it | unit + integration | `npx jest jwt.strategy.spec.ts` | No -- Wave 0 |
| AUTH-03 | Session persists via refresh token | manual (client-side Amplify) | Manual -- verify in browser | N/A |
| AUTH-04 | Logout revokes token + blocklists JTI | unit | `npx jest auth.service.spec.ts -t "logout"` | No -- Wave 0 |
| AUTH-05 | User profile CRUD with correct fields | unit | `npx jest users.service.spec.ts` | No -- Wave 0 |
| FOUND-04 | JWT guard rejects invalid/expired/revoked tokens | unit | `npx jest jwt-auth.guard.spec.ts` | No -- Wave 0 |

### Sampling Rate

- **Per task commit:** `npx jest --testPathPattern=auth --no-coverage`
- **Per wave merge:** `npx jest --coverage`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `apps/api/jest.config.ts` -- Jest configuration for NestJS
- [ ] `apps/api/src/auth/__tests__/jwt.strategy.spec.ts` -- JWT strategy unit tests with mocked JWKS
- [ ] `apps/api/src/auth/__tests__/jwt-auth.guard.spec.ts` -- Guard unit tests with mocked Redis
- [ ] `apps/api/src/auth/__tests__/auth.service.spec.ts` -- Logout service tests (Cognito mock + Redis mock)
- [ ] `apps/api/src/users/__tests__/users.service.spec.ts` -- User CRUD + onboarding state transition tests
- [ ] `apps/api/src/users/__tests__/users.controller.spec.ts` -- Controller endpoint tests
- [ ] `apps/api/test/jest-e2e.config.ts` -- E2E test configuration
- [ ] Framework install: `npm install -D jest @types/jest ts-jest @nestjs/testing`

## Sources

### Primary (HIGH confidence)
- [AWS Cognito access token docs](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-access-token.html) - Token structure, jti claim, revocation behavior
- [AWS Cognito RevokeToken API](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_RevokeToken.html) - Revocation endpoint specification
- [AWS CDK Cognito UserPool construct](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_cognito.UserPool.html) - CDK construct API, enableTokenRevocation
- [NestJS Authentication docs](https://docs.nestjs.com/security/authentication) - Passport integration, guard pattern
- [Prisma Seeding docs](https://www.prisma.io/docs/orm/prisma-migrate/workflows/seeding) - prisma.config.ts seed command (Prisma v7)
- [AWS Amplify v6 migration guide](https://docs.amplify.aws/gen1/react/build-a-backend/auth/auth-migration-guide/) - v5 to v6 API changes
- npm registry - All package versions verified via `npm view` on 2026-04-01

### Secondary (MEDIUM confidence)
- [NestJS Cognito Passport tutorial (DEV Community)](https://dev.to/fstbraz/authentication-with-aws-cognito-passport-and-nestjs-part-iii-2da5) - Implementation patterns verified against official docs
- [Bright Inventions: Using Cognito with NestJS](https://brightinventions.pl/blog/using-cognito-with-nest-js/) - Guard implementation pattern

### Tertiary (LOW confidence)
- `@nestjs-cognito/auth` npm package (v2.5.1) - Listed as alternative; not deeply evaluated for edge cases

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - All libraries verified via npm registry; patterns confirmed against official NestJS and AWS docs
- Architecture: HIGH - Patterns derived from locked CONTEXT.md decisions and verified against NestJS/AWS documentation
- Pitfalls: HIGH - Token revocation behavior, JWKS caching, and Amplify v6 breaking changes all confirmed against AWS official docs
- CDK construct: MEDIUM - `enableTokenRevocation` confirmed in CDK docs; `jti` presence guarantee has minor uncertainty (see Open Questions)

**Research date:** 2026-04-01
**Valid until:** 2026-05-01 (stable domain -- Cognito and NestJS auth patterns move slowly)
