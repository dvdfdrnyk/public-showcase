// Chart Stage 2 (S2-6): account-keyed live-sim lifecycle helpers.
//
// These are the "quick sim from real holdings" path: they target the ROOT-mounted
// dev endpoints on the NestJS service (apps/api), which key a sim SESSION to the
// account's userId (Chart Stage 2 S2-1/S2-4) and seed it from that account's REAL
// portfolio. Chart Stage 3 removed the per-account day-advancement toggle that
// used to drive start/stop/speed from the UI; the monitor now drives sims through
// the rich engine panel + the Adopt+Attach helpers (attachLiveSim / detach, below).
// start/stop/speed remain a valid, tested programmatic surface for those endpoints:
//
//   POST /dev/sim-live/start  { userId, speed } → { userId, sessionId, speed, positions, startEquityMV, ... }
//   POST /dev/sim-live/stop   { userId }        → { userId, stopped }
//   POST /dev/sim-live/speed  { userId, speed } → { userId, changed, speed }
//
// These are account-scoped (NOT the monitor's bootstrap sim session), so there's
// no `/api/sim/:id` id and no `withRecovery` (the 410 SESSION_GONE recovery dance
// is session-id-bound and doesn't apply). Dev-gated + @Public on the backend.

import { apiPostRoot } from './client.js';
import { useStore } from '../../store/index.js';

/** Start (or restart) a live sim for `userId`'s real portfolio at `speed`. */
export function startLiveSim(userId, speed) {
  return apiPostRoot('/dev/sim-live/start', { userId, speed });
}

/** Stop + forget the live sim for `userId` (Real-time mode). */
export function stopLiveSim(userId) {
  return apiPostRoot('/dev/sim-live/stop', { userId });
}

/** Mid-run speed change for `userId`'s live sim (driver reschedule, no restart). */
export function setLiveSimSpeed(userId, speed) {
  return apiPostRoot('/dev/sim-live/speed', { userId, speed });
}

// ── Chart Stage 3 (S3-1/S3-4): Adopt + Attach ───────────────────────────────
//
// The rich engine panel owns the sim session via /api/sim/*; these bind/unbind
// that session to a cardholder account so its per-day verdicts broadcast to the
// cardholder's live stream. attach/detach do NOT touch the session lifecycle.

/** Bind the rich session to `userId`'s cardholder broadcast. */
export function attachLiveSim(userId, sessionId) {
  return apiPostRoot('/dev/sim-live/attach', { userId, sessionId });
}

/** Unbind `userId`'s cardholder broadcast (session keeps running; panel owns it). */
export function detachLiveSim(userId) {
  return apiPostRoot('/dev/sim-live/detach', { userId });
}

/**
 * After a RUN, attach the just-started session to the imported account
 * (ui.selectedAccountUserId), if any — so the operator's rich-driven sim streams
 * to that cardholder. No-op when no account is the sim source. Swallows errors:
 * the rich session still runs, only the cardholder broadcast is affected.
 */
export async function attachSelectedAccount() {
  const { ui, sessionId } = useStore.getState();
  const userId = ui?.selectedAccountUserId;
  if (!userId || !sessionId) return;
  try {
    await attachLiveSim(userId, sessionId);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[risk-engine] live-sim attach failed:', err);
  }
}

/**
 * Detach the imported account's cardholder broadcast (if any) so the cardholder
 * app stops showing the live forward region. Called on RESET / NEW SIM. We do
 * NOT clear `ui.selectedAccountUserId` here: after a RESET the account's
 * portfolio stays loaded and remains the sim source, so a subsequent RUN
 * re-attaches and resumes streaming. NEW SIM reloads the page, which resets the
 * store (clearing the marker) on its own.
 */
export async function detachSelectedAccount() {
  const userId = useStore.getState().ui?.selectedAccountUserId;
  if (!userId) return;
  try {
    await detachLiveSim(userId);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[risk-engine] live-sim detach failed:', err);
  }
}
