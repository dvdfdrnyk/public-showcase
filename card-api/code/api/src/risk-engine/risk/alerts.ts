// Risk alert checks — VaR/ES breaches per tick + concentration & volatility
// tier transitions at day close + risk-log user-action helpers.
//
// 1:1 port of the store-coupled `4. Code/risk-engine/backend/src/risk/alerts.js`
// (Beta-6 lines 7517-7578 checkVaRAlerts, 6506-6578 checkConcVolAlerts,
// 3782-3798 _logRiskAlert, 3853-3858 markRiskLogEntryAddressed). These are
// store-coupled orchestrators — no pure-compute analog exists in the lifted
// compute/ layer, so they port here alongside the listeners.
//
// Hardcoded normal-distribution constants (Z99, PHI99) carry verbatim per the
// no-jstat discipline. `sim.alertPopupOpen` / `sim.currentTriggers` are
// frontend-only fields, EXCLUDED from backend session state — the listener
// writes only `sim.alertFlags`, `sim.alertedToday`, and `sim.riskLog`.

import { current } from 'immer';
import type { SessionStore, RecordEvent } from '../sessionstore/contract';

// ── NORMAL CONSTANTS (mirrored from compute/var.ts) ──────────────────────
const Z99 = 2.3263478740408408;
const PHI99 = 0.026652102607426108;
const ES99_FACTOR = PHI99 / 0.01; // ≈ 2.6652
const SQRT_252 = Math.sqrt(252);

// ── VAR ALERTS (every tick) ──────────────────────────────────────────────

/**
 * Per-tick check for return breaches. Mutates `sim.alertFlags`,
 * `sim.alertedToday`, and appends one entry to `sim.riskLog` per *new* crossing
 * (10.1 daily cooldown). Beta 6 line 7525.
 */
export function checkVaRAlerts(store: SessionStore, sessionId: string, mv: number): void {
  store.withSession(sessionId, (draft) => {
    const { sim, positions, cache } = draft;
    if (!sim.running || positions.length === 0) return;

    const prevFlags = sim.alertFlags || {};
    const newFlags: Record<string, string | null> = {};
    const crossings: any[] = [];
    const newAlertedKeys: string[] = [];

    const dayLbl = `Wk${sim.week}·D${sim.dayInWeek}`;

    // Per-position breach check.
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      const openPx = sim.openPrices[i];
      const curPx = sim.prices[i];
      const ret = openPx > 0 ? (curPx - openPx) / openPx : 0;
      const absRet = Math.abs(ret);
      const yelThr = (Z99 * p.vol) / SQRT_252;
      const redThr = (ES99_FACTOR * p.vol) / SQRT_252;

      const level = absRet >= redThr ? 'red' : absRet >= yelThr ? 'yellow' : null;
      newFlags[p._id] = level;

      // Fire only on a *new* crossing AND not already alerted at this level today.
      const todayKey = `${p._id}_${level}`;
      if (level && !prevFlags[p._id] && !sim.alertedToday[todayKey]) {
        crossings.push({
          type: 'position',
          ticker: p.ticker,
          posId: p._id,
          ret,
          absRet,
          redThr,
          yelThr,
          level,
        });
        newAlertedKeys.push(todayKey);
      }
    }

    // Portfolio-level check (requires cached parametric VaR fraction).
    if (cache.pVar99pct != null) {
      const portRet = sim.openMV > 0 ? (mv - sim.openMV) / sim.openMV : 0;
      const absPort = Math.abs(portRet);
      const portYel = cache.pVar99pct; // VaR99
      const portRed = (PHI99 / 0.01 / Z99) * cache.pVar99pct; // ES99 / Z99 → ES factor
      const portLevel = absPort >= portRed ? 'red' : absPort >= portYel ? 'yellow' : null;
      newFlags['_portfolio'] = portLevel;

      const portKey = `_portfolio_${portLevel}`;
      if (portLevel && !prevFlags['_portfolio'] && !sim.alertedToday[portKey]) {
        crossings.push({
          type: 'portfolio',
          ret: portRet,
          absRet: absPort,
          redThr: portRed,
          yelThr: portYel,
          level: portLevel,
        });
        newAlertedKeys.push(portKey);
      }
    }

    // Apply state changes in-draft.
    sim.alertFlags = newFlags;
    for (const k of newAlertedKeys) sim.alertedToday[k] = true;
    for (const c of crossings) {
      sim.riskLog.unshift(buildVarAlertEntry(c, dayLbl));
    }
    // Frontend `if (!state.sim.alertPopupOpen) state.sim.alertPopupOpen = true`
    // — skipped, alertPopupOpen is a frontend-only UI field.
  });
}

function buildVarAlertEntry(crossing: any, dayLbl: string): any {
  const { type, ticker, ret, absRet, redThr, yelThr, level } = crossing;
  const sign = ret >= 0 ? '+' : '−';
  const retPct = (absRet * 100).toFixed(2);
  const thr = ((level === 'red' ? redThr : yelThr) * 100).toFixed(2);
  const label = type === 'position' ? ticker || 'Position' : 'Portfolio';
  const thrLbl = level === 'red' ? 'ES 99%' : 'VaR 99%';
  const trigger =
    type === 'position'
      ? `${label} intraday return ${sign}${retPct}% breached ${thrLbl} threshold ±${thr}%`
      : `Portfolio intraday return ${sign}${retPct}% breached ${thrLbl} threshold ±${thr}%`;
  return {
    id: `alert_${Date.now()}_${Math.random()}`,
    day: dayLbl,
    type,
    ticker: label,
    level,
    trigger,
    addressed: null,
  };
}

// ── CONCENTRATION + VOLATILITY TIER ALERTS (day boundary) ────────────────

const CONC_TIERS = [0.2, 0.25, 0.3]; // Beta 6 line 6525 — tier 1/2/3 thresholds
const CONC_LABELS = [20, 25, 30];

const VOL_TIERS = [0.15, 0.25, 0.35, 0.5]; // Beta 6 line 6552 — tier 1..4 thresholds
const VOL_LABELS = ['<15%', '15-25%', '25-35%', '35-50%', '>50%'];

const concTierForWeight = (w: number): number =>
  w > CONC_TIERS[2] ? 3 : w > CONC_TIERS[1] ? 2 : w > CONC_TIERS[0] ? 1 : 0;

const volTierForVol = (v: number): number =>
  v >= VOL_TIERS[3] ? 4 : v >= VOL_TIERS[2] ? 3 : v >= VOL_TIERS[1] ? 2 : v >= VOL_TIERS[0] ? 1 : 0;

/**
 * Day-boundary check: for each position, recompute the concentration tier (by
 * current weight) and volatility tier (by blendedVol). Push a riskLog entry
 * when a tier transition occurs and the (key, day) pair hasn't been alerted yet
 * today. Beta 6 line 6507 (_checkConcVolAlerts).
 */
export function checkConcVolAlerts(store: SessionStore, sessionId: string, dayLbl: string): void {
  store.withSession(sessionId, (draft) => {
    const { sim, positions } = draft;
    if (!positions.length) return;

    // Total equity MV at the close (use current sim.prices).
    let totalEquityMV = 0;
    for (let i = 0; i < positions.length; i++) {
      totalEquityMV += sim.prices[i] * positions[i].shares;
    }
    if (totalEquityMV <= 0) return;

    // Ensure tier arrays line up with positions (mid-sim adds/removes).
    if (!sim.concTier || sim.concTier.length !== positions.length) {
      sim.concTier = positions.map(() => null);
    }
    if (!sim.volTier || sim.volTier.length !== positions.length) {
      sim.volTier = positions.map(() => null);
    }

    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const weight = (sim.prices[i] * pos.shares) / totalEquityMV;
      const nextC = concTierForWeight(weight);
      const bv = pos.blendedVol ?? pos.vol ?? 0;
      const nextV = volTierForVol(bv);

      // Concentration transition.
      const prevC = sim.concTier[i];
      sim.concTier[i] = nextC;
      if (prevC !== null && nextC !== prevC) {
        const key = `conc_${pos._id}_${nextC}`;
        if (!sim.alertedToday[key]) {
          sim.alertedToday[key] = true;
          const isBreach = nextC > prevC;
          const thr = nextC >= 1 ? CONC_LABELS[Math.min(nextC, 3) - 1] : null;
          const prevThr = prevC >= 1 ? CONC_LABELS[Math.min(prevC, 3) - 1] : null;
          sim.riskLog.unshift({
            id: `conc_${Date.now()}_${Math.random()}`,
            day: dayLbl,
            type: 'Concentration',
            ticker: pos.ticker,
            level: isBreach ? 'red' : 'yellow',
            trigger: isBreach
              ? `Weight ${(weight * 100).toFixed(1)}% exceeds ${thr}% threshold`
              : `Weight ${(weight * 100).toFixed(1)}% recovered below ${prevThr}% threshold`,
            addressed: null,
          });
        }
      }

      // Vol-tier transition.
      const prevV = sim.volTier[i];
      sim.volTier[i] = nextV;
      if (prevV !== null && nextV !== prevV) {
        const key = `vol_${pos._id}_${nextV}`;
        if (!sim.alertedToday[key]) {
          sim.alertedToday[key] = true;
          const isBreach = nextV > prevV;
          sim.riskLog.unshift({
            id: `vol_${Date.now()}_${Math.random()}`,
            day: dayLbl,
            type: 'Volatility',
            ticker: pos.ticker,
            level: isBreach ? 'red' : 'yellow',
            trigger: isBreach
              ? `Realised vol ${(bv * 100).toFixed(1)}% entered ${VOL_LABELS[nextV]} tier`
              : `Realised vol ${(bv * 100).toFixed(1)}% recovered to ${VOL_LABELS[nextV]} tier`,
            addressed: null,
          });
        }
      }
    }
  });
}

// ── USER-ACTION HELPERS ───────────────────────────────────────────────────

/**
 * Build the `risk_update` SSE frame payload from a post-mutation draft state.
 * Event-style schema mirroring `orders_update`. Single-sourced across the two
 * risk user-action emit sites (this file + credit.ts). Uses immer `current()`
 * to materialize `riskLog` into a plain JS array that survives past the
 * producer's commit.
 */
export function _buildRiskUpdatePayload(draft: any, header: Record<string, unknown>): any {
  const s = draft.sim;
  return {
    ...header,
    state: {
      sim: {
        riskLog: current(s.riskLog),
        smoothedCredit: s.smoothedCredit,
        clAckSnapshot: s.clAckSnapshot,
        clAckWarnedToday: s.clAckWarnedToday,
        clDayWarnedToday: s.clDayWarnedToday,
      },
    },
  };
}

/**
 * Mark a riskLog entry as addressed. Beta 6 lines 3853-3858 also re-arm the
 * credit-limit Trigger A on any acknowledgement, so this also resets
 * `clAckSnapshot` to the current smoothed credit and clears the day-cap flag.
 *
 * Emits `risk_update` SSE frame (ring-buffered + replay-eligible via recordEvent
 * inside withSession). Exported for REST wiring (plan 08-05); not called from
 * the sim-loop listener. No-op if entry id not found OR action empty.
 */
export function markRiskLogEntryAddressed(
  store: SessionStore,
  sessionId: string,
  entryId: string,
  action: string,
): void {
  if (!action) return;
  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    const entry = draft.sim.riskLog.find((r: any) => r.id === entryId);
    if (!entry) return;
    entry.addressed = action;
    draft.sim.clAckSnapshot = draft.sim.smoothedCredit;
    draft.sim.clAckWarnedToday = false;

    recordEvent(
      'risk_update',
      _buildRiskUpdatePayload(draft, {
        source: 'userAction',
        action: 'riskLogAddressed',
        entryId,
        fill: null,
      }),
    );
  });
}
