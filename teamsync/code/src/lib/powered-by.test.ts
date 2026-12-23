import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, request, type Server, type ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import { readFileSync } from 'fs';
import path from 'path';
import { dropPoweredByHeader } from './powered-by';

// Every way a response can carry the header: set before the body (how Next
// sets it on a page), Node writing the headers itself, and headers passed
// straight to writeHead as an object, a flat raw list (the front door's
// proxied responses) or a list of pairs.
const ROUTES: Record<string, (res: ServerResponse) => void> = {
  '/page': (res) => {
    res.setHeader('X-Powered-By', 'Next.js');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<html></html>');
  },
  '/implicit': (res) => {
    res.statusCode = 404;
    res.setHeader('x-powered-by', 'Next.js');
    res.end('not found');
  },
  '/object': (res) => {
    res.writeHead(200, { 'X-Powered-By': 'Next.js', 'X-Kept': 'yes' });
    res.end();
  },
  '/raw': (res) => {
    res.writeHead(200, 'OK', ['X-Powered-By', 'Next.js', 'X-Kept', 'yes', 'Set-Cookie', 'a=1', 'Set-Cookie', 'b=2']);
    res.end();
  },
  '/pairs': (res) => {
    res.writeHead(200, [
      ['x-powered-by', 'Next.js'],
      ['X-Kept', 'yes'],
    ] as unknown as string[]);
    res.end();
  },
  '/streamed': (res) => {
    res.setHeader('X-Powered-By', 'Next.js');
    res.write('first');
    res.end('second');
  },
};

let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    dropPoweredByHeader(res);
    (ROUTES[new URL(req.url ?? '/', 'http://x').pathname] ?? ((r: ServerResponse) => r.end()))(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** The raw header lines, so a repeated or oddly cased header can't hide. */
function get(pathname: string): Promise<{ status: number; raw: string[]; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: pathname }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, raw: res.rawHeaders, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const names = (raw: string[]) => raw.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase());

describe('dropPoweredByHeader', () => {
  it.each(Object.keys(ROUTES))('%s goes out without X-Powered-By', async (pathname) => {
    const { raw } = await get(pathname);
    expect(names(raw)).not.toContain('x-powered-by');
  });

  it('keeps everything else: status, body and the other headers', async () => {
    expect((await get('/implicit')).status).toBe(404);
    expect((await get('/streamed')).body).toBe('firstsecond');
    const page = await get('/page');
    expect(names(page.raw)).toContain('content-type');
    for (const pathname of ['/object', '/raw', '/pairs']) {
      expect(names((await get(pathname)).raw)).toContain('x-kept');
    }
    const raw = (await get('/raw')).raw;
    const cookies = raw.filter((_, i) => i % 2 === 1 && raw[i - 1].toLowerCase() === 'set-cookie');
    expect(cookies).toEqual(['a=1', 'b=2']);
  });

  it('server.ts applies it to every request, before the front door and Next.js', () => {
    const source = readFileSync(path.resolve(__dirname, '..', '..', 'server.ts'), 'utf8');
    const handler = source.indexOf('const server = createServer(async (req, res) => {');
    const drop = source.indexOf('dropPoweredByHeader(res);');
    expect(handler).toBeGreaterThan(0);
    expect(drop).toBeGreaterThan(handler);
    expect(drop).toBeLessThan(source.indexOf('routesToDemo(pathname', handler));
    expect(drop).toBeLessThan(source.indexOf('await handle(req, res, target)', handler));
  });
});
