/**
 * Phase 17 PC-03 notification-poll lib-gate.
 *
 * **Endpoint:** `GET /notifications` (CONTEXT Area #3). Polled per active
 * user on inbox page-view at the cadence the response advertises via
 * `x-poll-interval`.
 *
 * **If-Modified-Since 304 short-circuit (rate-limit mitigation):** we persist
 * the response `last-modified` header to an `InboxCache` row keyed by
 * `notifications:account:<account_id>`. On the next poll we send that value
 * as the `if-modified-since` request header. GitHub returns 304 when nothing
 * changed — and a 304 does NOT count against the rate-limit budget. On 304 we
 * return the cached items without re-fetching, marked `source: 'cache_304'`.
 *
 * Octokit normalizes 304 in two possible ways depending on version: as a
 * thrown error with `status === 304` OR as a successful response with
 * `status === 304`. We handle BOTH.
 *
 * **withFreshToken wrap (LM8):** the Octokit construction is inside
 * `withFreshToken`; the grep audit finds zero bare Octokit constructors.
 */

import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import { encryptToken } from '@/lib/encryption';
import { withFreshToken } from '@/lib/github-app';
import { makeGitHubClient } from '@/lib/github/client';
import InboxCache from '@/models/InboxCache';
import type { AccountDocument } from '@/models/Account';

/** TTL for the notifications cache row (5 min). */
const TTL_SECONDS = 300;
/** Fallback poll cadence when GitHub omits x-poll-interval. */
const DEFAULT_POLL_INTERVAL_SECONDS = 60;

export interface PollNotificationsResult {
  source: 'cache_304' | 'fresh';
  items: unknown[];
  poll_interval_seconds: number;
  last_modified: string | null;
}

function is304(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status: number }).status === 304;
  }
  return false;
}

/**
 * GitHub App user-to-server tokens cannot read `GET /notifications` (no
 * `notifications` scope) — GitHub answers 403. That is a permanent property of
 * the current auth model, NOT a transient failure, so we degrade gracefully to
 * an empty result instead of surfacing a 500. (A proper notifications source is
 * a v2.2 item — see todo.) A 401 (token-refresh failure) is deliberately NOT
 * caught here so the route can still map it to `session_expired`.
 */
function isScopeForbidden(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status: number }).status === 403;
  }
  return false;
}

/** Benign "no notifications available" result — never errors the caller. */
function emptyResult(): PollNotificationsResult {
  return {
    source: 'fresh',
    items: [],
    poll_interval_seconds: DEFAULT_POLL_INTERVAL_SECONDS,
    last_modified: null,
  };
}

/**
 * Poll the authenticated user's GitHub notifications, using a persisted
 * `last-modified` for the conditional 304 short-circuit.
 *
 * Returns `{ source: 'cache_304' }` (cached items, no rate-limit cost) when
 * GitHub responds 304, else `{ source: 'fresh' }` with the new items + a
 * refreshed cache row.
 */
export async function pollNotifications(
  account: AccountDocument,
): Promise<PollNotificationsResult> {
  await connectDB();
  const account_id = (account as unknown as { _id: mongoose.Types.ObjectId })._id;
  const cache_key = `notifications:account:${String(account_id)}`;

  const cached = await InboxCache.findOne({ cache_key }).lean();
  const cachedLastModified =
    (cached as { last_modified?: string } | null)?.last_modified ?? null;
  const cachedPayload =
    (cached as { payload?: { items?: unknown[]; poll_interval_seconds?: number } } | null)
      ?.payload ?? null;

  try {
    const res = await withFreshToken(account, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      const headers: Record<string, string> = cachedLastModified
        ? { 'if-modified-since': cachedLastModified }
        : {};
      return octokit.request('GET /notifications', { headers });
    });

    // Defensive: some Octokit versions surface 304 as status rather than throw.
    if ((res.status as number) === 304 && cachedPayload) {
      return {
        source: 'cache_304',
        items: cachedPayload.items ?? [],
        poll_interval_seconds:
          cachedPayload.poll_interval_seconds ?? DEFAULT_POLL_INTERVAL_SECONDS,
        last_modified: cachedLastModified,
      };
    }

    // 200 path — parse + persist.
    const items = (res.data ?? []) as unknown[];
    const headers = res.headers as Record<string, string | undefined>;
    const last_modified = headers['last-modified'] ?? null;
    const poll_interval_seconds = Number(
      headers['x-poll-interval'] ?? DEFAULT_POLL_INTERVAL_SECONDS,
    );

    const now = Date.now();
    await InboxCache.findOneAndUpdate(
      { cache_key },
      {
        $set: {
          cache_key,
          kind: 'notifications' as const,
          account_id,
          payload: { items, poll_interval_seconds },
          last_modified: last_modified ?? undefined,
          fetched_at: new Date(now),
          expires_at: new Date(now + TTL_SECONDS * 1000),
        },
      },
      { upsert: true },
    );

    return { source: 'fresh', items, poll_interval_seconds, last_modified };
  } catch (err) {
    // 304 thrown (older Octokit) — serve cached items without rate-limit cost.
    if (is304(err) && cachedPayload) {
      return {
        source: 'cache_304',
        items: cachedPayload.items ?? [],
        poll_interval_seconds:
          cachedPayload.poll_interval_seconds ?? DEFAULT_POLL_INTERVAL_SECONDS,
        last_modified: cachedLastModified,
      };
    }
    // GitHub App user token lacks the notifications scope (403) — degrade to
    // an empty result rather than 500ing the poll route on every page view.
    if (isScopeForbidden(err)) {
      return emptyResult();
    }
    throw err;
  }
}
