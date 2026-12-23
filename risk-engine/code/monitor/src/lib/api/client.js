// Thin wrapper over fetch.
//
// 08-11 REPOINT (base-URL only): historically this targeted `/api` against the
// Express engine via the Vite dev proxy (vite.config.js → http://localhost:3001).
// The engine was ported into the ONE NestJS service (08-05) PRESERVING the
// `/api/sim/*` + `/api/analytics/*` paths VERBATIM (verdict reads are at `/risk`), so repointing
// the monitor at NestJS is a BASE-URL change ONLY — no path strings, no call
// shapes, and no `withRecovery` semantics change. The base origin is env-driven:
//
//   VITE_API_ORIGIN  → the NestJS origin (e.g. http://localhost:3000).
//                      Empty/unset = same-origin (keeps the Vite dev proxy path
//                      for local dev so nothing breaks for existing workflows).
//
// The sim/risk/analytics/portfolio clients call paths like `/sim/:id` which
// resolve under `${ORIGIN}/api` (so `/api/sim/:id` — the verbatim 08-05 shape).
// The NEW dev/ops monitor reads (08-10 `GET /dev/roster`, 08-06 `GET /risk/:id`)
// live at the NestJS ROOT (NOT under `/api`) — use `apiGetRoot` for those.
//
// AUTH (08-03 / D-11): the monitor is devops-scoped. Every request carries an
// `Authorization: Bearer <devops-token>` header. The token is env-seeded
// (VITE_DEVOPS_BEARER_TOKEN) and runtime-overridable via `setBearerToken` (the
// RoleGate prompt writes it). Server-side `@Roles('devops')` is the real
// boundary (T-08-31); this header is how the monitor presents its credential.
//
// Backend error responses follow `{ error: <code>, message: <text> }`. We
// surface both as `err.code` and the thrown Error's message so callers can
// pick the right user-facing copy.

const ORIGIN = (import.meta.env?.VITE_API_ORIGIN ?? '').replace(/\/$/, '');
// `/api/*` paths (sim/risk/analytics/portfolio — 08-05 verbatim contract).
const BASE = `${ORIGIN}/api`;
// Root-mounted NestJS paths (08-10 /dev/roster, 08-06 /risk/:id + /risk/stream).
const ROOT = ORIGIN;

// ── Bearer token (devops) ───────────────────────────────────────────────────
// Env seed for non-interactive dev; runtime-overridable by the RoleGate prompt.
let _bearerToken = import.meta.env?.VITE_DEVOPS_BEARER_TOKEN ?? '';

/** Set/replace the devops bearer token at runtime (RoleGate writes this). */
export function setBearerToken(token) {
  _bearerToken = token ?? '';
}

/** Current devops bearer token ('' when unset). */
export function getBearerToken() {
  return _bearerToken;
}

/** The NestJS origin in use (''=same-origin via the Vite proxy). */
export function getApiOrigin() {
  return ORIGIN;
}

function _authHeaders(extra = {}) {
  const h = { ...extra };
  if (_bearerToken) h.Authorization = `Bearer ${_bearerToken}`;
  return h;
}

class ApiError extends Error {
  constructor(message, { status, code, body } = {}) {
    super(message);
    this.name   = 'ApiError';
    this.status = status;
    this.code   = code;
    this.body   = body;
  }
}

async function _request(url, init = {}) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (networkErr) {
    // fetch() rejects on network failure / CORS / abort.
    if (networkErr.name === 'AbortError') throw networkErr;
    throw new ApiError('Network error — could not reach server', {
      status: 0,
      code: 'NETWORK',
    });
  }

  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = { message: text }; }

  if (!res.ok) {
    throw new ApiError(body?.message || `API ${res.status} ${url}`, {
      status: res.status,
      code:   body?.error || 'UNKNOWN',
      body,
    });
  }
  return body;
}

// ── /api/* helpers (sim/risk/analytics/portfolio — verbatim path contract) ───

export function apiGet(path, { signal } = {}) {
  return _request(`${BASE}${path}`, { signal, headers: _authHeaders() });
}

export function apiPost(path, payload) {
  return _request(`${BASE}${path}`, {
    method: 'POST',
    headers: _authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
}

export function apiPut(path, payload) {
  return _request(`${BASE}${path}`, {
    method: 'PUT',
    headers: _authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
}

export function apiDelete(path) {
  return _request(`${BASE}${path}`, { method: 'DELETE', headers: _authHeaders() });
}

// ── ROOT-mounted helpers (08-10 /dev/*, 08-06 /risk/* — NOT under /api) ───────

/** GET against the NestJS ROOT (e.g. `/dev/roster`, `/risk/:userId`). */
export function apiGetRoot(path, { signal } = {}) {
  return _request(`${ROOT}${path}`, { signal, headers: _authHeaders() });
}

/** POST against the NestJS ROOT. */
export function apiPostRoot(path, payload) {
  return _request(`${ROOT}${path}`, {
    method: 'POST',
    headers: _authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
}

/** Absolute URL for a ROOT path — used by EventSource/fetch-stream consumers. */
export function rootUrl(path) {
  return `${ROOT}${path}`;
}

export { ApiError };
