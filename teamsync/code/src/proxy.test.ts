/**
 * proxy.ts (Next 16 middleware) auth-gate tests.
 *
 * proxy.ts had ZERO coverage before Phase 21's live sweep (2026-07-30), which
 * is why nobody caught that `/api/machine/**` was being 307→/login'd before
 * withAuth's machine branch could run — Next middleware doesn't execute under
 * vitest, so route-handler tests can't see it. These tests exercise proxy()
 * directly and lock in the two properties the fix depends on:
 *   1. /api/machine/** passes THROUGH the proxy (machine auth is enforced later,
 *      inside withAuth's machine branch, keyed on Authorization: Bearer — not the
 *      human `token` JWT cookie this proxy gates on).
 *   2. Everything else still gates on the session cookie — in particular
 *      /api/files/[fileId], the one /api route with no auth of its own, must
 *      stay behind the cookie gate (no unauthenticated file read).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { v4 as uuidv4 } from 'uuid';
import { proxy } from '@/proxy';
import { WRITE_REFUSED_TEXT } from '@/lib/write-guard';
import { MAX_SESSION_TOKEN_CHARS } from '@/lib/session-token';

const SECRET = 'test-secret-proxy';

async function validSessionCookie(status = 'active'): Promise<string> {
  const secret = new TextEncoder().encode(SECRET);
  const token = await new SignJWT({ sub: '000000000000000000000000', jti: uuidv4(), status })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
  return `token=${token}`;
}

function reqFor(path: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost${path}`, { headers });
}

/** proxy() returns NextResponse.next() (status 200) to pass through, or
 * NextResponse.redirect() (3xx + Location) to bounce — those are the only two
 * shapes it produces, so status alone distinguishes them. */
function isPassThrough(res: Response): boolean {
  return res.status === 200;
}
function redirectPathname(res: Response): string | null {
  const loc = res.headers.get('location');
  if (!loc || res.status < 300 || res.status >= 400) return null;
  return new URL(loc, 'http://localhost').pathname;
}

beforeAll(() => {
  process.env.JWT_SECRET = SECRET;
});
afterAll(() => {
  delete process.env.JWT_SECRET;
});

describe('proxy() auth gate', () => {
  it('passes /api/machine/** through WITHOUT a session cookie (Phase 21 fix — auth enforced in withAuth)', async () => {
    const res = await proxy(reqFor('/api/machine/tags'));
    expect(isPassThrough(res)).toBe(true);
  });

  it('passes a deeper /api/machine/** path through as well', async () => {
    const res = await proxy(reqFor('/api/machine/projects/650000000000000000000000/inbox'));
    expect(isPassThrough(res)).toBe(true);
  });

  it('still gates /api/files/[fileId] behind the session cookie (no unauthenticated file read)', async () => {
    const res = await proxy(reqFor('/api/files/650000000000000000000000'));
    expect(redirectPathname(res)).toBe('/login');
  });

  it('does NOT treat a lookalike prefix /api/machinexyz as public', async () => {
    const res = await proxy(reqFor('/api/machinexyz'));
    expect(redirectPathname(res)).toBe('/login');
  });

  it('redirects a protected page to /login without a session cookie', async () => {
    const res = await proxy(reqFor('/projects'));
    expect(redirectPathname(res)).toBe('/login');
  });

  it('redirects an opaque/invalid token cookie to /login (a machine credential cannot be replayed as a session)', async () => {
    const res = await proxy(reqFor('/projects', { Cookie: 'token=mc_deadbeef_notreal' }));
    expect(redirectPathname(res)).toBe('/login');
  });

  it('passes a protected route through with a valid active session cookie', async () => {
    const res = await proxy(reqFor('/projects', { Cookie: await validSessionCookie('active') }));
    expect(isPassThrough(res)).toBe(true);
  });

  it('sends a pending session to /pending and denied or suspended ones to /login (host approval)', async () => {
    const pending = await proxy(reqFor('/projects', { Cookie: await validSessionCookie('pending') }));
    expect(redirectPathname(pending)).toBe('/pending');
    const denied = await proxy(reqFor('/projects', { Cookie: await validSessionCookie('denied') }));
    expect(redirectPathname(denied)).toBe('/login');
    expect(denied.headers.get('location')).toContain('error=access_denied');
    const suspended = await proxy(reqFor('/projects', { Cookie: await validSessionCookie('suspended') }));
    expect(suspended.headers.get('location')).toContain('error=suspended');
    // /pending itself stays reachable without a session.
    expect(isPassThrough(await proxy(reqFor('/pending')))).toBe(true);
  });

  it('keeps existing public paths reachable (/api/health)', async () => {
    const res = await proxy(reqFor('/api/health'));
    expect(isPassThrough(res)).toBe(true);
  });

  it('serves the tab icon without a session, in the team app and the demo copy (v2.0.11)', async () => {
    expect(isPassThrough(await proxy(reqFor('/icon.svg')))).toBe(true);
    expect(isPassThrough(await proxy(reqFor('/icon.svg?7f3a2b1c0d9e8f7a')))).toBe(true);
    process.env.DEMO_MODE = 'true';
    try {
      expect(isPassThrough(await proxy(reqFor('/icon.svg')))).toBe(true);
    } finally {
      delete process.env.DEMO_MODE;
    }
    // A lookalike is not public.
    expect(redirectPathname(await proxy(reqFor('/icon.svgx')))).toBe('/login');
  });
});

describe('proxy() hardening', () => {
  it('no longer serves /api/auth/host-info to anyone without a session (the route is gone)', async () => {
    const res = await proxy(reqFor('/api/auth/host-info'));
    expect(isPassThrough(res)).toBe(false);
    expect(redirectPathname(res)).toBe('/login');
  });

  it('treats a genuine session cookie over 4 KB as no session, and passes one at the cap', async () => {
    const secret = new TextEncoder().encode(SECRET);
    const make = (pad: number) =>
      new SignJWT({ sub: '000000000000000000000000', jti: uuidv4(), status: 'active', pad: 'p'.repeat(pad) })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('1h')
        .sign(secret);
    let pad = 2_800;
    let token = await make(pad);
    while (token.length <= MAX_SESSION_TOKEN_CHARS) token = await make(++pad);
    const over = token;
    while (token.length > MAX_SESSION_TOKEN_CHARS) token = await make(--pad);
    expect(isPassThrough(await proxy(reqFor('/projects', { Cookie: `token=${token}` })))).toBe(true);
    const res = await proxy(reqFor('/projects', { Cookie: `token=${over}` }));
    expect(redirectPathname(res)).toBe('/login');
  });

  it('keeps a return target of up to 2,048 characters, and leaves a longer one out of the login URL', async () => {
    const path = (length: number) => `/projects?q=${'r'.repeat(length - '/projects?q='.length)}`;
    const kept = await proxy(reqFor(path(2_048)));
    expect(new URL(kept.headers.get('location')!).searchParams.get('return_to')).toBe(path(2_048));
    const dropped = await proxy(reqFor(path(2_049)));
    expect(redirectPathname(dropped)).toBe('/login');
    expect(new URL(dropped.headers.get('location')!).searchParams.has('return_to')).toBe(false);
  });

  it('accepts only HS256, the algorithm the app issues, even when signed with the right secret', async () => {
    const secret = new TextEncoder().encode(SECRET);
    for (const alg of ['HS384', 'HS512']) {
      const token = await new SignJWT({ sub: '000000000000000000000000', jti: uuidv4(), status: 'active' })
        .setProtectedHeader({ alg })
        .setExpirationTime('1h')
        .sign(secret);
      const res = await proxy(reqFor('/projects', { Cookie: `token=${token}` }));
      expect(isPassThrough(res), alg).toBe(false);
      expect(redirectPathname(res), alg).toBe('/login');
    }
  });
});

describe('proxy() security headers', () => {
  it('puts a CSP that forbids framing, plugins and foreign scripts on pages, plus the standard headers', async () => {
    for (const res of [
      await proxy(reqFor('/projects', { Cookie: await validSessionCookie('active') })),
      await proxy(reqFor('/login')),
      await proxy(reqFor('/projects')), // a redirect to /login carries them too
    ]) {
      const csp = res.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("base-uri 'self'");
      expect(csp).not.toMatch(/script-src[^;]*https?:/);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('strict-transport-security')).toContain('max-age=');
    }
  });

  it('gives API responses a deny-all CSP, and leaves /api/files/* to its own sandboxed policy', async () => {
    const api = await proxy(reqFor('/api/health'));
    expect(api.headers.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'none'");
    const file = await proxy(reqFor('/api/files/000000000000000000000000', { Cookie: await validSessionCookie('active') }));
    expect(file.headers.get('content-security-policy')).toBeNull();
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
  });

  // Next copies the proxy's headers onto the response before the route runs, and
  // a route's own Cache-Control is then kept only if none is there yet. A proxy
  // default would replace /api/files' `immutable` and the short private caches
  // on projects, accounts and tags, so caching is set by each route, never here.
  it('never sets Cache-Control, on pages or API routes, signed in or not', async () => {
    const cookie = await validSessionCookie('active');
    for (const path of ['/api/files/000000000000000000000000', '/api/projects', '/api/accounts', '/api/tags', '/api/auth/me', '/projects', '/api/health', '/login']) {
      for (const headers of [{ Cookie: cookie }, {}] as Record<string, string>[]) {
        const res = await proxy(reqFor(path, headers));
        expect(res.headers.get('cache-control'), `${path} ${JSON.stringify(Object.keys(headers))}`).toBeNull();
      }
    }
  });
});

describe('proxy() demo banner cookie', () => {
  it('marks every demo-copy response for the banner, prerendered pages included', async () => {
    process.env.DEMO_MODE = 'true';
    try {
      const res = await proxy(new NextRequest('http://localhost/digest'));
      expect(res.cookies.get('teamsync_demo')?.value).toBe('1');
      // Already set: not sent again.
      const again = await proxy(new NextRequest('http://localhost/digest', { headers: { cookie: 'teamsync_demo=1' } }));
      expect(again.cookies.get('teamsync_demo')).toBeUndefined();
    } finally {
      delete process.env.DEMO_MODE;
    }
  });

  it('clears it in the real copy behind the same address, and sets nothing otherwise', async () => {
    const cleared = await proxy(new NextRequest('http://localhost/login', { headers: { cookie: 'teamsync_demo=1' } }));
    expect(cleared.headers.get('set-cookie') ?? '').toMatch(/teamsync_demo=;/);
    const plain = await proxy(new NextRequest('http://localhost/login'));
    expect(plain.headers.get('set-cookie') ?? '').not.toMatch(/teamsync_demo/);
  });
});

// lib/write-guard.ts, wired in first: a cookie-carrying API write must come from
// this site, as JSON (the multipart upload excepted).
describe('proxy() write guard', () => {
  const write = (path: string, headers: Record<string, string>, method = 'POST') =>
    // Content-Length as a browser sends it with a body; the guard reads the headers.
    new NextRequest(`http://localhost${path}`, method === 'DELETE' ? { method, headers } : { method, headers: { 'Content-Length': '2', ...headers }, body: '{}' });

  it('refuses a cross-origin write that carries the session cookie, before the auth gate', async () => {
    const cookie = await validSessionCookie('active');
    const res = await proxy(write('/api/projects', { Cookie: cookie, Origin: 'https://evil.example', 'Content-Type': 'application/json' }));
    expect(res.status).toBe(403);
    // One blanket sentence, no reason and no code (lib/write-guard.ts).
    expect(await res.json()).toEqual({ error: WRITE_REFUSED_TEXT });
    // The security headers still go on.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('counts the demo copy’s cookie as a session cookie too', async () => {
    const res = await proxy(write('/api/auth/code', { Cookie: 'teamsync_demo=1', Origin: 'https://evil.example', 'Content-Type': 'application/json' }));
    expect(res.status).toBe(403);
  });

  it('refuses a same-origin write with a body that is not JSON, but not the multipart upload', async () => {
    const cookie = await validSessionCookie('active');
    const res = await proxy(write('/api/projects', { Cookie: cookie, Origin: 'http://localhost', 'Content-Type': 'text/plain' }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: WRITE_REFUSED_TEXT });
    const upload = await proxy(write('/api/files', { Cookie: cookie, Origin: 'http://localhost', 'Content-Type': 'multipart/form-data; boundary=x' }));
    expect(isPassThrough(upload)).toBe(true);
  });

  it('logs the reason on the server only: the address in the team app, its keyed hash in the demo copy', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const previousKey = process.env.DEMO_CODE_HASH_KEY;
    try {
      const cookie = await validSessionCookie('active');
      await proxy(write('/api/projects', { Cookie: cookie, Origin: 'https://evil.example', 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' }));
      await proxy(write('/api/projects', { Cookie: cookie, Origin: 'http://localhost', 'Content-Type': 'text/plain', 'X-Forwarded-For': '203.0.113.9' }));
      const lines = warn.mock.calls.map((c) => String(c[0]));
      expect(lines[0]).toMatch(/^\[write-guard\] refused POST \/api\/projects: cross_origin_request \(from 203\.0\.113\.9\)$/);
      expect(lines[1]).toMatch(/unsupported_media_type/);

      process.env.DEMO_MODE = 'true';
      process.env.DEMO_CODE_HASH_KEY = 'cd'.repeat(32);
      warn.mockClear();
      await proxy(write('/api/projects', { Cookie: 'teamsync_demo=1', Origin: 'https://evil.example', 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' }));
      const demoLine = String(warn.mock.calls[0]?.[0]);
      const { addressKey } = await import('@/lib/address-key');
      expect(demoLine).toContain(`address ${addressKey('203.0.113.9')}`);
      expect(demoLine).not.toContain('203.0.113.9');
    } finally {
      warn.mockRestore();
      delete process.env.DEMO_MODE;
      if (previousKey === undefined) delete process.env.DEMO_CODE_HASH_KEY;
      else process.env.DEMO_CODE_HASH_KEY = previousKey;
    }
  });

  it('passes a same-origin JSON write, a bodiless one, and a cookieless (machine) one', async () => {
    const cookie = await validSessionCookie('active');
    expect(isPassThrough(await proxy(write('/api/projects', { Cookie: cookie, Origin: 'http://localhost', 'Content-Type': 'application/json' })))).toBe(true);
    expect(isPassThrough(await proxy(write('/api/projects/x', { Cookie: cookie, Origin: 'http://localhost' }, 'DELETE')))).toBe(true);
    const machine = await proxy(write('/api/machine/projects', { Authorization: 'Bearer x', Origin: 'https://evil.example', 'Content-Type': 'text/plain' }));
    expect(machine.status).not.toBe(403);
    expect(machine.status).not.toBe(415);
  });
});
