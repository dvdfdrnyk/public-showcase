/**
 * Typed fetch client for the Standard B2B developer-dashboard backend
 * (/subscriber/*). Plan 13.
 *
 * The dashboard carries a SUBSCRIBER SESSION — a SIGNED session TOKEN (CR-04, not
 * the bare account id) in the `X-Subscriber-Session` header, NOT a B2B `sk_*` key.
 * The human-subscriber path is a separate auth from the machine API keys
 * (T-09-49). The token is handed out per account by GET /dev/roster and held in
 * module state, set at sign-in (SubscriberAuth).
 */

import type {
  ApiKeyView,
  CostBreakdownView,
  MintedKey,
  ReportView,
  ReportDetail,
  RosterRow,
  TierInfo,
  Tier,
  UsageCallView,
  AccessGroupView,
} from './types';

export const SUBSCRIBER_SESSION_HEADER = 'X-Subscriber-Session';

/**
 * Persist the signed session token to sessionStorage so a page refresh keeps the
 * subscriber signed in (survives reload within the tab, clears on tab close — a
 * sensible posture for a short-lived HMAC token; F-1, Phase-09 manual-verify sweep).
 */
const SESSION_STORAGE_KEY = 'standard.subscriber.session';

function readStoredSession(): string | null {
  try {
    return sessionStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null; // sessionStorage unavailable (private mode / non-browser) — in-memory only
  }
}

let session: string | null = readStoredSession();

/** Set (or clear) the active subscriber session — the signed session TOKEN (CR-04). */
export function setSession(sessionToken: string | null): void {
  session = sessionToken;
  try {
    if (sessionToken) sessionStorage.setItem(SESSION_STORAGE_KEY, sessionToken);
    else sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    /* sessionStorage unavailable — fall back to in-memory session only */
  }
}

export function getSession(): string | null {
  return session;
}

/**
 * Global 401 handler (F-12). The app registers a callback that drops the session
 * and redirects to /login, so an expired/lost session (e.g. after a backend
 * restart) bounces to the sign-in route instead of stranding the user on a
 * "not authenticated" shell.
 */
let onUnauthorized: (() => void) | null = null;
export function setOnUnauthorized(cb: (() => void) | null): void {
  onUnauthorized = cb;
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', ...extra };
  if (session) h[SUBSCRIBER_SESSION_HEADER] = session;
  return h;
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    if (res.status === 401) {
      // Session is gone/invalid — clear it and let the app redirect to /login (F-12).
      session = null;
      try {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        /* sessionStorage unavailable — in-memory session already cleared */
      }
      onUnauthorized?.();
    }
    const message =
      (body && (body.message || body.error)) || `request failed (${res.status})`;
    throw new ApiError(res.status, Array.isArray(message) ? message.join(', ') : String(message));
  }
  return body as T;
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface SubscriberApi {
  /** Demo sign-in roster (the seeded subscriber accounts; no self-registration). */
  roster(): Promise<RosterRow[]>;

  listKeys(): Promise<ApiKeyView[]>;
  generateKey(opts?: { env?: 'sandbox' | 'live'; outputTier?: Tier; rateTier?: Tier }): Promise<MintedKey>;
  rotateKey(id: string): Promise<MintedKey>;
  revokeKey(id: string): Promise<void>;
  /** Hard-delete a revoked key (F-2 cleanup) — permanent removal from the list. */
  deleteKey(id: string): Promise<void>;
  disableKey(id: string): Promise<void>;
  reactivateKey(id: string): Promise<void>;
  /** Drag-to-activate: promote a grayed key (bumps the oldest active out). */
  setActiveSet(promote: string): Promise<ApiKeyView[]>;

  getTier(): Promise<TierInfo>;
  setTier(tier: Tier): Promise<TierInfo>;

  getUsage(): Promise<CostBreakdownView>;
  /** Per-call SIMULATED usage history, newest-first (F-8). */
  getUsageHistory(): Promise<UsageCallView[]>;
  listReports(): Promise<ReportView[]>;
  /** Full report body for the detail JSON view (F-9); subject_ref masked server-side. */
  getReport(id: string): Promise<ReportDetail>;
  /** Remove a report from the list (F-10) — account-scoped; audit row retained. */
  deleteReport(id: string): Promise<void>;
  listAccessGroups(): Promise<AccessGroupView[]>;
}

/** The real client against the proxied backend (vite dev proxy -> :3000). */
export const api: SubscriberApi = {
  roster: () => fetch('/dev/roster', { headers: headers() }).then((r) => handle<RosterRow[]>(r)),

  listKeys: () => fetch('/subscriber/keys', { headers: headers() }).then((r) => handle<ApiKeyView[]>(r)),

  generateKey: (opts = {}) =>
    fetch('/subscriber/keys', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(opts),
    }).then((r) => handle<MintedKey>(r)),

  rotateKey: (id) =>
    fetch(`/subscriber/keys/${encodeURIComponent(id)}/rotate`, {
      method: 'POST',
      headers: headers(),
    }).then((r) => handle<MintedKey>(r)),

  revokeKey: (id) =>
    fetch(`/subscriber/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: headers(),
    }).then((r) => handle<void>(r)),

  deleteKey: (id) =>
    fetch(`/subscriber/keys/${encodeURIComponent(id)}/permanent`, {
      method: 'DELETE',
      headers: headers(),
    }).then((r) => handle<void>(r)),

  disableKey: (id) =>
    fetch(`/subscriber/keys/${encodeURIComponent(id)}/disable`, {
      method: 'POST',
      headers: headers(),
    }).then((r) => handle<void>(r)),

  reactivateKey: (id) =>
    fetch(`/subscriber/keys/${encodeURIComponent(id)}/reactivate`, {
      method: 'POST',
      headers: headers(),
    }).then((r) => handle<void>(r)),

  setActiveSet: (promote) =>
    fetch('/subscriber/keys/active-set', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ promote }),
    }).then((r) => handle<ApiKeyView[]>(r)),

  getTier: () => fetch('/subscriber/tier', { headers: headers() }).then((r) => handle<TierInfo>(r)),

  setTier: (tier) =>
    fetch('/subscriber/tier', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ tier }),
    }).then((r) => handle<TierInfo>(r)),

  getUsage: () => fetch('/subscriber/usage', { headers: headers() }).then((r) => handle<CostBreakdownView>(r)),

  getUsageHistory: () =>
    fetch('/subscriber/usage/history', { headers: headers() }).then((r) => handle<UsageCallView[]>(r)),

  listReports: () => fetch('/subscriber/reports', { headers: headers() }).then((r) => handle<ReportView[]>(r)),

  getReport: (id) =>
    fetch(`/subscriber/reports/${encodeURIComponent(id)}`, { headers: headers() }).then((r) =>
      handle<ReportDetail>(r),
    ),

  deleteReport: (id) =>
    fetch(`/subscriber/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: headers(),
    }).then((r) => handle<void>(r)),

  listAccessGroups: () =>
    fetch('/subscriber/access-groups', { headers: headers() }).then((r) => handle<AccessGroupView[]>(r)),
};
