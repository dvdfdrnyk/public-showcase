import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'http';
import { connect, type AddressInfo, type Socket } from 'net';
import { readFileSync } from 'fs';
import path from 'path';
import { ALLOW_HEADER, installMethodGuard, isRefusedMethod, refuseMethod } from './method-guard';

/**
 * C5 (v2.0.10): TRACE, TRACK and CONNECT get a 405 with an Allow header and
 * nothing else; GET, HEAD and POST are unchanged, and so is Node's answer to
 * every other malformed request. The browser suites can't send these methods,
 * so this sends them over raw sockets to a real server built the way
 * server.ts builds its own (its wiring is checked at the end).
 */

const servers: Server[] = [];
const sockets: Socket[] = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) s.destroy();
  for (const server of servers.splice(0)) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

/** The app's stand-in: answers with its method and any body it was sent. */
function app(req: IncomingMessage, res: ServerResponse): void {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': String(Buffer.byteLength(`ok ${req.method} ${body}`)) });
    res.end(req.method === 'HEAD' ? undefined : `ok ${req.method} ${body}`);
  });
}

async function listen(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return (server.address() as AddressInfo).port;
}

/** A server as server.ts builds it: refuseMethod first in the request listener, installMethodGuard on the server. */
function guarded(): Promise<number> {
  const server = createServer((req, res) => {
    if (refuseMethod(req, res)) return;
    app(req, res);
  });
  installMethodGuard(server);
  return listen(server);
}

/** The same app with no guard: what Node and the app do on their own. */
function plain(): Promise<number> {
  return listen(createServer(app));
}

/** Sends raw bytes; resolves with everything that came back and whether the server closed the socket. */
function send(port: number, raw: string | Buffer, waitMs = 1500): Promise<{ response: string; closed: boolean }> {
  return new Promise((resolve) => {
    let response = '';
    let settled = false;
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    const finish = (closed: boolean) => {
      if (settled) return;
      settled = true;
      resolve({ response, closed });
    };
    socket.on('data', (chunk) => (response += chunk.toString('latin1')));
    socket.on('close', () => finish(true));
    socket.on('error', () => undefined);
    socket.write(raw);
    setTimeout(() => finish(false), waitMs);
  });
}

function head(response: string): { status: string; headers: Record<string, string>; body: string } {
  const [top, ...rest] = response.split('\r\n\r\n');
  const [status, ...lines] = top.split('\r\n');
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const i = line.indexOf(':');
    headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  return { status, headers, body: rest.join('\r\n\r\n') };
}

/** A response without its Date header, which differs from one second to the next. */
const undated = (response: string) => response.replace(/\r\nDate: [^\r]*/g, '');

const PROBE = 'X-Probe: probe-value-that-must-not-come-back';

describe('the 405 for TRACE, TRACK and CONNECT', () => {
  it('TRACE: 405, Allow, no body, nothing echoed', async () => {
    const port = await guarded();
    const { response } = await send(port, `TRACE /projects HTTP/1.1\r\nHost: 127.0.0.1\r\n${PROBE}\r\n\r\n`);
    const r = head(response);
    expect(r.status).toBe('HTTP/1.1 405 Method Not Allowed');
    expect(r.headers.allow).toBe('GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    expect(r.headers['content-length']).toBe('0');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toBe('');
    expect(response).not.toContain('probe-value');
    expect(response).not.toContain('/projects');
  });

  it('TRACK (a method Node’s parser rejects): 405, Allow, no body, and the socket closes', async () => {
    const port = await guarded();
    const { response, closed } = await send(port, `TRACK /projects HTTP/1.1\r\nHost: 127.0.0.1\r\n${PROBE}\r\n\r\n`);
    const r = head(response);
    expect(r.status).toBe('HTTP/1.1 405 Method Not Allowed');
    expect(r.headers.allow).toBe(ALLOW_HEADER);
    expect(r.headers.connection).toBe('close');
    expect(r.body).toBe('');
    expect(response).not.toContain('probe-value');
    expect(closed).toBe(true);
  });

  it('CONNECT: 405, Allow, Connection: close, and the socket closes (it used to get no answer)', async () => {
    const port = await guarded();
    const { response, closed } = await send(port, `CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n${PROBE}\r\n\r\n`);
    const r = head(response);
    expect(r.status).toBe('HTTP/1.1 405 Method Not Allowed');
    expect(r.headers.allow).toBe(ALLOW_HEADER);
    expect(r.headers.connection).toBe('close');
    expect(r.body).toBe('');
    expect(response).not.toContain('example.com');
    expect(closed).toBe(true);
  });

  it('(the case being fixed) without the guard, TRACK gets a bare 400 and CONNECT no answer', async () => {
    const port = await plain();
    expect(head((await send(port, 'TRACK / HTTP/1.1\r\nHost: x\r\n\r\n')).response).status).toBe('HTTP/1.1 400 Bad Request');
    expect((await send(port, 'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n', 500)).response).toBe('');
  });
});

describe('everything else is unchanged', () => {
  const requests: Array<[string, string]> = [
    ['GET', 'GET /projects HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'],
    ['HEAD', 'HEAD /projects HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'],
    ['POST', 'POST /api/x HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: text/plain\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello'],
  ];

  for (const [method, raw] of requests) {
    it(`${method} gets the same answer as with no guard`, async () => {
      const withGuard = await send(await guarded(), raw);
      const without = await send(await plain(), raw);
      expect(head(withGuard.response).status).toBe('HTTP/1.1 200 OK');
      expect(undated(withGuard.response)).toBe(undated(without.response));
    });
  }

  const malformed: Array<[string, string | Buffer]> = [
    ['a lower-case method (trace)', 'trace / HTTP/1.1\r\nHost: x\r\n\r\n'],
    ['an unknown method', 'BREW /pot HTTP/1.1\r\nHost: x\r\n\r\n'],
    ['bytes that are not HTTP', Buffer.from([0, 1, 2, 3, 13, 10, 13, 10])],
    ['headers over the size limit', `GET / HTTP/1.1\r\nHost: x\r\nX-Big: ${'a'.repeat(20_000)}\r\n\r\n`],
  ];

  for (const [what, raw] of malformed) {
    it(`Node’s own answer to ${what} is kept`, async () => {
      const withGuard = await send(await guarded(), raw);
      const without = await send(await plain(), raw);
      expect(without.response).toMatch(/^HTTP\/1\.1 4\d\d /);
      expect(withGuard.response).toBe(without.response);
      expect(withGuard.closed).toBe(without.closed);
    });
  }

  it('refuses only the three methods', () => {
    for (const method of ['TRACE', 'TRACK', 'CONNECT', 'trace']) expect(isRefusedMethod(method), method).toBe(true);
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PROPFIND', undefined]) {
      expect(isRefusedMethod(method), String(method)).toBe(false);
    }
  });
});

describe('server.ts', () => {
  const source = readFileSync(path.resolve(__dirname, '../../server.ts'), 'utf8');

  it('refuses the method first in its request listener, ahead of the demo front door', () => {
    const refuse = source.indexOf('if (refuseMethod(req, res)) return;');
    expect(refuse).toBeGreaterThan(source.indexOf('createServer(async (req, res) =>'));
    expect(refuse).toBeLessThan(source.indexOf('routesToDemo('));
    expect(refuse).toBeLessThan(source.indexOf('guardRequest('));
  });

  it('installs the CONNECT and TRACK refusals on its server', () => {
    expect(source).toMatch(/installMethodGuard\(server\);/);
  });
});
