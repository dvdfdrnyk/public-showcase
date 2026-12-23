import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server, type ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import { applyApiCacheDefault, isApiRequestPath, API_CACHE_DEFAULT } from './api-cache-default';

/**
 * A real server wired as server.ts wires it: every /api request gets the
 * default, then the "route" answers in one of the ways Next and the routes do.
 */
const ROUTES: Record<string, (res: ServerResponse) => void> = {
  // A route that says nothing about caching (most of them).
  '/api/plain': (res) => res.end('{}'),
  // statusCode + end, no explicit writeHead (Node writes the headers itself).
  '/api/implicit': (res) => {
    res.statusCode = 404;
    res.end('{}');
  },
  // writeHead with a headers object that has no Cache-Control.
  '/api/writehead': (res) => {
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end('{}');
  },
  // A route's own values, set the ways Next sets them, are kept.
  '/api/files/abc': (res) => {
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.end('png');
  },
  '/api/projects': (res) => {
    res.writeHead(200, { 'cache-control': 'private, max-age=10, must-revalidate' });
    res.end('{}');
  },
  '/api/tags': (res) => {
    res.writeHead(200, 'OK', ['Cache-Control', 'private, max-age=30, must-revalidate', 'Content-Type', 'application/json']);
    res.end('{}');
  },
  '/api/auth/me': (res) => {
    res.setHeader('cache-control', 'no-store');
    res.end('{}');
  },
  // Not an API path: left alone.
  '/projects': (res) => res.end('<html></html>'),
};

let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://x').pathname;
    if (isApiRequestPath(pathname)) applyApiCacheDefault(res);
    (ROUTES[pathname] ?? ((r: ServerResponse) => r.end()))(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const cacheControl = async (path: string) => (await fetch(base + path)).headers.get('cache-control');

describe('the API cache default (server.ts)', () => {
  it('gives an API response with no Cache-Control `private, no-store`, however its headers are written', async () => {
    expect(API_CACHE_DEFAULT).toBe('private, no-store');
    for (const path of ['/api/plain', '/api/implicit', '/api/writehead']) {
      expect(await cacheControl(path), path).toBe('private, no-store');
    }
  });

  it("keeps a route's own value: /api/files' immutable, the short private caches, no-store", async () => {
    expect(await cacheControl('/api/files/abc')).toBe('private, max-age=31536000, immutable');
    expect(await cacheControl('/api/projects')).toBe('private, max-age=10, must-revalidate');
    expect(await cacheControl('/api/tags')).toBe('private, max-age=30, must-revalidate');
    expect(await cacheControl('/api/auth/me')).toBe('no-store');
  });

  it('leaves pages alone', async () => {
    expect(await cacheControl('/projects')).toBeNull();
  });

  it('reads the path in both forms', () => {
    expect(isApiRequestPath('/api')).toBe(true);
    expect(isApiRequestPath('/%61pi/projects')).toBe(true);
    expect(isApiRequestPath('//api//projects')).toBe(true);
    expect(isApiRequestPath('/apix')).toBe(false);
    expect(isApiRequestPath('/projects')).toBe(false);
  });
});
