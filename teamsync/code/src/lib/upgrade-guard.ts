import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';
import { checkIpLimit, clientAddress, trustedProxyHops, type IpLimitVerdict } from './ip-rate-limit';

/**
 * Every WebSocket upgrade is counted and closed.
 *
 * The app serves no WebSocket. Next's upgrade listener (which Next adds to
 * the server by itself on the first request, in production too) leaves an
 * upgrade it has no route for open, and Node stops applying the server's
 * timeouts to a socket once it is upgraded: 150 such sockets stayed open with
 * nothing sent, and none was ever refused. So server.ts installs this before
 * it listens, as the only upgrade listener:
 *
 * - Each upgrade counts against the client's per-address page limit (in this
 *   process's memory, so a hostile flood writes nothing to the database).
 *   Past it: 429, and the socket is destroyed after a 1 s grace.
 * - Otherwise it is answered 404 and closed the same way.
 * - The one exception is the dev server's hot-reload socket (`/_next/hmr`,
 *   Next 16), handed to Next after the same count, and only when running
 *   `next dev`.
 *
 * The front door forwards no upgrade to the demo copy: none gets that far.
 */

const GRACE_MS = 1000;
const HMR_PATH = '/_next/hmr';

type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

export interface UpgradeGuardOptions {
  /** True under `next dev`: only then is the hot-reload socket handed on. */
  dev: boolean;
  /** Next's upgrade handler, for the hot-reload socket. */
  forward?: UpgradeHandler;
  /** Counts the upgrade (tests replace it). */
  limit?: (address: string) => Promise<IpLimitVerdict>;
}

function pathOf(url: string | undefined): string {
  try {
    return new URL(url ?? '/', 'http://upgrade.invalid').pathname;
  } catch {
    return '';
  }
}

/** Answers and closes: the client gets the status line, and the socket is destroyed after the grace either way. */
function closeWith(socket: Duplex, status: string, extraHeaders: string[] = []): void {
  const timer = setTimeout(() => socket.destroy(), GRACE_MS);
  timer.unref?.();
  socket.once('close', () => clearTimeout(timer));
  socket.on('error', () => socket.destroy());
  if (socket.writable) {
    socket.end([`HTTP/1.1 ${status}`, 'Connection: close', 'Content-Length: 0', ...extraHeaders, '', ''].join('\r\n'));
  } else {
    socket.destroy();
  }
}

/** The upgrade listener itself (exported for tests). */
export function upgradeListener(options: UpgradeGuardOptions): UpgradeHandler {
  const limit = options.limit ?? ((address: string) => checkIpLimit('page', address, Date.now(), { shared: false }));
  return (req, socket, head) => {
    const address = clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedProxyHops());
    limit(address).then(
      (verdict) => {
        if (!verdict.ok) {
          closeWith(socket, '429 Too Many Requests', [`Retry-After: ${verdict.retryAfter}`]);
          return;
        }
        if (options.dev && options.forward && pathOf(req.url) === HMR_PATH) {
          options.forward(req, socket, head);
          return;
        }
        closeWith(socket, '404 Not Found');
      },
      () => closeWith(socket, '503 Service Unavailable'),
    );
  };
}

/**
 * Installs the guard as the server's only upgrade listener: any listener added
 * later (Next adds its own on the first request) is ignored.
 */
export function installUpgradeGuard(server: Server, options: UpgradeGuardOptions): void {
  server.removeAllListeners('upgrade');
  server.on('upgrade', upgradeListener(options));
  type Listen = (event: string | symbol, listener: (...args: unknown[]) => void) => Server;
  const on = server.on.bind(server) as Listen;
  const ignoreUpgrade = (event: string | symbol, listener: (...args: never[]) => void) => {
    if (event === 'upgrade') return server;
    return on(event, listener as (...args: unknown[]) => void);
  };
  server.on = ignoreUpgrade as typeof server.on;
  server.addListener = ignoreUpgrade as typeof server.addListener;
  const prepend = server.prependListener.bind(server) as Listen;
  server.prependListener = ((event: string | symbol, listener: (...args: unknown[]) => void) =>
    event === 'upgrade' ? server : prepend(event, listener)) as typeof server.prependListener;
}
