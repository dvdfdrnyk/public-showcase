import type { IncomingMessage, Server, ServerResponse } from 'http';
import type { Duplex } from 'stream';

/**
 * TRACE, TRACK and CONNECT get a 405 (C5, v2.0.10; David: "Yes, in this pass").
 *
 * Measured on v2.0.9 by the home PC, in both copies: TRACE got a 500 (Next.js
 * can't build a Request for it), TRACK a bare 400 from Node's HTTP parser, and
 * CONNECT no answer at all. Each reaches the server a different way, so each
 * is refused where it arrives, in server.ts (one place for the team app and
 * the demo copy, ahead of the demo front door):
 * - TRACE is an ordinary request: `refuseMethod` answers it before anything
 *   else reads the request.
 * - CONNECT never reaches the request listener: Node hands it to the server's
 *   'connect' event, which `installMethodGuard` answers.
 * - TRACK is not a method Node's parser knows: it fails the parse
 *   (HPE_INVALID_METHOD) and Node emits 'clientError', which
 *   `installMethodGuard` answers when the packet starts with `TRACK `. Every
 *   other client error gets Node's own default answer, unchanged.
 *
 * The 405 is the app's one generic refusal: no body, so nothing of the request
 * is echoed and no reason is given (the URL allowlist's refusal has the same
 * shape), plus the `Allow` header that a 405 must carry. Only these three
 * methods are refused; any other is left to the app as before.
 */

/** The methods the app serves: its route handlers' (GET, POST, PUT, PATCH, DELETE), plus the HEAD and OPTIONS Next.js answers. */
export const ALLOWED_METHODS = Object.freeze(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const);

export const ALLOW_HEADER = ALLOWED_METHODS.join(', ');

/** The 405's headers: the Allow list, and nothing cached or sniffed. */
export const METHOD_NOT_ALLOWED_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  Allow: ALLOW_HEADER,
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Length': '0',
  Connection: 'close',
});

/** True for the three methods C5 refuses. */
export function isRefusedMethod(method: string | undefined): boolean {
  switch ((method ?? '').toUpperCase()) {
    case 'TRACE':
    case 'TRACK':
    case 'CONNECT':
      return true;
    default:
      return false;
  }
}

/**
 * For the request listener: answers a refused method with the 405 and returns
 * true (the caller stops there), or returns false and writes nothing.
 */
export function refuseMethod(req: Pick<IncomingMessage, 'method'>, res: ServerResponse): boolean {
  if (!isRefusedMethod(req.method)) return false;
  res.writeHead(405, { ...METHOD_NOT_ALLOWED_HEADERS });
  res.end();
  return true;
}

/** The same 405 as raw bytes, for a socket Node's HTTP layer no longer handles. */
const RAW_405 = Buffer.from(
  [
    'HTTP/1.1 405 Method Not Allowed',
    ...Object.entries(METHOD_NOT_ALLOWED_HEADERS).map(([name, value]) => `${name}: ${value}`),
    '',
    '',
  ].join('\r\n'),
  'latin1',
);

/** How long a refused socket may take to read the answer before it is destroyed. */
const GRACE_MS = 1000;

/** Writes the 405, ends the socket, and destroys it after the grace either way. */
function refuseSocket(socket: Duplex): void {
  const timer = setTimeout(() => socket.destroy(), GRACE_MS);
  timer.unref?.();
  socket.once('close', () => clearTimeout(timer));
  socket.on('error', () => socket.destroy());
  if (socket.writable) socket.end(RAW_405);
  else socket.destroy();
}

type ClientError = Error & { code?: string; rawPacket?: Buffer };

/** True when the failed parse is a TRACK request. */
export function isTrackPacket(err: ClientError): boolean {
  return (
    err.code === 'HPE_INVALID_METHOD' &&
    Buffer.isBuffer(err.rawPacket) &&
    err.rawPacket.subarray(0, 6).toString('latin1') === 'TRACK '
  );
}

/*
 * Node's own answer to a client error, as it gives it when the server has no
 * 'clientError' listener (lib/_http_server.js, socketOnError, Node 22 and
 * 24): a status line and `Connection: close` unless a response is already
 * under way on the socket, then the socket is destroyed. A listener replaces
 * that default, so it is repeated here for every error that isn't TRACK.
 * method-guard.test.ts checks it against a server with no listener.
 */
const NODE_DEFAULT_ANSWER: Readonly<Record<string, string>> = Object.freeze({
  HPE_HEADER_OVERFLOW: '431 Request Header Fields Too Large',
  HPE_CHUNK_EXTENSIONS_OVERFLOW: '413 Payload Too Large',
  ERR_HTTP_REQUEST_TIMEOUT: '408 Request Timeout',
});

function nodeDefaultClientError(err: ClientError, socket: Duplex): void {
  const inFlight = (socket as Duplex & { _httpMessage?: { _headerSent?: boolean } | null })._httpMessage;
  if (socket.writable && (!inFlight || !inFlight._headerSent)) {
    const status = (err.code && NODE_DEFAULT_ANSWER[err.code]) || '400 Bad Request';
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`, 'latin1');
  }
  socket.destroy(err);
}

/** The 'clientError' listener (exported for tests). */
export function clientErrorListener(err: ClientError, socket: Duplex): void {
  if (isTrackPacket(err)) {
    refuseSocket(socket);
    return;
  }
  nodeDefaultClientError(err, socket);
}

/** The 'connect' listener (exported for tests): every CONNECT is refused. */
export function connectListener(_req: IncomingMessage, socket: Duplex): void {
  refuseSocket(socket);
}

/** Installs the CONNECT and TRACK refusals on the server (TRACE is `refuseMethod`, in the request listener). */
export function installMethodGuard(server: Server): void {
  server.on('connect', connectListener);
  server.on('clientError', clientErrorListener);
}
