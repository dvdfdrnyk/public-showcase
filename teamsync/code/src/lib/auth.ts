import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { jwtVerify } from 'jose';
import { connectDB } from '@/lib/db';
import Account, { AccountDocument } from '@/models/Account';
import RevokedToken from '@/models/RevokedToken';
import RequestLog from '@/models/RequestLog';
import { resolveMachineCaller } from '@/lib/machine-auth';
import { isAllowlisted, isHostAdminRoute, isWriteMethod } from '@/lib/machine-allowlist';
import { overRateLimit, bumpLastUsed } from '@/lib/machine-rate-limit';
import { logMachineCall } from '@/lib/machine-audit';
import { isDemoMode, DEMO_BLOCKED_HEADER, DEMO_CODE_INACTIVE_HEADER, DEMO_SAVED_HEADER } from '@/lib/demo';
import { DemoDatabaseError, copySize, isCodeId } from '@/lib/demo-db';
import { demoCodeState, forgetDemoCodeState, touchDemoCode } from '@/lib/demo-codes';
import { logDemoAction, routePattern } from '@/lib/demo-actions';
import {
  demoBlockedActionFor,
  demoBlockedResponse,
  demoCapReached,
  demoLimitResponse,
  demoReadSentAsWrite,
} from '@/lib/demo-blocked';
import { RETURN_VISIT_MS, shiftCopyForReturnVisit } from '@/lib/demo-dates';
import DemoCode from '@/models/DemoCode';
import { getRequestContext } from '@/lib/request-context';
import { sessionTokenWithinCap } from '@/lib/session-token';
import { TEXT, parseWholeNumber } from '@/lib/limits';

// Next.js 15: params is a Promise
export type AuthedHandler = (
  req: NextRequest,
  context: { params: Promise<Record<string, string>> },
  user: AccountDocument,
) => Promise<NextResponse>;

type RouteHandler = (
  req: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<NextResponse>;

/**
 * Core auth resolution: verify a JWT and load the live, non-revoked, active
 * Account it points at. Returns null on ANY failure — missing/invalid/expired
 * token, revoked jti (denylist), or account missing/non-active. Callers map null
 * to a 401 (route handlers) or a /login redirect (Server Components).
 *
 * Single source of truth shared by `withAuth` (per-request — token from
 * req.cookies) and `getAuthedUser` (per-render — token from next/headers
 * cookies()), so both paths apply the identical denylist + status checks and can
 * never drift apart.
 */
export async function resolveUserFromToken(
  token: string | undefined,
): Promise<AccountDocument | null> {
  return (await resolveSession(token)).user;
}

interface ResolvedSession {
  user: AccountDocument | null;
  /** Demo copy: the session's access code was suspended or swapped since sign-in. */
  codeInactive?: boolean;
}

async function resolveSession(rawToken: string | undefined): Promise<ResolvedSession> {
  // A token over the size cap is no session: it is never verified (lib/session-token.ts).
  const token = sessionTokenWithinCap(rawToken);
  if (!token) return { user: null };

  let payload: { sub: string; jti: string; exp: number; code?: unknown; sc?: unknown };
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    // SR-13: pin the accepted algorithm set so a token forged/re-signed with an
    // unexpected algorithm (e.g. `none`, or an asymmetric alg the app never
    // issues) can never verify here, even if `jose`'s default acceptance ever
    // widens. This is the human cookie path's ONE hardening change in Phase 21
    // — behavior for a legitimately-issued HS256 token is unchanged.
    const { payload: p } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    payload = p as typeof payload;
  } catch {
    return { user: null };
  }

  await connectDB();

  // Demo copy: a session names its access code by internal id. It must be the
  // code the front door read from this same cookie (lib/demo-front-door.ts),
  // still active, and not swapped or suspended since (same session counter).
  // With no request context at all (a page prerendered at build time, a
  // timer) nothing is answered: that is a bug, not a visitor.
  let demoCodeId: string | null = null;
  if (isDemoMode()) {
    const context = getRequestContext();
    if (!context) throw new DemoDatabaseError('demo: a session was checked outside a request');
    if (!isCodeId(payload.code) || payload.code !== context.demoCodeId) return { user: null };
    const state = await demoCodeState(payload.code);
    if (!state || state.status !== 'active' || state.counter !== payload.sc) return { user: null, codeInactive: true };
    demoCodeId = payload.code;
    // R2-2 on any request, not only at sign-in: a copy last used 12+ hours ago
    // moves its dates forward before this request reads it.
    if (state.lastUsedAt !== null && Date.now() - state.lastUsedAt >= RETURN_VISIT_MS) {
      await shiftCopyForReturnVisit(demoCodeId);
      forgetDemoCodeState(demoCodeId);
    }
  }

  // denylist check + live DB status check. These two reads are independent, so
  // run them concurrently rather than serially — this is on the critical path of
  // every authenticated request/render, so it halves the DB wait.
  const [revoked, user] = await Promise.all([
    RevokedToken.findOne({ jti: payload.jti }).lean(),
    Account.findById(payload.sub).lean<AccountDocument>(),
  ]);
  if (revoked) return { user: null };
  if (!user || user.status !== 'active') return { user: null };
  if (demoCodeId) touchDemoCode(demoCodeId);
  return { user };
}

export function withAuth(handler: AuthedHandler): RouteHandler {
  return async (req, context): Promise<NextResponse> => {
    const start = Date.now();

    // ── Machine (Bearer) branch — SR-02/SR-05/SR-12/SR-13/GATE-4 ──
    // This is the ONE sanctioned call site for `resolveMachineCaller`
    // (lib/machine-auth.ts, plan 21-01) in this file; `resolveUserFromToken`
    // below is completely untouched by this branch and never sees a machine
    // credential. A Bearer header routes here; anything else (no header, or a
    // non-`Bearer` scheme) falls through to the unchanged human cookie path.
    const authHeader = req.headers.get('authorization');
    const bearer = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length)
      : undefined;

    if (bearer !== undefined) {
      // The demo copy has no machine API: a Bearer gets the same 404 the proxy
      // gives its routes (defence in depth behind lib/demo.ts isDemoBlockedPath).
      if (isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const resolved = await resolveMachineCaller(bearer);
      if (!resolved) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      const { credential, caller } = resolved;
      const credentialId = String(credential._id);

      // (1) Write-denial (GATE-4) — v1 grants zero write capability to any
      // machine credential, of any kind.
      if (isWriteMethod(req.method)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const path = new URL(req.url).pathname;

      // (2) Deny-by-default (SR-05) — must be an explicitly checked-in v1
      // machine route.
      if (!isAllowlisted(req.method, path)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      // (3) Unconditional host-admin exclusion (G-07) — applied as an
      // INDEPENDENT second guard even though `isAllowlisted` already excludes
      // `HOST_ADMIN_ROUTES` internally, so the exclusion holds even if
      // `isAllowlisted`'s internals ever change. Never gated on `caller.role`
      // — excluded even for a host's own credential (spec D-8).
      if (isHostAdminRoute(path)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      // (4) Rate limit (SR-13). Keyed by the OWNER, not the credential: access
      // credentials are re-minted on every token exchange (hourly at least), so
      // a per-credential window could be reset at will. Passes the live owner
      // Account id so a volume-anomaly AuditLog row (plan 21-09) attributes to
      // the named human, not the system sentinel.
      if (await overRateLimit(`owner:${String(caller._id)}`, caller._id)) {
        return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 });
      }

      // (5) Run the handler with the LIVE owner as caller. `resolveMachineCaller`
      // already re-read `caller` from the DB this request and rejected any
      // non-'active' status (SR-04) — `caller` here is never derived from the
      // credential itself.
      await bumpLastUsed(credentialId);
      const machineResponse = await handler(req, context, caller);

      // (6) Machine-call audit log — AWAITED, never fire-and-forget, never
      // swallowed (SR-12). This is the only human-independent oversight
      // control for a non-human identity; contrast with the human path's
      // deliberate fire-and-forget below, which is NOT applicable here.
      await logMachineCall({
        req,
        // `credential._id` is typed optional on `MachineCredentialDocument`
        // (schema-level, pre-insert shape) even though a `.lean()` read of an
        // existing row — as `resolveMachineCaller` always returns — is
        // guaranteed to carry one; pass the already-computed string id
        // directly rather than widening `LogMachineCallCredential._id`.
        credential: { _id: credentialId },
        caller,
        response: machineResponse,
        startedAt: start,
      });

      return machineResponse;
    }

    // ── Human cookie path ──
    const { user, codeInactive } = await resolveSession(req.cookies.get('token')?.value);
    if (!user) {
      // Demo copy: a suspended or swapped code says so (the client shows
      // "This access code is no longer active.").
      if (codeInactive) {
        return NextResponse.json(
          { error: 'code_inactive' },
          { status: 401, headers: { [DEMO_CODE_INACTIVE_HEADER]: '1' } },
        );
      }
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Demo copy: writes save into the code's own copy, except the blocked
    // list and past the per-code caps. No request log (the demo keeps the
    // action log instead).
    if (isDemoMode()) return runDemoRequest(handler, req, context, user);

    const response = await handler(req, context, user);

    // Fire-and-forget request logging — genuinely detached. We run a persistent
    // Node server (App Runner, not a per-request Lambda), so the floating promise
    // completes on the event loop; a logging failure must never block or surface
    // to the caller.
    try {
      const route = await loggedRoute(req, context);
      void RequestLog.create({
        account_id: user._id,
        route,
        method: req.method,
        timestamp: new Date(),
        duration_ms: Date.now() - start,
      }).catch(() => {
        // silently discard — logging failure must never block the request
      });
    } catch {
      // URL parse failure — also non-fatal for logging
    }

    return response;
  };
}

/**
 * The route a request log row keeps: the route pattern (`/api/projects/:id`,
 * as the demo action log keeps it, lib/demo-actions.ts), never the raw path a
 * caller chose, and never longer than TEXT.logRoute. A dynamic segment can
 * carry up to Node's 16 KB header limit, and the row is kept 90 days.
 */
async function loggedRoute(
  req: NextRequest,
  context: { params: Promise<Record<string, string>> } | undefined,
): Promise<string> {
  const pathname = new URL(req.url).pathname;
  // Next.js passes no params at all to a route without dynamic segments.
  const params = (await Promise.resolve(context?.params).catch(() => undefined)) ?? {};
  return routePattern(pathname, params).slice(0, TEXT.logRoute);
}

/** The declared body size of a request in bytes, or 0 when it declares none. */
function declaredBodyBytes(req: NextRequest): number {
  return parseWholeNumber(req.headers.get('content-length') ?? undefined, { min: 0, max: Number.MAX_SAFE_INTEGER }) ?? 0;
}

/**
 * A request in the demo copy, after its session checked out. Reads run as
 * they are. A write is refused when it is on the blocked list
 * (lib/demo-blocked.ts) or over a per-code cap; otherwise it runs, and is
 * logged as saved (counting toward the code's save count, and marked for the
 * client's save toast) or as an error. A handler's own blocked-action refusal
 * (a sample project's delete) is logged as blocked.
 */
async function runDemoRequest(
  handler: AuthedHandler,
  req: NextRequest,
  context: { params: Promise<Record<string, string>> },
  user: AccountDocument,
): Promise<NextResponse> {
  if (!isWriteMethod(req.method)) return handler(req, context, user);
  const codeId = getRequestContext()?.demoCodeId;
  if (!codeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const pathname = new URL(req.url).pathname;
  // Next.js passes no params at all to a route without dynamic segments.
  const params = (await Promise.resolve(context?.params).catch(() => undefined)) ?? {};
  const log = (outcome: 'saved' | 'blocked' | 'error') =>
    void logDemoAction({ codeId, method: req.method, pattern: routePattern(pathname, params), outcome });

  const blocked = demoBlockedActionFor(req.method, pathname);
  if (blocked) {
    log('blocked');
    return demoBlockedResponse(blocked);
  }
  // A POST that only reads here (the repo tab's refresh, say) is not a save.
  if (demoReadSentAsWrite(req.method, pathname)) return handler(req, context, user);
  const state = await demoCodeState(codeId);
  // The copy's size is measured after each save, so the request's own declared
  // size counts too: one large save can't carry the copy past its cap (C15).
  const limit = await demoCapReached(codeId, req.method, state?.copyBytes ?? 0, new Date(), declaredBodyBytes(req));
  if (limit) {
    log('blocked');
    return demoLimitResponse(limit);
  }

  const response = await handler(req, context, user);
  if (response.headers.get(DEMO_BLOCKED_HEADER)) {
    log('blocked');
  } else if (response.ok) {
    log('saved');
    response.headers.set(DEMO_SAVED_HEADER, '1');
    // The copy's size, for the size cap: measured after each save, off the request.
    void copySize(codeId)
      .then((bytes) => DemoCode.updateOne({ code_id: codeId }, { $set: { copy_bytes: bytes } }))
      .then(() => forgetDemoCodeState(codeId))
      .catch(() => undefined);
  } else {
    log('error');
  }
  return response;
}

/**
 * Server-Component auth resolution. Reads the token cookie via next/headers and
 * resolves the live Account ONCE per render. Returns null when unauthenticated
 * (callers redirect to /login).
 *
 * This replaces the prior pattern where Server Components fetched their own
 * /api/* routes over loopback HTTP partly just to authenticate — each such fetch
 * re-ran `withAuth` (JWT verify + 2 Atlas reads), so a page making 4–8 fetches
 * re-resolved the same account 4–8×. Pages now resolve auth once here and call
 * the data libs directly.
 */
export async function getAuthedUser(): Promise<AccountDocument | null> {
  const cookieStore = await cookies();
  return resolveUserFromToken(cookieStore.get('token')?.value);
}

/**
 * getAuthedUser for pages. In the demo copy, a session whose access code was
 * suspended or swapped goes to /login with the "no longer active" message.
 * Pages only: in a server action this redirect would make Next.js render the
 * target through a second, internal request.
 */
export async function getPageUser(): Promise<AccountDocument | null> {
  const cookieStore = await cookies();
  const { user, codeInactive } = await resolveSession(cookieStore.get('token')?.value);
  if (codeInactive) redirect('/login?error=code_inactive');
  return user;
}
