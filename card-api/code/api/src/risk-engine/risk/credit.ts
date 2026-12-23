// Store-coupled credit orchestrator — sim-loop listener compute + credit-ack.
//
// Ports the STORE-COUPLED tail of `4. Code/risk-engine/backend/src/risk/credit.js`
// (`updateCredit` Beta-6 updateCreditDash line 6823 + `snapshotCreditAck`
// 3856-3858 + `_checkCLDeterioration` 3865). The PURE credit pipeline
// (ltvFromMV / computeBlendedCredit / mvCeiling / …) is already lifted in
// `../compute/credit` — imported here, NOT re-derived. compute/ is NOT modified.

import { computeBlendedCredit } from '@23-street/risk-core';
import { _buildRiskUpdatePayload } from './alerts';
import type { SessionStore, RecordEvent } from '../sessionstore/contract';

const EWMA_ALPHA = 0.25; // Beta 6 line 6847 — credit-limit smoothing
const ACK_DROP_THRESHOLD = 0.97; // Beta 6 line 3871 — Trigger A: 3% drop from last ack
const DAY_DROP_THRESHOLD = 0.95; // Beta 6 line 3879 — Trigger B: 5% drop from day-open

/**
 * Recompute credit state and write the results to `sim` + `cache`. Also fires
 * the Beta 6 `_checkCLDeterioration` warnings (line 3865) by pushing entries
 * into `sim.riskLog` when credit-limit drops cross either threshold within the
 * day.
 *
 * The sim-loop listener (risk/listeners.ts) calls this at the speed-adaptive
 * varCadence rate AFTER computeVaR has populated cache.haircut10d / pES99pct /
 * etc. Returns early (no-op) if no VaR pass has populated the haircut yet.
 */
export function updateCredit(store: SessionStore, sessionId: string, equityMV: number): void {
  const snap = store.getSession(sessionId);
  const haircut = snap.cache.haircut10d ?? snap.cache.pES99pct ?? snap.cache.pVar99pct ?? null;
  if (haircut == null) return; // need a VaR pass first

  const { creditLim, blendedLTV, effectiveLTV, adjustedLTV } = computeBlendedCredit({
    equityMV,
    cash: snap.params.cash,
    haircut,
    positions: snap.positions,
    prices: snap.sim.prices,
    prevDayUtil: snap.sim.prevDayUtil ?? 0,
  });

  store.withSession(sessionId, (draft) => {
    const s = draft.sim;
    const c = draft.cache;

    // 1. EWMA smoothing of the credit limit.
    s.smoothedCredit =
      s.smoothedCredit == null
        ? creditLim
        : EWMA_ALPHA * creditLim + (1 - EWMA_ALPHA) * s.smoothedCredit;

    // 2. Cache LTV components for display + export.
    c.blendedLTV = blendedLTV;
    c.effectiveLTV = effectiveLTV;
    c.adjustedLTV = adjustedLTV;
    draft.params.ltv = effectiveLTV; // legacy reference parity (Beta 6 line 6843)

    // 3. Persist last-cadence values for tickLog carry-forward (12a).
    s._lastEffCollRaw = equityMV * (1 - haircut);
    s._lastEffCollSm = adjustedLTV !== 0 ? s.smoothedCredit / adjustedLTV : null;
    s._lastCreditRaw = creditLim;

    // 4. Credit-limit deterioration warnings (Beta 6 _checkCLDeterioration).
    const cur = s.smoothedCredit;
    const dayLbl = `Wk${s.week}·D${s.dayInWeek}`;

    // Trigger A — 3% drop from last ack snapshot.
    if (cur != null && s.clAckSnapshot != null && !s.clAckWarnedToday) {
      if (cur <= s.clAckSnapshot * ACK_DROP_THRESHOLD) {
        s.clAckWarnedToday = true;
        s.riskLog.unshift(buildClDropEntry('ack', cur, s.clAckSnapshot, dayLbl));
      }
    }
    // Trigger B — 5% drop from day-open baseline.
    if (cur != null && s.clDayOpenCredit != null && !s.clDayWarnedToday) {
      if (cur <= s.clDayOpenCredit * DAY_DROP_THRESHOLD) {
        s.clDayWarnedToday = true;
        s.riskLog.unshift(buildClDropEntry('day', cur, s.clDayOpenCredit, dayLbl));
      }
    }
  });
}

function buildClDropEntry(
  source: 'ack' | 'day',
  current: number,
  baseline: number,
  dayLbl: string,
): any {
  const dropPct = (((baseline - current) / baseline) * 100).toFixed(1);
  const srcLabel = source === 'ack' ? 'last-acknowledged level' : 'day-open level';
  const fmt$ = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
  return {
    id: `cl_drop_${Date.now()}_${Math.random()}`,
    day: dayLbl,
    type: 'credit',
    ticker: 'Credit Limit',
    level: 'yellow',
    trigger: `Credit Limit fell ${dropPct}% from ${srcLabel} (${fmt$(baseline)} → ${fmt$(current)})`,
    addressed: null,
  };
}

/**
 * Snapshot the current smoothed credit as the new "last ack" baseline. Beta 6
 * lines 3856-3858. Re-arms Trigger A independent of any riskLog entry. Emits
 * `risk_update` SSE frame (ring-buffered + replay-eligible). Exported for REST
 * wiring (plan 08-05); not called from the sim-loop listener.
 */
export function snapshotCreditAck(store: SessionStore, sessionId: string): void {
  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    draft.sim.clAckSnapshot = draft.sim.smoothedCredit;
    draft.sim.clAckWarnedToday = false;

    recordEvent(
      'risk_update',
      _buildRiskUpdatePayload(draft, {
        source: 'userAction',
        action: 'creditAcked',
        entryId: null,
        fill: null,
      }),
    );
  });
}
