// Live-API configuration for the standard-card cardholder app (Phase 08-08).
//
// SAMPLE MODE (this portfolio copy's default, see appMode.ts): no token is ever
// set, so every data hook stays idle and the app makes no API calls. A token
// left in localStorage by an earlier live-mode session is ignored.
//
// The app was a pure mock until this phase; this module is the single seam
// where the real Risk-Engine/Plaid API base URL + the demo bearer token live.
//
// Auth model (08-03): the API authenticates every request with
// `Authorization: Bearer <cardholder-token>`; tokens are minted from the
// server's `DEMO_BEARER_TOKENS` env JSON. For the demo the app holds ONE
// cardholder token at a time.
//
// DEMO ACCOUNT SWITCHER (added post-08-11): instead of editing `.env.local` +
// restarting to change which seeded user the app acts as, the active account is
// persisted to `localStorage` (the demo "login" picker writes it; sign-out
// clears it). The active account is read from `localStorage` FIRST, falling back
// to the build-time env. A full page reload after `setActiveAccount` /
// `clearActiveAccount` is the simplest way to make every data hook + the SSE
// stream + the linked-accounts context refetch under the new token cleanly
// (mirrors how the data-source toggle already uses localStorage).
//
// Security (T-08-23): the bearer NEVER rides a URL query param — it is always
// sent in the Authorization request header (REST fetches + the SSE hook use
// `@microsoft/fetch-event-source` precisely because the native browser
// `EventSource` cannot set headers).

import { SAMPLE_DATA } from "@/lib/appMode";

const FALLBACK_API_BASE = "http://localhost:8080";

/** localStorage keys for the demo account-switcher selection. */
const LS_TOKEN_KEY = "standard.demo.bearerToken";
const LS_USER_KEY = "standard.demo.userId";

/** API base URL, env-overridable. No trailing slash. */
export const API_BASE: string = (
  (import.meta.env.VITE_API_BASE as string | undefined) ?? FALLBACK_API_BASE
).replace(/\/$/, "");

function lsGet(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

// The active cardholder bearer token. Precedence: localStorage (demo picker
// selection) → build-time env. `setBearerToken` lets the demo swap which seeded
// roster user the app is acting as without a rebuild.
let activeBearerToken: string | null = SAMPLE_DATA
  ? null
  : lsGet(LS_TOKEN_KEY) ??
    (import.meta.env.VITE_DEMO_BEARER_TOKEN as string | undefined) ??
    null;

/** Returns the active cardholder bearer token (null if none set). */
export function getBearerToken(): string | null {
  return activeBearerToken;
}

/** Swap the active cardholder token at runtime (demo sign-in-as). */
export function setBearerToken(token: string | null): void {
  if (SAMPLE_DATA) return;
  activeBearerToken = token;
}

/** Build the Authorization header object (empty if no token). */
export function authHeader(): Record<string, string> {
  return activeBearerToken ? { Authorization: `Bearer ${activeBearerToken}` } : {};
}

/** The authenticated principal's own userId. */
let activeUserId: string | null = SAMPLE_DATA
  ? null
  : lsGet(LS_USER_KEY) ??
    (import.meta.env.VITE_DEMO_USER_ID as string | undefined) ??
    null;

export function getUserId(): string | null {
  return activeUserId;
}

export function setUserId(userId: string | null): void {
  activeUserId = userId;
}

// ── DEMO account switcher (persisted) ────────────────────────────────────

/**
 * Persist + activate a demo account selection. Writes to localStorage so a
 * subsequent full reload boots the app already authenticated as this user.
 * Callers should reload (e.g. `window.location.assign("/dashboard")`) right
 * after so React Query, the linked-accounts context, and the verdict SSE all
 * refetch under the new token.
 */
export function setActiveAccount(token: string, userId: string): void {
  if (SAMPLE_DATA) return;
  activeBearerToken = token;
  activeUserId = userId;
  try {
    window.localStorage.setItem(LS_TOKEN_KEY, token);
    window.localStorage.setItem(LS_USER_KEY, userId);
  } catch {
    // non-fatal: in-memory selection still applies for this session.
  }
}

/** Clear the persisted demo account (sign-out). */
export function clearActiveAccount(): void {
  activeBearerToken = null;
  activeUserId = null;
  try {
    window.localStorage.removeItem(LS_TOKEN_KEY);
    window.localStorage.removeItem(LS_USER_KEY);
  } catch {
    // non-fatal.
  }
}

/** Whether a demo account is currently selected (persisted). */
export function hasActiveAccount(): boolean {
  return lsGet(LS_TOKEN_KEY) != null;
}
