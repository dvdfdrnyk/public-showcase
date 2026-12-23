# Phase 6: Auth Overhaul — Research

**Researched:** 2026-03-18
**Domain:** JWT authentication, Next.js 16 middleware, bcrypt password hashing, MongoDB TTL indexes, httpOnly cookies
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**A. Auth Flow & Routes**
- `/login` — email + password form (standalone page, no nav)
- `/register` — name + email + password form (standalone page, no nav)
- `/pending` — read-only holding page, no nav; copy: "Your account is awaiting approval."
- Denied accounts: redirected to `/login?error=denied`
- Suspended accounts: redirected to `/login?error=suspended`
- After successful login: redirect to `/projects`
- After successful registration: redirect to `/pending`
- A denied user cannot re-register with the same email — uniqueness constraint rejects it

**B. Host Admin Panel & Role**
- Team Management is a host-only section added to the existing `/settings` page
- Tabs: Pending | Active | Suspended (counts shown on Pending tab)
- Actions: Approve, Deny (pending) — Suspend (active) — Reactivate (suspended)
- `role: 'host' | 'member'` on Account document (default: `'member'`)
- Set to `'host'` during migration script for account matching `HOST_EMAIL` env var
- JWT payload includes `role`; host-only API routes check `req.user.role === 'host'`
- Team Management section hidden entirely for non-host accounts (UI and API-enforced)
- Only one account may hold `role: 'host'`; host cannot change their own role

**C. Account Migration**
- Migration script: `npm run migrate:auth`
- Steps:
  1. Find account matching `HOST_EMAIL` → set `status: 'active'`, `role: 'host'`, `password_hash: bcrypt(SEED_PASSWORD)`
  2. All other accounts → `status: 'pending'`, `role: 'member'`, `password_hash: null`
  3. Remove `token` field from all Account documents
  4. Create `revoked_tokens` collection with TTL index on `expires_at`
- New env vars: `HOST_EMAIL`, `SEED_PASSWORD`, `JWT_SECRET`, `JWT_EXPIRY` (e.g. `'24h'`)
- Drop `{ token: 1 }` index; retain `{ email: 1 }` unique index

**D. Client-Side Auth Guard**
- `middleware.ts` at project root (i.e. `code/middleware.ts`) intercepts all routes except public ones
- Public routes: `/login`, `/register`, `/pending`, `/_next/`, `/favicon.ico`
- Redirect logic based on JWT payload status (no DB hit in middleware)
- `withAuth` performs full three-step check on every API route

**withAuth Check Order (locked)**
1. Verify JWT signature against `JWT_SECRET`
2. Check `revoked_tokens` collection for `jti`
3. Fetch account from DB, verify `status === 'active'`

**Account Schema Changes**
- Add: `status: 'pending' | 'active' | 'suspended' | 'denied'` (required)
- Add: `role: 'host' | 'member'` (default: `'member'`)
- Add: `password_hash: string | null`
- Remove: `token` field

**JWT Payload Shape**
```ts
{
  sub: string;          // account._id as string
  email: string;
  name: string;
  role: 'host' | 'member';
  status: 'active';
  jti: string;          // UUID v4
  iat: number;
  exp: number;
}
```

**New API Routes**
| Method | Route | Purpose | Guard |
|--------|-------|---------|-------|
| POST | `/api/auth/register` | Create account with `status:'pending'` | Public |
| POST | `/api/auth/login` | Verify credentials, set JWT cookie | Public |
| POST | `/api/auth/logout` | Add `jti` to denylist, clear cookie | `withAuth` |
| GET | `/api/auth/me` | Return current user from JWT | `withAuth` |
| PATCH | `/api/auth/accounts/:id/status` | Approve / deny / suspend / reactivate | `withAuth` + host-only |

**New Mongoose Model: RevokedToken**
```ts
{ jti: string; expires_at: Date; }
```
TTL index on `expires_at`.

**E. Usage Analytics — Request Logging**
- Every authenticated request logs to `request_logs` collection inside `withAuth`
- Document: `{ account_id, route, method, timestamp, duration_ms }`
- TTL index on `timestamp` = 90 days
- New Mongoose model: `RequestLog`
- Fire-and-forget — logging failure never blocks request; wrap in `try/catch`

**Identity Resolution Migration**
- All `currentUserId` references from `process.env` must be updated to read from `user` object injected by `withAuth`
- Audit: `/api/health/route.ts` (currently reads `AUTH_TOKEN` from env — entire route to be replaced by `/api/auth/me`)

### Claude's Discretion
- `/pending` page content: show host's email from a public `/api/auth/host-info` route or server-side env read
- Login error messages for `?error=denied` and `?error=suspended` should be distinct
- Team Management section uses tabbed counts badge
- Re-registration after denial: register form shows "An account with this email already exists" (same for both active and denied — do not reveal status)
- `SEED_PASSWORD` one-time bootstrap + banner reminder in settings

### Deferred Ideas (OUT OF SCOPE)
- Refresh tokens + sessions collection
- Usage analytics dashboard UI
- Re-registration after denial reset by host
- Rate limiting on `/register` and `/login`
- Password reset flow
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| AUTH-01 | Self-registration with host-approval gating (`status: 'pending'`) | bcrypt password hashing, POST `/api/auth/register`, holding page |
| AUTH-02 | Host sees pending users list; can approve/deny/suspend; status changes take effect immediately | PATCH `/api/auth/accounts/:id/status`, host-only guard, DB live status check in withAuth step 3 |
| AUTH-03 | Approved users log in, receive JWT in httpOnly cookie; all API routes validate JWT and `status === 'active'` | jose JWT sign/verify, `cookies().set()` in Next.js route handlers, withAuth three-step check |
| AUTH-04 | Logout adds `jti` to `revoked_tokens` (TTL-indexed); cookie cleared; token immediately invalid | RevokedToken model, MongoDB TTL index, `cookies().delete()` |
| AUTH-05 | All `author_id` / `currentUserId` references resolve from JWT, not env vars | Audit of all `withAuth` route handlers, `/api/health` route replacement |
| AUTH-06 | Suspended/denied account blocked immediately — existing JWT rejected at step 3 of withAuth | Live DB status check in withAuth; middleware redirect logic |
</phase_requirements>

---

## Summary

This phase replaces the existing shared-token auth (`Authorization: Bearer <env-token>`) with a full per-user identity system: email/password registration, host-approval gating, JWT sessions in httpOnly cookies, and immediate token revocation via a denylist collection.

The project runs Next.js 16.1.6. The `jose` library is required for JWT operations in Next.js middleware (Edge Runtime does not support Node.js crypto modules used by `jsonwebtoken`). `bcryptjs` is the standard choice for password hashing in this environment — the native `bcrypt` package requires native bindings that can fail in serverless/edge contexts. `uuid` provides cryptographically random `jti` generation.

The existing codebase is well-structured for this migration. All API routes already use the `withAuth` HOF and receive a `user: AccountDocument` — the injection point is already there. The only identity resolution requiring migration is `/api/health/route.ts` (reads `AUTH_TOKEN` from `process.env`); all other routes already resolve identity from the injected `user` object. The `AppShell` layout needs to suppress nav on the three standalone auth pages.

**Primary recommendation:** Use `jose` for all JWT operations (sign + verify), `bcryptjs` for password hashing, and Next.js `cookies()` API for httpOnly cookie management. The middleware.ts placement is `code/middleware.ts` (project root of the Next.js app, not the monorepo root).

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `jose` | ^5.x | JWT sign, verify, decode in both Node.js and Edge Runtime | Only JWT library that works in Next.js middleware Edge Runtime; officially recommended by Next.js docs |
| `bcryptjs` | ^2.4.3 | Password hashing + comparison | Pure JS bcrypt — no native bindings, works in all Next.js deployment contexts; identical API to native bcrypt |
| `uuid` | ^9.x or ^10.x | Generate `jti` claim (UUID v4) | Crypto-random UUIDs; stable API; alternative is `crypto.randomUUID()` built into Node.js 14.17+ |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@types/bcryptjs` | latest | TypeScript types for bcryptjs | Required with TypeScript |
| `tsx` | (already installed) | Run migration script | Already in devDependencies |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `jose` | `jsonwebtoken` | jsonwebtoken uses Node.js crypto — breaks in Edge Runtime used by Next.js middleware; not viable |
| `bcryptjs` | `bcrypt` (native) | native bcrypt needs node-pre-gyp, fails in some environments; bcryptjs is drop-in replacement |
| `uuid` | `crypto.randomUUID()` | crypto.randomUUID() is built-in (Node 14.17+) and avoids a dependency; either works in this stack |

**Installation:**
```bash
npm install jose bcryptjs uuid
npm install --save-dev @types/bcryptjs
```
Run from `code/` directory.

---

## Architecture Patterns

### Recommended Project Structure
```
code/
├── middleware.ts                    # Next.js middleware — auth guard for all routes
├── src/
│   ├── lib/
│   │   ├── auth.ts                  # withAuth HOF (replace existing) + JWT utilities
│   │   └── jwt.ts                   # (optional) signToken, verifyToken helpers
│   ├── models/
│   │   ├── Account.ts               # Add status/role/password_hash; remove token
│   │   ├── RevokedToken.ts          # New — jti + expires_at with TTL index
│   │   └── RequestLog.ts            # New — usage analytics
│   ├── app/
│   │   ├── login/
│   │   │   └── page.tsx             # Standalone page — no AppShell nav
│   │   ├── register/
│   │   │   └── page.tsx             # Standalone page — no AppShell nav
│   │   ├── pending/
│   │   │   └── page.tsx             # Standalone page — no AppShell nav
│   │   ├── api/
│   │   │   └── auth/
│   │   │       ├── register/route.ts
│   │   │       ├── login/route.ts
│   │   │       ├── logout/route.ts
│   │   │       ├── me/route.ts
│   │   │       ├── host-info/route.ts  # Public — returns host email for pending page
│   │   │       └── accounts/[id]/status/route.ts
│   │   └── layout.tsx               # Must NOT wrap login/register/pending in AppShell
│   └── scripts/
│       └── migrate-auth.ts          # npm run migrate:auth
```

### Pattern 1: withAuth HOF Replacement

**What:** Replace Bearer token lookup with three-step JWT + denylist + live DB status check. Inject `user` exactly as before so all downstream handlers are unchanged.

**When to use:** Wraps every authenticated API route handler.

```typescript
// code/src/lib/auth.ts (replacement)
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { connectDB } from '@/lib/db';
import Account, { AccountDocument } from '@/models/Account';
import RevokedToken from '@/models/RevokedToken';

export type AuthedHandler = (
  req: NextRequest,
  context: { params: Promise<Record<string, string>> },
  user: AccountDocument,
) => Promise<NextResponse>;

type RouteHandler = (
  req: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<NextResponse>;

export function withAuth(handler: AuthedHandler): RouteHandler {
  return async (req, context) => {
    const start = Date.now();

    // Step 1: Verify JWT signature
    const token = req.cookies.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    let payload: { sub: string; jti: string; exp: number };
    try {
      const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
      const { payload: p } = await jwtVerify(token, secret);
      payload = p as typeof payload;
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();

    // Step 2: Check denylist
    const revoked = await RevokedToken.findOne({ jti: payload.jti }).lean();
    if (revoked) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Step 3: Live DB status check
    const user = await Account.findById(payload.sub).lean<AccountDocument>();
    if (!user || user.status !== 'active') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const response = await handler(req, context, user);

    // Fire-and-forget request logging
    try {
      const url = new URL(req.url);
      await RequestLog.create({
        account_id: user._id,
        route: url.pathname,
        method: req.method,
        timestamp: new Date(),
        duration_ms: Date.now() - start,
      });
    } catch { /* silently discard */ }

    return response;
  };
}
```

### Pattern 2: Next.js Middleware (middleware.ts)

**What:** Edge-compatible middleware that reads JWT from cookie, decodes payload (no DB), and redirects based on `status` in the payload. Fast — no DB round-trip.

**When to use:** `code/middleware.ts` — intercepts all page navigations.

```typescript
// code/middleware.ts
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

const PUBLIC_PATHS = ['/login', '/register', '/pending', '/favicon.ico'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Allow public paths and Next.js internals
  if (PUBLIC_PATHS.includes(pathname) || pathname.startsWith('/_next/')) {
    return NextResponse.next();
  }

  const token = req.cookies.get('token')?.value;
  if (!token) return NextResponse.redirect(new URL('/login', req.url));

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret);
    const status = payload.status as string;

    if (status === 'pending') return NextResponse.redirect(new URL('/pending', req.url));
    if (status === 'denied') return NextResponse.redirect(new URL('/login?error=denied', req.url));
    if (status === 'suspended') return NextResponse.redirect(new URL('/login?error=suspended', req.url));

    return NextResponse.next();
  } catch {
    return NextResponse.redirect(new URL('/login', req.url));
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

**CRITICAL:** `jose`'s `jwtVerify` works in Edge Runtime. `jsonwebtoken` does NOT.

### Pattern 3: Login Route — Set httpOnly Cookie

**What:** Verify credentials, sign JWT, set httpOnly cookie in response.

```typescript
// code/src/app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';

export async function POST(req: NextRequest) {
  const { email, password } = await req.json();
  await connectDB();

  const account = await Account.findOne({ email }).lean();
  if (!account || !account.password_hash) {
    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  }

  const valid = await bcrypt.compare(password, account.password_hash);
  if (!valid) return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });

  // Status gating
  if (account.status === 'pending') return NextResponse.json({ redirect: '/pending' }, { status: 200 });
  if (account.status === 'denied') return NextResponse.json({ redirect: '/login?error=denied' }, { status: 200 });
  if (account.status === 'suspended') return NextResponse.json({ redirect: '/login?error=suspended' }, { status: 200 });

  // Sign JWT
  const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
  const expiry = process.env.JWT_EXPIRY ?? '24h';
  const token = await new SignJWT({
    sub: String(account._id),
    email: account.email,
    name: account.name,
    role: account.role,
    status: account.status,
    jti: uuidv4(),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(secret);

  const response = NextResponse.json({ ok: true });
  response.cookies.set('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24, // 24h in seconds — match JWT_EXPIRY
    path: '/',
  });
  return response;
}
```

### Pattern 4: Logout Route — Add to Denylist, Clear Cookie

```typescript
// code/src/app/api/auth/logout/route.ts
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { jwtVerify } from 'jose';
import RevokedToken from '@/models/RevokedToken';

export const POST = withAuth(async (req, _context, _user) => {
  const token = req.cookies.get('token')?.value!;
  const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
  const { payload } = await jwtVerify(token, secret);

  await RevokedToken.create({
    jti: payload.jti,
    expires_at: new Date((payload.exp as number) * 1000),
  });

  const response = NextResponse.json({ ok: true });
  response.cookies.set('token', '', { maxAge: 0, path: '/' });
  return response;
});
```

### Pattern 5: RevokedToken Model with TTL Index

```typescript
// code/src/models/RevokedToken.ts
import mongoose, { Schema } from 'mongoose';

const RevokedTokenSchema = new Schema({
  jti: { type: String, required: true, unique: true },
  expires_at: { type: Date, required: true },
});

RevokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

const RevokedToken =
  mongoose.models.RevokedToken ?? mongoose.model('RevokedToken', RevokedTokenSchema);

export default RevokedToken;
```

**Note:** `expireAfterSeconds: 0` means MongoDB deletes documents when `expires_at` is reached — the document itself carries the absolute expiry time. This is the correct pattern when token expiry is variable.

### Pattern 6: Standalone Page Layout (No AppShell)

**What:** `/login`, `/register`, `/pending` must not render the AppShell nav. The current `layout.tsx` wraps everything in `<AppShell>`.

**Solution:** Create a route group layout that overrides the root layout for auth pages.

```
code/src/app/
├── (auth)/                    # Route group — no nav layout
│   ├── layout.tsx             # Renders children without AppShell
│   ├── login/page.tsx
│   ├── register/page.tsx
│   └── pending/page.tsx
└── layout.tsx                 # Root layout with AppShell (unchanged)
```

```typescript
// code/src/app/(auth)/layout.tsx
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen" style={{ backgroundColor: '#121212' }}>
      {children}
    </div>
  );
}
```

Route groups (`(auth)`) do not affect the URL — `/login` stays `/login`.

### Pattern 7: Migration Script

```typescript
// code/src/scripts/migrate-auth.ts
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';

// Must be run with: npx tsx src/scripts/migrate-auth.ts (from code/)
// or via npm run migrate:auth

async function migrate() {
  await connectDB();

  const hostEmail = process.env.HOST_EMAIL!;
  const seedPassword = process.env.SEED_PASSWORD!;
  const passwordHash = await bcrypt.hash(seedPassword, 12);

  // 1. Set host account
  await mongoose.connection.collection('accounts').updateOne(
    { email: hostEmail },
    { $set: { status: 'active', role: 'host', password_hash: passwordHash }, $unset: { token: '' } },
  );

  // 2. Set all other accounts to pending
  await mongoose.connection.collection('accounts').updateMany(
    { email: { $ne: hostEmail } },
    { $set: { status: 'pending', role: 'member', password_hash: null }, $unset: { token: '' } },
  );

  // 3. Drop token index
  try {
    await mongoose.connection.collection('accounts').dropIndex('token_1');
  } catch { /* ignore if not exists */ }

  // 4. Create revoked_tokens collection with TTL index
  const db = mongoose.connection.db!;
  const colls = await db.listCollections({ name: 'revoked_tokens' }).toArray();
  if (colls.length === 0) await db.createCollection('revoked_tokens');
  await db.collection('revoked_tokens').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });

  console.log('Migration complete');
  process.exit(0);
}

migrate().catch(console.error);
```

Add to `package.json` scripts: `"migrate:auth": "tsx src/scripts/migrate-auth.ts"`

### Anti-Patterns to Avoid

- **Do not use `jsonwebtoken` in middleware.ts** — it relies on Node.js `crypto`, which is not available in Edge Runtime. Use `jose` exclusively.
- **Do not read status from JWT in withAuth** — always fetch live from DB (step 3). The JWT status is stale the moment a suspension happens. Middleware reads JWT status for speed; withAuth reads DB for correctness.
- **Do not use `cookies()` from `next/headers` in middleware.ts** — middleware receives `req.cookies` from NextRequest directly.
- **Do not call `cookies()` from `next/headers` in Route Handlers with await issues** — in Next.js 15+, `cookies()` is async in Server Components but synchronous in Route Handlers when accessed via `req.cookies` (use `req.cookies.get('token')`).
- **Do not forget `path: '/'` on cookie deletion** — `response.cookies.set('token', '', { maxAge: 0 })` without `path: '/'` may not clear the cookie if it was set with a path.
- **Do not omit `expireAfterSeconds: 0` from TTL index** — without it the index won't auto-delete. The `0` value means "delete at the time stored in the field."

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JWT sign/verify | Custom HMAC + base64 | `jose` (SignJWT, jwtVerify) | Timing attacks, algorithm confusion attacks, malformed token edge cases |
| Password hashing | Custom SHA + salt | `bcryptjs` | bcrypt's work factor makes brute-force exponentially expensive; custom solutions miss this |
| UUID generation | `Math.random()` or timestamp | `uuid` v4 or `crypto.randomUUID()` | UUID v4 is cryptographically random; predictable jti defeats the denylist |
| TTL expiry of revoked tokens | Cron job that deletes old documents | MongoDB TTL index (`expireAfterSeconds`) | Zero application code; MongoDB handles cleanup automatically |
| Cookie security flags | Manual `Set-Cookie` header | `NextResponse.cookies.set()` with httpOnly/secure/sameSite | `next/server` API handles header formatting correctly; manual is error-prone |

**Key insight:** JWT forgery is a well-understood attack surface. `jose` is maintained specifically for this and handles algorithm pinning, clock skew, and malformed payload cases that naive implementations miss.

---

## Common Pitfalls

### Pitfall 1: middleware.ts Placement
**What goes wrong:** `middleware.ts` placed at the project monorepo root (`team-sync/middleware.ts`) instead of the Next.js app root (`team-sync/code/middleware.ts`). Middleware is never invoked.
**Why it happens:** The project uses an unusual `code/` subdirectory for the Next.js app.
**How to avoid:** Place `middleware.ts` in `code/middleware.ts` — same level as `code/next.config.ts` and `code/package.json`.
**Warning signs:** All unauthenticated requests pass through without redirect.

### Pitfall 2: Cookie Not Sent to API Routes
**What goes wrong:** httpOnly cookie is set correctly on login, but API routes don't receive it because `fetch()` calls from client components omit `credentials: 'include'`.
**Why it happens:** `fetch()` defaults to `credentials: 'omit'` for same-origin in some contexts.
**How to avoid:** All `fetch()` calls to API routes from client components should use `credentials: 'include'` OR rely on the browser's automatic same-origin cookie behavior (which works by default for same-origin requests). In Next.js, same-origin `fetch()` from a client component typically sends cookies automatically. Verify in the AppShell's `fetch('/api/health')` replacement.
**Warning signs:** API routes return 401 even when user is logged in.

### Pitfall 3: Stale JWT Status in Middleware Blocking Active Users
**What goes wrong:** User is approved (status changed to `active` in DB), but their JWT still carries `status: 'pending'` from when they registered. Middleware redirects them to `/pending` indefinitely.
**Why it happens:** Middleware reads `status` from the JWT payload, which was signed at registration time.
**How to avoid:** On approval, the `PATCH /api/auth/accounts/:id/status` handler must NOT issue a new JWT — the user needs to log in again to get a fresh token with `status: 'active'`. The `/pending` page should tell them to log in once approved.
**Warning signs:** Approved users are stuck on `/pending` despite DB showing `active`.

### Pitfall 4: `jose` ExpirationTime String Format
**What goes wrong:** `setExpirationTime('24h')` is passed but the library expects a string in a specific format or a number of seconds.
**Why it happens:** `jose` v5's `setExpirationTime` accepts relative strings like `'24h'`, `'1d'`, `'15m'` — these are parsed by `jose` itself, not by `Date`.
**How to avoid:** Use `jose` format strings directly. `JWT_EXPIRY='24h'` works. Do not pass a Date object.
**Warning signs:** Tokens never expire or `jose` throws a TypeError on sign.

### Pitfall 5: maxAge Cookie vs JWT Expiry Mismatch
**What goes wrong:** Cookie has `maxAge: 86400` (24h) but JWT_EXPIRY is `'1h'`. Cookie persists but JWT is rejected as expired.
**Why it happens:** The cookie lifetime and JWT lifetime are independently configured.
**How to avoid:** Parse `JWT_EXPIRY` to derive `maxAge` for the cookie. For `'24h'` → 86400 seconds. Use a shared constant or a small utility function.
**Warning signs:** Users get logged out before cookie expires, or vice versa.

### Pitfall 6: AppShell Fetching `/api/health` After Auth Overhaul
**What goes wrong:** `AppShell.tsx` currently fetches `/api/health` to get `user.id`, `user.name`, `user.token`. After Phase 6, `/api/health` is removed (or changed) — AppShell breaks.
**Why it happens:** AppShell bootstraps identity from the health endpoint, which was the only identity source pre-Phase 6.
**How to avoid:** Replace the AppShell `fetch('/api/health')` call with `fetch('/api/auth/me')`. The `/api/auth/me` route returns the current user from JWT. Update `AppShell` to call `/api/auth/me` and remove `authToken` state (no longer needed — cookies are sent automatically).
**Warning signs:** Nav shows `?` initials and no unread count after login.

### Pitfall 7: Settings Page auth Token Usage
**What goes wrong:** `settings/page.tsx` currently stores `authToken` in state and passes it as `Authorization: Bearer <token>` header to all API calls. After Phase 6, this pattern is removed — cookies handle auth.
**Why it happens:** All existing client-side code was written for the Bearer token pattern.
**How to avoid:** Remove all `Authorization` header construction from client components. The browser sends the httpOnly cookie automatically. Update `settings/page.tsx` to call `/api/auth/me` instead of `/api/health` for identity bootstrapping.
**Warning signs:** Settings page API calls return 401.

### Pitfall 8: `Account.find({}, { token: 0 })` Projection
**What goes wrong:** `code/src/app/api/accounts/route.ts` explicitly excludes `token: 0` from the projection. After removing the `token` field from the schema, this projection is harmless but misleading.
**Why it happens:** The projection was added to hide sensitive data.
**How to avoid:** Update the projection to exclude `password_hash: 0` instead (never expose hashed passwords in list responses).
**Warning signs:** API responses include `password_hash` field.

---

## Code Examples

### RevokedToken Model — TTL Pattern
```typescript
// Source: MongoDB TTL index docs + Mongoose Schema pattern
// expireAfterSeconds: 0 means "delete the document at the datetime stored in expires_at"
RevokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
```

### bcryptjs — Hash and Compare
```typescript
import bcrypt from 'bcryptjs';

// Hash (on register/migration)
const SALT_ROUNDS = 12;
const hash = await bcrypt.hash(plainPassword, SALT_ROUNDS);

// Compare (on login)
const isValid = await bcrypt.compare(plainPassword, storedHash);
```

### jose — Sign Token
```typescript
import { SignJWT } from 'jose';
import { v4 as uuidv4 } from 'uuid';

const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
const token = await new SignJWT({ sub: userId, role, status, jti: uuidv4(), email, name })
  .setProtectedHeader({ alg: 'HS256' })
  .setIssuedAt()
  .setExpirationTime(process.env.JWT_EXPIRY ?? '24h')
  .sign(secret);
```

### jose — Verify Token (Node.js and Edge Runtime)
```typescript
import { jwtVerify } from 'jose';

const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
try {
  const { payload } = await jwtVerify(token, secret);
  // payload.sub, payload.jti, payload.status, etc.
} catch {
  // Invalid signature, expired, malformed
}
```

### Next.js Cookie Set/Delete in Route Handler
```typescript
// Set
response.cookies.set('token', jwtString, {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: 86400,  // seconds
  path: '/',
});

// Delete
response.cookies.set('token', '', { maxAge: 0, path: '/' });
```

### Host-Only Guard Pattern
```typescript
export const PATCH = withAuth(async (req, context, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  // ... handler logic
});
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `Authorization: Bearer <env-token>` | JWT in httpOnly cookie | Phase 6 | Enables per-user sessions |
| `Account.findOne({ token })` in withAuth | `jwtVerify` + denylist + `Account.findById` | Phase 6 | Stateless verification with immediate revocation |
| `process.env.AUTH_TOKEN` identity | JWT `sub` claim from cookie | Phase 6 | All users have distinct identity |
| No `middleware.ts` | Edge middleware for route protection | Phase 6 | Auth gate before page render |
| No auth pages | `/login`, `/register`, `/pending` | Phase 6 | Self-service onboarding |

**Deprecated/outdated after Phase 6:**
- `token` field on AccountDocument: removed; `{ token: 1 }` index dropped
- `/api/health` route: replaced by `/api/auth/me` (health endpoint was the only way to get current user identity)
- `Authorization: Bearer` header pattern in all client components

---

## Open Questions

1. **`/api/health` route fate**
   - What we know: it currently provides `user.id`, `user.name`, `user.token` to AppShell and settings page
   - What's unclear: should it be deleted entirely or repurposed as a DB connectivity check?
   - Recommendation: Replace identity-fetching usage with `/api/auth/me`; either repurpose health as a simple `{ status: 'ok' }` ping or delete it

2. **Cookie `maxAge` derivation from `JWT_EXPIRY`**
   - What we know: `JWT_EXPIRY` is a `jose`-format string like `'24h'`; cookie `maxAge` must be numeric seconds
   - What's unclear: should this be a hardcoded constant or parsed from the env var?
   - Recommendation: Hardcode `maxAge: 60 * 60 * 24` (matching `'24h'`) as a constant and document the dependency; over-engineering a parser is not worth it for v1

3. **AppShell logout button**
   - What we know: AppShell has a profile dropdown with Settings, Inbox, Digest items
   - What's unclear: the dropdown does not have a Logout button yet; one needs to be added
   - Recommendation: Add "Log out" button to the profile dropdown in AppShell that calls `POST /api/auth/logout` then redirects to `/login`

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.0 |
| Config file | `code/vitest.config.ts` |
| Quick run command | `npm run test:run -- src/app/api/auth` (from `code/`) |
| Full suite command | `npm run test:run` (from `code/`) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUTH-01 | POST `/api/auth/register` creates account with `status:'pending'` | unit | `npm run test:run -- src/app/api/auth/register/route.test.ts` | ❌ Wave 0 |
| AUTH-01 | Duplicate email rejected with 409 | unit | same file | ❌ Wave 0 |
| AUTH-02 | PATCH `/api/auth/accounts/:id/status` approves/denies/suspends | unit | `npm run test:run -- src/app/api/auth/accounts/[id]/status/route.test.ts` | ❌ Wave 0 |
| AUTH-02 | Non-host returns 403 | unit | same file | ❌ Wave 0 |
| AUTH-03 | POST `/api/auth/login` sets cookie and returns JWT on valid credentials | unit | `npm run test:run -- src/app/api/auth/login/route.test.ts` | ❌ Wave 0 |
| AUTH-03 | `withAuth` rejects missing cookie with 401 | unit | `npm run test:run -- src/lib/auth.test.ts` | ❌ Wave 0 |
| AUTH-03 | `withAuth` rejects expired/invalid JWT with 401 | unit | same file | ❌ Wave 0 |
| AUTH-04 | POST `/api/auth/logout` adds jti to revoked_tokens | unit | `npm run test:run -- src/app/api/auth/logout/route.test.ts` | ❌ Wave 0 |
| AUTH-04 | `withAuth` rejects revoked jti with 401 | unit | `src/lib/auth.test.ts` | ❌ Wave 0 |
| AUTH-05 | All route handlers use `user._id` from injected user, not `process.env` | manual audit | N/A — code review | manual-only |
| AUTH-06 | `withAuth` rejects `status !== 'active'` even with valid unrevoked JWT | unit | `src/lib/auth.test.ts` | ❌ Wave 0 |
| AUTH-06 | Suspended account returns 401 immediately | unit | same file | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `npm run test:run -- src/app/api/auth` (from `code/`)
- **Per wave merge:** `npm run test:run` (full suite, from `code/`)
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/app/api/auth/register/route.test.ts` — covers AUTH-01
- [ ] `src/app/api/auth/login/route.test.ts` — covers AUTH-03 login flow
- [ ] `src/app/api/auth/logout/route.test.ts` — covers AUTH-04
- [ ] `src/app/api/auth/accounts/[id]/status/route.test.ts` — covers AUTH-02
- [ ] `src/lib/auth.test.ts` — covers AUTH-03 withAuth, AUTH-04 denylist, AUTH-06 status check
- [ ] `src/models/RevokedToken.test.ts` — TTL index creation verified

**Note on existing tests:** Existing test files (accounts, projects, updates, notifications) mock `withAuth` — they will need their mocks updated to return `AccountDocument` objects that include `status`, `role`, and omit `token`.

---

## Sources

### Primary (HIGH confidence)
- Direct code inspection: `code/src/lib/auth.ts`, `code/src/models/Account.ts`, `code/src/app/api/health/route.ts`, `code/src/app/layout.tsx`, `code/src/components/AppShell.tsx`, `code/src/app/settings/page.tsx` — full understanding of existing patterns and migration surface
- `code/package.json` — confirmed Next.js 16.1.6, no jose/bcryptjs installed yet, vitest 4.1.0 test framework
- `.planning/phases/06-auth-overhaul/06-CONTEXT.md` — locked decisions

### Secondary (MEDIUM confidence)
- Next.js documentation (middleware.ts placement, route groups, cookies API in Route Handlers)
- `jose` library: JWT operations compatible with Edge Runtime — standard for Next.js middleware JWT verification
- MongoDB TTL index `expireAfterSeconds: 0` pattern for document-level expiry

### Tertiary (LOW confidence)
- Assertion that `jose`'s `setExpirationTime` accepts `'24h'` string format — based on training knowledge; verify against `jose` v5 docs if any issues arise

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — jose + bcryptjs + uuid is the well-established Next.js JWT auth stack; confirmed by direct dependency audit
- Architecture: HIGH — all patterns derived from direct code inspection of existing codebase and locked CONTEXT.md decisions
- Pitfalls: HIGH — most pitfalls identified from direct code reading (AppShell health fetch, settings Bearer token, middleware placement in code/ subdir)
- Test gaps: HIGH — confirmed by directory listing that no `src/app/api/auth/` exists yet

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (Next.js 16 / jose v5 stable; bcryptjs API is stable)
