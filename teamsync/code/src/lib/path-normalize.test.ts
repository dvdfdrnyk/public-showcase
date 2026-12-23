import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { normalizePath, pathForms, anyForm, everyForm } from './path-normalize';
import { isDemoBlockedPath } from './demo';
import { classifyRequest, ipLimitApplies } from './ip-rate-limit';
import { checkWrite } from './write-guard';
import { routesToDemo } from './front-door';
import { proxy } from '@/proxy';

describe('normalizePath', () => {
  it('decodes, folds backslashes, collapses slashes, resolves dot segments, drops the trailing slash', () => {
    const cases: Array<[string, string]> = [
      ['/api/auth/%67ithub/start', '/api/auth/github/start'],
      ['/api/auth/%2567ithub/start', '/api/auth/github/start'],
      ['/api/auth/%252567ithub/start', '/api/auth/github/start'],
      ['/api//machine///token', '/api/machine/token'],
      ['/api\\machine\\token', '/api/machine/token'],
      ['/api/%5Cmachine/token', '/api/machine/token'],
      ['/api/x/../machine/token', '/api/machine/token'],
      ['/api/./machine/./token/', '/api/machine/token'],
      ['/login/..%2Fapi%2Fprojects', '/api/projects'],
      ['/../../etc', '/etc'],
      ['/', '/'],
      ['', '/'],
      ['/projects', '/projects'],
    ];
    for (const [raw, want] of cases) expect(normalizePath(raw), raw).toBe(want);
  });

  it('stops decoding after 4 rounds, and at a malformed escape', () => {
    // Five layers of %25: four rounds leave one layer encoded.
    expect(normalizePath('/a%2525252567')).toBe('/a%67');
    expect(normalizePath('/a/%E0%A4%A/b')).toBe('/a/%E0%A4%A/b');
  });

  it('gives one form when nothing changes, two otherwise, and the two combinators read them in opposite directions', () => {
    expect(pathForms('/api/projects')).toEqual(['/api/projects']);
    expect(pathForms('/api//projects')).toEqual(['/api//projects', '/api/projects']);
    const isProjects = (p: string) => p === '/api/projects';
    expect(anyForm('/api//projects', isProjects)).toBe(true);
    expect(everyForm('/api//projects', isProjects)).toBe(false);
  });
});

// Each of these names a blocked or sensitive route without matching its text.
const MACHINE_AND_GITHUB_VARIANTS = [
  '/api/auth/%67ithub/start',
  '/api/auth/%2567ithub/callback',
  '/api//machine/token',
  '/api/machine%2Ftoken',
  '/api\\machine\\token',
  '/api/x/../machine/token',
  '/api/./auth/github/start',
  '/api/%6Dachine/projects',
];

describe('the demo block reads both forms', () => {
  it('blocks every variant of the GitHub sign-in and machine routes', () => {
    for (const p of MACHINE_AND_GITHUB_VARIANTS) expect(isDemoBlockedPath(p), p).toBe(true);
    expect(isDemoBlockedPath('/api/projects')).toBe(false);
    expect(isDemoBlockedPath('/api/machinery')).toBe(false);
  });

  it('the demo copy’s proxy answers 404 for them', async () => {
    process.env.DEMO_MODE = 'true';
    try {
      for (const p of ['/api/auth/%67ithub/start', '/api//machine/token', '/api/%6Dachine/projects']) {
        const res = await proxy(new NextRequest(`http://localhost${p}`));
        expect(res.status, p).toBe(404);
      }
    } finally {
      delete process.env.DEMO_MODE;
    }
  });
});

describe('a path is public only if both forms are', () => {
  it('an encoded escape from /login is not public: no session goes to /login', async () => {
    process.env.JWT_SECRET = 'path-normalize-test-secret-0123456789';
    try {
      const res = await proxy(new NextRequest('http://localhost/login/..%2Fapi%2Fprojects'));
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
      // The real public path still passes.
      expect((await proxy(new NextRequest('http://localhost/login'))).status).toBe(200);
    } finally {
      delete process.env.JWT_SECRET;
    }
  });
});

describe('the write guard reads both forms', () => {
  const SITE = 'http://localhost';
  const req = (pathname: string, type: string) => ({
    method: 'POST',
    pathname,
    headers: new Headers({ origin: 'https://evil.example', 'content-type': type, 'content-length': '5' }),
    requestOrigin: SITE,
    carriesSessionCookie: true,
    demo: false,
    env: {} as unknown as NodeJS.ProcessEnv,
  });
  it('applies to an encoded API path', () => {
    expect(checkWrite(req('/%61pi/projects', 'application/json'))?.status).toBe(403);
    expect(checkWrite(req('//api//projects', 'application/json'))?.status).toBe(403);
  });
  it('exempts the upload only when both forms are /api/files', () => {
    const sameSite = (pathname: string) => ({ ...req(pathname, 'multipart/form-data; boundary=x'), headers: new Headers({ origin: SITE, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '5' }) });
    expect(checkWrite(sameSite('/api/files'))).toBeNull();
    expect(checkWrite(sameSite('/api/files/%2E%2E/projects'))?.reason).toBe('unsupported_media_type');
    expect(checkWrite(sameSite('/api/files/..%2Fprojects'))?.reason).toBe('unsupported_media_type');
  });
});

describe('the rate-limit class reads both forms', () => {
  it('the stricter class wins, and only a path static in both forms goes uncounted', () => {
    expect(classifyRequest('POST', '/api/auth/%63ode')).toBe('codeSignIn');
    expect(classifyRequest('POST', '/api//auth/code')).toBe('codeSignIn');
    expect(classifyRequest('GET', '/api/auth/github/%73tart')).toBe('signIn');
    expect(classifyRequest('GET', '/_next/static/..%2F..%2Fapi%2Fauth%2Fgithub%2Fstart')).toBe('signIn');
    expect(classifyRequest('GET', '/_next/static/chunks/app.js')).toBeNull();
    expect(ipLimitApplies('signIn', '/api/auth/github/%73tart', false)).toBe(true);
  });
});

describe('the front door reads both forms', () => {
  const DEMO_KEY = 'demo-session-key-0123456789abcdef0123456789';
  const sign = (claims: Record<string, unknown>) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(new TextEncoder().encode(DEMO_KEY));

  it('the code sign-in goes to the demo copy under any spelling', async () => {
    for (const p of ['/api/auth/code', '/api/auth/%63ode', '/api//auth/code', '/api/x/../auth/code']) {
      expect(await routesToDemo(p, undefined, DEMO_KEY), p).toBe(true);
    }
  });

  it('a path stays in the real copy only when both forms say so', async () => {
    const cookie = `token=${await sign({ sub: 'x', code: 'abcd1234', sc: 0 })}`;
    expect(await routesToDemo('/login', cookie, DEMO_KEY)).toBe(false);
    // Spelled to look like /login but naming another page: the demo session decides.
    expect(await routesToDemo('/login/..%2Fprojects', cookie, DEMO_KEY)).toBe(true);
  });
});

describe('defence in depth in the demo copy', () => {
  beforeAll(() => {
    process.env.DEMO_MODE = 'true';
    process.env.JWT_SECRET = 'path-normalize-test-secret-0123456789';
  });
  afterAll(() => {
    delete process.env.DEMO_MODE;
    delete process.env.JWT_SECRET;
  });

  it('the GitHub sign-in routes and the machine token route answer 404 themselves', async () => {
    const start = await import('@/app/api/auth/github/start/route');
    const callback = await import('@/app/api/auth/github/callback/route');
    const token = await import('@/app/api/machine/token/route');
    expect((await start.GET(new NextRequest('http://localhost/api/auth/github/start'))).status).toBe(404);
    expect((await callback.GET(new NextRequest('http://localhost/api/auth/github/callback?code=c&state=s'))).status).toBe(404);
    expect((await token.POST(new NextRequest('http://localhost/api/machine/token', { method: 'POST', headers: { Authorization: 'Bearer x' } }))).status).toBe(404);
  });

  it('withAuth answers 404 to a Bearer', async () => {
    const { withAuth } = await import('./auth');
    let ran = false;
    const handler = withAuth(async () => {
      ran = true;
      return new Response('ok') as never;
    });
    const res = await handler(new NextRequest('http://localhost/api/projects', { headers: { Authorization: 'Bearer abc' } }), { params: Promise.resolve({}) });
    expect(res.status).toBe(404);
    expect(ran).toBe(false);
  });
});
