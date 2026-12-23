// Live-API configuration for the SUS broker frontend (Plan 10-08).
//
// The single seam where the real NestJS API base URL + the broker's JWT live.
// Reimplemented from the standard-card apiConfig analog (D-04) for the SUS
// email+password -> JWT model (the API's AuthService.login mints the token).
//
// AUTH MODEL (10-04): the API authenticates every request with
// `Authorization: Bearer <jwt>`. The token is obtained from POST /auth/login and
// persisted to localStorage so a reload boots already authenticated.
//
// SECURITY (T-10-39): the bearer NEVER rides a URL query param — it is ALWAYS sent
// in the Authorization request header. The SSE hook (useDealStream) uses
// @microsoft/fetch-event-source precisely because the native browser EventSource
// cannot set headers; a `?token=` would leak the bearer into server/proxy access
// logs and referrers.

const FALLBACK_API_BASE = "http://localhost:3000";

/** localStorage key for the broker JWT. */
const LS_TOKEN_KEY = "sus.auth.token";

/** API base URL, env-overridable. No trailing slash. */
export const API_BASE: string = (
  (import.meta.env.VITE_SUS_API_BASE as string | undefined) ?? FALLBACK_API_BASE
).replace(/\/$/, "");

function lsGet(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

// The active broker JWT. Precedence: localStorage (a prior sign-in) -> build-time
// env (VITE_SUS_DEMO_TOKEN, dev convenience) -> null.
let activeToken: string | null =
  lsGet(LS_TOKEN_KEY) ??
  (import.meta.env.VITE_SUS_DEMO_TOKEN as string | undefined) ??
  null;

/** Returns the active broker JWT (null if not signed in). */
export function getToken(): string | null {
  return activeToken;
}

/**
 * Build the Authorization header object (empty when not signed in). The token is
 * ALWAYS in this header, NEVER a URL query param (T-10-39). REST fetches and the
 * SSE hook both spread this.
 */
export function authHeader(): Record<string, string> {
  return activeToken ? { Authorization: `Bearer ${activeToken}` } : {};
}

/**
 * Persist + activate a broker JWT (after POST /auth/login). Writes to localStorage
 * so a subsequent full reload boots already authenticated. Callers should reload
 * (or invalidate the React Query cache) right after so every data hook + the SSE
 * stream refetch under the new token.
 */
export function setToken(token: string): void {
  activeToken = token;
  try {
    window.localStorage.setItem(LS_TOKEN_KEY, token);
  } catch {
    // non-fatal: in-memory token still applies for this session.
  }
}

/** Clear the persisted broker JWT (sign-out). */
export function clearToken(): void {
  activeToken = null;
  try {
    window.localStorage.removeItem(LS_TOKEN_KEY);
  } catch {
    // non-fatal.
  }
}

/**
 * Handle a 401 from an authed request: drop the now-invalid token and bounce to the
 * sign-in screen. The route guard only checks token PRESENCE, so a stale-but-present
 * token (the JWT secret was rotated, or the DB was reseeded so the embedded user/org
 * no longer exists) would otherwise leave the app shell rendered over failing data
 * calls. This degrades that to a clean /login. A hard redirect (not SPA navigation)
 * is deliberate: it tears down every React Query cache + the SSE stream under the
 * cleared token. Guarded so it never fires from /login itself (the login exchange's
 * own 401 is excluded by the caller) and concurrent 401s don't stack redirects.
 */
export function handleUnauthorized(): void {
  clearToken();
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.assign("/login");
  }
}

/** Whether a broker JWT is currently set (signed in). */
export function hasAuth(): boolean {
  return Boolean(activeToken);
}
