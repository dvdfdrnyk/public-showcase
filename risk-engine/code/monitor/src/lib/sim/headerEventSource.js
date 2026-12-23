// Header-authenticated SSE reader with an EventSource-compatible surface.
//
// 08 REVIEW CR-01 fix (2026-05-29): the dev/ops sim tick stream
// `GET /api/sim/:id/stream` is server-gated with `@Roles('devops')`, so the
// NestJS `BearerAuthGuard` requires `Authorization: Bearer <devops-token>` in
// the request HEADER before the handler runs. The guard reads ONLY the
// Authorization header — there is no `?token=` query fallback (T-08-23, locked
// threat model). But the monitor opened this stream with the NATIVE browser
// `EventSource`, which cannot set request headers, so every connection 401/403'd
// and the entire live tick/var/conc/orders stream was unreachable.
//
// This shim mirrors the exact `fetch` + `ReadableStream` header-SSE pattern the
// sibling `/risk/stream` reader already uses (`lib/api/risk-portfolios.js`
// `openHeaderSse`) — no new dependency — but exposes the subset of the native
// `EventSource` interface that `sessionBootstrap.js` depends on:
//
//   - `new HeaderEventSource(url)`            (url is the SAME `/api/sim/:id/stream`)
//   - `addEventListener(name, handler)` / `removeEventListener(name, handler)`
//   - `close()`                               → readyState = CLOSED, aborts fetch
//   - `onerror`                               assignable; fired on unrecoverable close
//   - `readyState`                            CONNECTING / OPEN / CLOSED
//   - static `CONNECTING` / `OPEN` / `CLOSED`
//
// so `sessionBootstrap.js` can swap `new EventSource(url)` → `new
// HeaderEventSource(url)` with NO change to its registry / rotation / onerror-
// CLOSED recovery logic.
//
// SSE PARSING + RECONNECT PARITY:
//   - Frames are separated by a blank line. We parse `event:`, `data:` (joined
//     on multi-line), and `id:` (Last-Event-ID) per the SSE spec, and dispatch
//     a `{ type, data, lastEventId }` object to every listener for that event
//     name (default event name is `message`, matching native EventSource).
//   - The native EventSource sends `Last-Event-ID` automatically on reconnect to
//     drive the backend's Pattern-B replay/resync (sim.sse.ts:74-126). We
//     replicate that: the last seen id is sent as the `Last-Event-ID` request
//     header on each (re)connect.
//   - Transient transport failures (network blip, server idle-drop) auto-retry
//     with backoff while readyState stays CONNECTING/OPEN — same forgiving
//     behaviour as native EventSource. An UNRECOVERABLE close (the server
//     responded with an auth/not-found status — 401/403/404/410, or the caller
//     invoked close()) sets readyState = CLOSED and fires `onerror`, which is
//     the exact transition `sessionBootstrap.js` branches on to re-bootstrap.
//
// The bearer + origin come from `lib/api/client.js` (the monitor's single auth
// source); the URL passed in is the verbatim `/api/sim/:id/stream` path, so the
// origin is prepended here only when `client.js` is configured with a non-empty
// `VITE_API_ORIGIN` (same-origin dev proxy keeps the relative path).

import { getApiOrigin, getBearerToken } from '../api/client.js';

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

// Reconnect backoff (mirrors the native EventSource ~3s default, capped).
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 5000;

// Statuses that mean "do not retry" — the connection is structurally rejected
// (auth/scope/session-gone), so we surface a CLOSED transition + onerror and let
// the singleton's recovery path (re-bootstrap) take over instead of hammering.
const NON_RETRYABLE_STATUS = new Set([401, 403, 404, 410]);

export class HeaderEventSource {
  static CONNECTING = CONNECTING;
  static OPEN = OPEN;
  static CLOSED = CLOSED;

  /**
   * @param {string} url  e.g. `/api/sim/<id>/stream` (verbatim path; origin is
   *                       prepended from client.js when configured).
   */
  constructor(url) {
    this.url = url;
    this.readyState = CONNECTING;
    this.onerror = null;
    this._listeners = Object.create(null);
    this._controller = null;
    this._lastEventId = null;
    this._reconnectAttempts = 0;
    this._reconnectTimer = null;
    this._closedByCaller = false;
    // Resolve the absolute URL ONCE: prepend the configured NestJS origin
    // (empty string = same-origin via the Vite dev proxy, so the relative
    // `/api/...` path is preserved verbatim).
    const origin = getApiOrigin();
    this._absUrl = origin ? `${origin}${url}` : url;
    this._connect();
  }

  addEventListener(name, handler) {
    if (!this._listeners[name]) this._listeners[name] = new Set();
    this._listeners[name].add(handler);
  }

  removeEventListener(name, handler) {
    this._listeners[name]?.delete(handler);
  }

  close() {
    this._closedByCaller = true;
    this.readyState = CLOSED;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._controller) {
      try { this._controller.abort(); } catch { /* best-effort */ }
      this._controller = null;
    }
    this._listeners = Object.create(null);
  }

  _dispatch(type, data, lastEventId) {
    const set = this._listeners[type];
    if (!set) return;
    const ev = { type, data, lastEventId };
    for (const handler of set) {
      try { handler(ev); } catch { /* a faulty listener must not kill the stream */ }
    }
  }

  // Fire the unrecoverable-close transition the singleton branches on: set
  // CLOSED and invoke onerror exactly once. Never called for transient retries.
  _fail() {
    if (this.readyState === CLOSED && !this._closedByCaller) {
      // already failed
    }
    this.readyState = CLOSED;
    if (typeof this.onerror === 'function') {
      try { this.onerror(); } catch { /* best-effort */ }
    }
  }

  _scheduleReconnect() {
    if (this._closedByCaller || this.readyState === CLOSED) return;
    const delay = Math.min(
      RECONNECT_BASE_MS * 2 ** this._reconnectAttempts,
      RECONNECT_MAX_MS,
    );
    this._reconnectAttempts += 1;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this._connect();
    }, delay);
  }

  async _connect() {
    if (this._closedByCaller) return;
    const controller = new AbortController();
    this._controller = controller;
    const token = getBearerToken();
    const headers = { Accept: 'text/event-stream' };
    if (token) headers.Authorization = `Bearer ${token}`;
    // Drive the backend Pattern-B replay/resync exactly as native EventSource
    // does — resend the last seen id on reconnect.
    if (this._lastEventId != null) headers['Last-Event-ID'] = this._lastEventId;

    let res;
    try {
      res = await fetch(this._absUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') return; // close() / rotation
      // Transient network failure — retry with backoff (native parity).
      this._scheduleReconnect();
      return;
    }

    if (NON_RETRYABLE_STATUS.has(res.status)) {
      // Auth/scope/session structurally rejected — do NOT retry; surface the
      // CLOSED transition so the singleton re-bootstraps.
      this._fail();
      return;
    }
    if (!res.ok || !res.body) {
      // Other transient server error — retry.
      this._scheduleReconnect();
      return;
    }

    this.readyState = OPEN;
    this._reconnectAttempts = 0;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let sep;
        // Frames are separated by a blank line (\n\n). Tolerate \r\n\r\n too.
        while ((sep = indexOfFrameBoundary(buf)) !== -1) {
          const frame = buf.slice(0, sep.index);
          buf = buf.slice(sep.index + sep.length);
          this._handleFrame(frame);
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return; // close() / rotation
      // Stream broke mid-read — treat as transient, retry.
      this._scheduleReconnect();
      return;
    }

    // Server closed the stream cleanly (EOF). Native EventSource reconnects;
    // do the same so an idle-proxy drop self-heals.
    if (!this._closedByCaller) this._scheduleReconnect();
  }

  _handleFrame(frame) {
    let eventName = 'message';
    const dataLines = [];
    let frameId = null;
    for (const rawLine of frame.split('\n')) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line === '' || line.startsWith(':')) continue; // comment / heartbeat
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let val = colon === -1 ? '' : line.slice(colon + 1);
      if (val.startsWith(' ')) val = val.slice(1);
      if (field === 'event') eventName = val;
      else if (field === 'data') dataLines.push(val);
      else if (field === 'id') frameId = val;
    }
    if (frameId != null) this._lastEventId = frameId;
    if (dataLines.length === 0) return;
    const data = dataLines.join('\n');
    this._dispatch(eventName, data, this._lastEventId);
  }
}

// Find the next SSE frame boundary (blank line). Handles both `\n\n` and
// `\r\n\r\n`. Returns `{ index, length }` of the separator, or -1.
function indexOfFrameBoundary(buf) {
  const lf = buf.indexOf('\n\n');
  const crlf = buf.indexOf('\r\n\r\n');
  if (lf === -1 && crlf === -1) return -1;
  if (crlf === -1 || (lf !== -1 && lf < crlf)) return { index: lf, length: 2 };
  return { index: crlf, length: 4 };
}

export default HeaderEventSource;
