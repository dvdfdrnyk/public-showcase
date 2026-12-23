// Replaces Beta 6 _fetchRFR() (line 3253) — risk-free rate via ^IRX
// (13-week T-bill).

import { apiGet, ApiError } from './client.js';
import { useStore } from '../../store/index.js';

/** @returns {Promise<{rate:number, asOf:string}>} */
export function fetchRiskFreeRate() {
  return apiGet('/rfr');
}

/**
 * Fire-and-forget RFR fetch + dispatch to params.rfr. Failures are silent
 * — params.rfr keeps its current value (default 5%). Called from
 * lifecycle.startSim so the rate is fresh for performance metrics.
 */
export function refreshRiskFreeRate() {
  fetchRiskFreeRate()
    .then(({ rate }) => {
      const r = Number(rate);
      if (Number.isFinite(r)) useStore.getState().setRfr(r);
    })
    .catch((err) => {
      if (err instanceof ApiError) {
        console.warn('[rfr] fetch failed:', err.code, err.message);
      } else {
        console.warn('[rfr] fetch failed:', err);
      }
    });
}
