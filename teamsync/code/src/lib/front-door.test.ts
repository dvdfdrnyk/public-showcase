import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, request, type Server, type IncomingHttpHeaders } from 'http';
import type { AddressInfo } from 'net';
import { SignJWT } from 'jose';
import { demoUpstream, forwardedHeaders, proxyToDemo, returnedHeaders, routesToDemo } from './front-door';

/**
 * The front door (spec step 5): which requests go to the demo copy, and that
 * the proxy passes them through faithfully (bodies, several cookies,
 * streamed answers) with the client's address and nothing per-connection.
 */

const DEMO_KEY = 'demo-session-key-0123456789abcdef0123456789';
const REAL_KEY = 'real-session-key-0123456789abcdef0123456789';

const sign = (claims: Record<string, unknown>, key: string, exp = '1h') =>
  new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setExpirationTime(exp).sign(new TextEncoder().encode(key));

describe('which requests go to the demo copy', () => {
  it('a valid demo session, on every path but /login and the health check', async () => {
    const cookie = `theme=dark; token=${await sign({ sub: 'x', code: 'abcd1234', sc: 0 }, DEMO_KEY)}`;
    for (const path of ['/projects', '/api/projects', '/_next/static/chunks/app.js', '/settings', '/api/auth/logout']) {
      expect(await routesToDemo(path, cookie, DEMO_KEY), path).toBe(true);
    }
    for (const path of ['/login', '/login/denied', '/api/health']) {
      expect(await routesToDemo(path, cookie, DEMO_KEY), path).toBe(false);
    }
  });

  it('the code form\'s sign-in, with no session yet', async () => {
    expect(await routesToDemo('/api/auth/code', undefined, DEMO_KEY)).toBe(true);
  });

  it('not a real session, a forged or expired one, or a demo-key token naming no code', async () => {
    const real = `token=${await sign({ sub: 'x', jti: 'j' }, REAL_KEY)}`;
    const forged = `token=${await sign({ sub: 'x', code: 'abcd1234' }, 'some-other-key-0123456789abcdef01234')}`;
    const expired = `token=${await sign({ sub: 'x', code: 'abcd1234' }, DEMO_KEY, '-1s')}`;
    const noCode = `token=${await sign({ sub: 'x' }, DEMO_KEY)}`;
    for (const cookie of [real, forged, expired, noCode, '', undefined]) {
      expect(await routesToDemo('/projects', cookie, DEMO_KEY)).toBe(false);
    }
    // Without the demo key nothing is a demo session.
    expect(await routesToDemo('/projects', `token=${await sign({ code: 'abcd1234' }, DEMO_KEY)}`, undefined)).toBe(false);
  });

  it('the demo copy is only ever a local port', () => {
    expect(demoUpstream({ DEMO_UPSTREAM: 'http://127.0.0.1:3100' } as unknown as NodeJS.ProcessEnv)!.port).toBe('3100');
    expect(demoUpstream({} as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(() => demoUpstream({ DEMO_UPSTREAM: 'http://demo.example.com:3100' } as unknown as NodeJS.ProcessEnv)).toThrow();
    expect(() => demoUpstream({ DEMO_UPSTREAM: 'https://127.0.0.1:3100' } as unknown as NodeJS.ProcessEnv)).toThrow();
  });
});

describe('headers', () => {
  it('the client address replaces X-Forwarded-For; per-connection headers stay behind', () => {
    const out = forwardedHeaders(
      { host: 'teamsync.example', cookie: 'a=1', connection: 'keep-alive', 'x-forwarded-for': '6.6.6.6, 10.0.0.1', 'x-forwarded-proto': 'https', te: 'trailers' } as IncomingHttpHeaders,
      '203.0.113.9',
    );
    expect(out).toEqual({ host: 'teamsync.example', cookie: 'a=1', 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' });
    expect(returnedHeaders(['Set-Cookie', 'a=1', 'Connection', 'close', 'Set-Cookie', 'b=2', 'Transfer-Encoding', 'chunked'])).toEqual([
      'Set-Cookie',
      'a=1',
      'Set-Cookie',
      'b=2',
    ]);
  });
});

describe('the proxy', () => {
  let demo: Server;
  let door: Server;
  let demoUrl: URL;
  let doorPort: number;
  let seen: { headers: IncomingHttpHeaders; body: string; method?: string; url?: string } | null = null;

  beforeAll(async () => {
    demo = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen = { headers: req.headers, body, method: req.method, url: req.url };
        if (req.url === '/stream') {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write('data: one\n\n');
          setTimeout(() => res.end('data: two\n\n'), 50);
          return;
        }
        res.setHeader('set-cookie', ['token=abc; HttpOnly; Path=/', 'teamsync_demo=1; Path=/']);
        res.writeHead(201, { 'content-type': 'application/json', 'x-demo-saved': '1' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => demo.listen(0, '127.0.0.1', resolve));
    demoUrl = new URL(`http://127.0.0.1:${(demo.address() as AddressInfo).port}`);
    door = createServer((req, res) => proxyToDemo(req, res, demoUrl, '198.51.100.7', new URL(req.url!, 'http://x').pathname));
    await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
    doorPort = (door.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((resolve) => door.close(resolve));
    await new Promise((resolve) => demo?.close(resolve));
  });

  function send(path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) {
    return new Promise<{ status: number; headers: IncomingHttpHeaders; body: string; chunks: number }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: doorPort, path, method: init.method ?? 'GET', headers: init.headers }, (res) => {
        let body = '';
        let chunks = 0;
        res.on('data', (c) => {
          chunks++;
          body += c;
        });
        res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body, chunks }));
      });
      req.on('error', reject);
      req.end(init.body);
    });
  }

  it('passes the method, path, body and cookies through, and every cookie the demo copy sets back', async () => {
    const res = await send('/api/projects?x=1', {
      method: 'POST',
      body: '{"title":"Hi"}',
      headers: { 'content-type': 'application/json', cookie: 'token=t', 'x-forwarded-for': '6.6.6.6' },
    });
    expect(res.status).toBe(201);
    expect(res.body).toBe('{"ok":true}');
    expect(res.headers['set-cookie']).toEqual(['token=abc; HttpOnly; Path=/', 'teamsync_demo=1; Path=/']);
    expect(res.headers['x-demo-saved']).toBe('1');
    expect(seen).toMatchObject({ method: 'POST', url: '/api/projects?x=1', body: '{"title":"Hi"}' });
    expect(seen!.headers['x-forwarded-for']).toBe('198.51.100.7');
    expect(seen!.headers.cookie).toBe('token=t');
  });

  it('streams an answer as it comes (server-sent events)', async () => {
    const res = await send('/stream');
    expect(res.body).toBe('data: one\n\ndata: two\n\n');
    expect(res.chunks).toBeGreaterThanOrEqual(2);
  });

  it('answers "demo is down" when the demo copy can\'t be reached: JSON for the API, a page otherwise', async () => {
    const downUrl = new URL('http://127.0.0.1:1');
    const downDoor = createServer((req, res) => proxyToDemo(req, res, downUrl, '198.51.100.7', new URL(req.url!, 'http://x').pathname));
    await new Promise<void>((resolve) => downDoor.listen(0, '127.0.0.1', resolve));
    const port = (downDoor.address() as AddressInfo).port;
    const get = (path: string) =>
      new Promise<{ status: number; type: string; body: string }>((resolve) => {
        request({ host: '127.0.0.1', port, path }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode!, type: String(res.headers['content-type']), body }));
        }).end();
      });
    const api = await get('/api/projects');
    expect([api.status, JSON.parse(api.body)]).toEqual([503, { error: 'demo_unavailable' }]);
    const page = await get('/projects');
    expect(page.status).toBe(503);
    expect(page.type).toMatch(/text\/html/);
    expect(page.body).toContain('The demo is not available right now');
    await new Promise((resolve) => downDoor.close(resolve));
  });
});
