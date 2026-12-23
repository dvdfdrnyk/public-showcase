// 08-11 dev/ops monitor — cross-portfolio enumeration + per-user verdict reads.
//
// The monitor's PortfolioOverview (D-12) enumerates the seeded demo portfolios
// via the 08-10 roster endpoint and, per user, reads the latest engine verdict
// via the 08-06 read endpoint (devops scope sees all users). Both live at the
// NestJS ROOT (NOT under /api), so they use apiGetRoot. The devops bearer header
// (08-03) is attached by client.js.
//
//   GET /dev/roster            → [{ userId, role, state, label, connectionStatus }]
//   GET /risk/:userId          → RiskAssessment { aprTier, aprBps,
//                                  creditLimitRecommendation, reasonCodes,
//                                  ltv, computedAt, inputs, userId }  (404 if none)
//   GET /risk/stream  (SSE)    → { userId } push events (devops sees all)
//
// Reason codes (D-14) are surfaced ONLY in this devops monitor, never in the
// cardholder app (08-08 strips them). The role boundary is enforced server-side.

import { apiGetRoot, rootUrl, getBearerToken } from './client.js';

/**
 * Header-authenticated SSE reader. The browser's native EventSource cannot set
 * an Authorization header, but the API's BearerAuthGuard ONLY reads
 * `Authorization: Bearer` (no ?token= query fallback — T-08-23). So we open the
 * stream with `fetch` + a ReadableStream parser instead, putting the devops
 * bearer in the HEADER (the real server-side @Roles boundary). No new
 * dependency — minimal inline `data:`-line parser sufficient for the 08-06
 * `{userId}` JSON frames. Returns a `{ close }` handle.
 *
 * @param {string} path  e.g. '/risk/stream'
 * @param {{ onMessage?: (data:any)=>void, onError?: (err:any)=>void, onOpen?: ()=>void }} handlers
 * @returns {{ close: () => void }}
 */
function openHeaderSse(path, { onMessage, onError, onOpen } = {}) {
  const controller = new AbortController();
  const token = getBearerToken();
  (async () => {
    try {
      const res = await fetch(rootUrl(path), {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        onError?.(new Error(`stream ${res.status}`));
        return;
      }
      onOpen?.();
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      // Parse SSE frames: events separated by a blank line; we only need the
      // `data:` payload lines (named events still carry their data on data:).
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let sep;
        while ((sep = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          const dataLines = frame
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trimStart());
          if (dataLines.length === 0) continue;
          const raw = dataLines.join('\n');
          try {
            onMessage?.(JSON.parse(raw));
          } catch {
            onMessage?.(raw);
          }
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError') onError?.(err);
    }
  })();
  return { close: () => controller.abort() };
}

/**
 * Enumerate the seeded demo portfolios (08-10 roster).
 *
 * @param {{signal?: AbortSignal}} [opts]
 * @returns {Promise<Array<{userId: string, role: string, state: string, label: string, connectionStatus: 'connected'|'unconnected'}>>}
 */
export function fetchRoster(opts = {}) {
  return apiGetRoot('/dev/roster', opts);
}

/**
 * Read the latest engine verdict for one user (08-06, devops all-scope).
 * Returns null on 404 (no snapshot yet — e.g. unconnected user).
 *
 * @param {string} userId
 * @param {{signal?: AbortSignal}} [opts]
 * @returns {Promise<object|null>} RiskAssessment or null
 */
export async function fetchVerdict(userId, opts = {}) {
  try {
    return await apiGetRoot(`/risk/${encodeURIComponent(userId)}`, opts);
  } catch (err) {
    if (err?.status === 404) return null;
    throw err;
  }
}

/**
 * Enumerate the roster and read each user's verdict in parallel. Verdict-read
 * failures (other than 404) are captured per-row so one bad read doesn't sink
 * the whole overview.
 *
 * @param {{signal?: AbortSignal}} [opts]
 * @returns {Promise<Array<{
 *   userId: string, role: string, state: string, label: string,
 *   connectionStatus: string, verdict: object|null, error: string|null
 * }>>}
 */
export async function fetchPortfolioOverview(opts = {}) {
  const roster = await fetchRoster(opts);
  return Promise.all(
    roster.map(async (row) => {
      try {
        const verdict = await fetchVerdict(row.userId, opts);
        return { ...row, verdict, error: null };
      } catch (err) {
        return { ...row, verdict: null, error: err?.message || 'verdict read failed' };
      }
    }),
  );
}

/**
 * Open the devops risk-event SSE stream (08-06 GET /risk/stream) with the
 * devops bearer in the Authorization HEADER (devops sees all users' events).
 * Each frame is a `{ userId }` push — the monitor refreshes that user's verdict
 * + appends an activity-feed row. Failures surface via `onError` (the activity
 * feed shows "stream unavailable") without crashing the monitor.
 *
 * @param {{ onMessage?: (data:any)=>void, onError?: (err:any)=>void, onOpen?: ()=>void }} handlers
 * @returns {{ close: () => void }}
 */
export function openRiskStream(handlers) {
  return openHeaderSse('/risk/stream', handlers);
}
