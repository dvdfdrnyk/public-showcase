import { describe, it, expect, afterEach, vi } from 'vitest';
import { createServer, type Server, type IncomingMessage } from 'http';
import { connect, type AddressInfo, type Socket } from 'net';
import type { Duplex } from 'stream';
import { installUpgradeGuard } from './upgrade-guard';
import { resetIpLimitMemory } from './ip-rate-limit';

let server: Server | null = null;
const sockets: Socket[] = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) s.destroy();
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
  resetIpLimitMemory();
});

async function start(options: Parameters<typeof installUpgradeGuard>[1]): Promise<number> {
  server = createServer((_req, res) => res.end('ok'));
  installUpgradeGuard(server, options);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
  return (server.address() as AddressInfo).port;
}

/** Sends a WebSocket upgrade; resolves with what came back and whether the socket was closed. */
function upgrade(port: number, path: string, waitMs = 2500): Promise<{ response: string; closed: boolean; closedAfterMs: number }> {
  return new Promise((resolve) => {
    const started = Date.now();
    let response = '';
    let settled = false;
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    const finish = (closed: boolean) => {
      if (settled) return;
      settled = true;
      resolve({ response, closed, closedAfterMs: Date.now() - started });
    };
    socket.on('data', (chunk) => (response += chunk.toString('latin1')));
    socket.on('close', () => finish(true));
    socket.on('error', () => undefined);
    socket.write(
      [
        `GET ${path} HTTP/1.1`,
        'Host: 127.0.0.1',
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version: 13',
        '',
        '',
      ].join('\r\n'),
    );
    // Like the hostile client in the finding: never end our side.
    setTimeout(() => finish(false), waitMs);
  });
}

describe('upgrade guard', () => {
  it('(the case being fixed) a listener that ignores an upgrade leaves the socket open, with no timeout', async () => {
    server = createServer((_req, res) => res.end('ok'));
    const held: Duplex[] = [];
    server.on('upgrade', (_req: IncomingMessage, socket: Duplex) => held.push(socket));
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const result = await upgrade((server.address() as AddressInfo).port, '/api/anything', 1500);
    expect(result.closed).toBe(false);
    expect(result.response).toBe('');
    // Still open on the server's side too (closing the server would wait on it forever).
    expect(held.length).toBe(1);
    expect(held[0].destroyed).toBe(false);
    for (const socket of held) socket.destroy();
  });

  it('answers 404 and closes an upgrade the app has no use for, even if the client stays silent', async () => {
    const port = await start({ dev: false });
    const result = await upgrade(port, '/api/anything');
    expect(result.response).toMatch(/^HTTP\/1\.1 404 /);
    expect(result.closed).toBe(true);
    expect(result.closedAfterMs).toBeLessThan(2000);
  });

  it('ignores the upgrade listener Next adds on its own (which would leave the socket open)', async () => {
    const port = await start({ dev: false });
    const nextsOwn = vi.fn((_req: IncomingMessage, _socket: Duplex) => undefined);
    server!.on('upgrade', nextsOwn);
    server!.addListener('upgrade', nextsOwn);
    server!.prependListener('upgrade', nextsOwn);
    const result = await upgrade(port, '/_next/hmr');
    expect(nextsOwn).not.toHaveBeenCalled();
    expect(result.closed).toBe(true);
    expect(server!.listenerCount('upgrade')).toBe(1);
    // Other events still register normally.
    const onClose = vi.fn();
    server!.on('close', onClose);
    expect(server!.listenerCount('close')).toBeGreaterThan(0);
  });

  it('closes even the hot-reload path in production', async () => {
    const forward = vi.fn();
    const port = await start({ dev: false, forward });
    const result = await upgrade(port, '/_next/hmr');
    expect(forward).not.toHaveBeenCalled();
    expect(result.response).toMatch(/^HTTP\/1\.1 404 /);
    expect(result.closed).toBe(true);
  });

  it('hands the hot-reload socket to Next under next dev, after counting it, and only that path', async () => {
    const forward = vi.fn((_req: IncomingMessage, socket: Duplex) => socket.end('HTTP/1.1 101 Switching Protocols\r\n\r\n'));
    const limit = vi.fn(async () => ({ ok: true as const }));
    const port = await start({ dev: true, forward, limit });
    const hmr = await upgrade(port, '/_next/hmr?id=abc');
    expect(forward).toHaveBeenCalledTimes(1);
    expect(hmr.response).toMatch(/^HTTP\/1\.1 101 /);
    expect(limit).toHaveBeenCalledTimes(1);
    const other = await upgrade(port, '/_next/webpack-hmr');
    expect(forward).toHaveBeenCalledTimes(1);
    expect(other.response).toMatch(/^HTTP\/1\.1 404 /);
  });

  it('counts every upgrade per address: past the limit, 429 and the socket destroyed', async () => {
    let n = 0;
    const port = await start({
      dev: true,
      forward: vi.fn(),
      limit: async () => (++n > 3 ? { ok: false, retryAfter: 42, limit: 3, windowMs: 60_000 } : { ok: true }),
    });
    for (let i = 0; i < 3; i++) expect((await upgrade(port, '/x')).response).toMatch(/^HTTP\/1\.1 404 /);
    const refused = await upgrade(port, '/_next/hmr');
    expect(refused.response).toMatch(/^HTTP\/1\.1 429 /);
    expect(refused.response).toMatch(/Retry-After: 42/);
    expect(refused.closed).toBe(true);
  });

  it('uses the real per-address page limit by default (memory only), and 150 silent upgrades all close', async () => {
    const port = await start({ dev: false });
    const results = await Promise.all(Array.from({ length: 150 }, () => upgrade(port, '/ws', 3000)));
    expect(results.filter((r) => !r.closed)).toHaveLength(0);
    expect(results.every((r) => /^HTTP\/1\.1 (404|429) /.test(r.response))).toBe(true);
  });
});
