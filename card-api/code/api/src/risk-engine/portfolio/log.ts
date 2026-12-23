// Historical portfolio log — populates sim.portLog at each day-close.
//
// 1:1 port of `4. Code/risk-engine/backend/src/portfolio/log.js` (Phase 8
// engine lift). Beta-6 source: lockPortLogDay line 7340. Store-coupled —
// imports the PURE `computeBlendedCredit` from the already-lifted
// `../compute/credit` (Express imported it from `../risk/credit.js`). compute/
// is NOT modified.

import { computeBlendedCredit } from '@23-street/risk-core';
import type { SessionStore } from '../sessionstore/contract';

const EWMA_ALPHA = 0.25; // mirrors updateCredit's smoothedCredit constant

/**
 * Build the log entry from the engine's day-boundary event and push it onto
 * sim.portLog (newest first). Also extends annualPortPath / annualCreditPath /
 * dailyRows + writes varDayLog + riskDayLog snapshots + marks the latest
 * tickLog row as a VaR-update boundary.
 */
export function lockPortLogDay(store: SessionStore, sessionId: string, dayEvent: any): void {
  const { closingDayLbl, closeMV, closeEquityMV, closing } = dayEvent;

  store.withSession(sessionId, (draft) => {
    const { positions, params, cache } = draft;
    if (!closing || positions.length === 0) return;

    // ── Per-position display values ────────────────────────────────────
    const positionsData = positions.map((pos: any, i: number) => {
      const closePx = closing.prices[i];
      const prevPx = closing.prevDayPrices[i] || pos.entryPrice;
      const mktVal = closePx * pos.shares;
      const weight = closeMV > 0 ? mktVal / closeMV : 0;
      const pnlCumUSD = (closePx - pos.entryPrice) * pos.shares;
      const pnlCumPct = pos.entryPrice > 0 ? (closePx - pos.entryPrice) / pos.entryPrice : 0;
      const pnlDayUSD = (closePx - prevPx) * pos.shares;
      const pnlDayPct = prevPx > 0 ? (closePx - prevPx) / prevPx : 0;
      return {
        ticker: pos.ticker,
        entryPrice: pos.entryPrice,
        closePx,
        mktValue: mktVal,
        weight,
        pnlCumUSD,
        pnlDayUSD,
        pnlCumPct,
        pnlDayPct,
        high: closing.dailyHigh[i] ?? closePx,
        low: closing.dailyLow[i] ?? closePx,
      };
    });

    // ── Summary (portfolio-level) ──────────────────────────────────────
    const entryMV = positions.reduce((s: number, p: any) => s + p.entryPrice * p.shares, 0);

    // 12d.2: per-position blended LTV → ceiling-capped → utilization-adjusted.
    // Mirrors Beta-6 line 7349. Cash bypasses haircut and contributes 1:1.
    const haircut = cache.haircut10d ?? cache.pES99pct ?? cache.pVar99pct ?? 0;
    let effColl: number | null = null;
    let creditLim: number | null = null;
    if (closeEquityMV >= 0) {
      const credit = computeBlendedCredit({
        equityMV: closeEquityMV,
        cash: params.cash,
        haircut,
        positions,
        prices: closing.prices,
        prevDayUtil: draft.sim.prevDayUtil ?? 0,
      });
      effColl = credit.effColl;
      creditLim = credit.creditLim;
    }

    // 12a-II: extra EWMA step at day-close so the log captures the latest
    // smoothed credit (Beta-6 line 7352).
    let smoothedCredit = draft.sim.smoothedCredit;
    if (creditLim != null) {
      smoothedCredit =
        smoothedCredit == null ? creditLim : EWMA_ALPHA * creditLim + (1 - EWMA_ALPHA) * smoothedCredit;
    }

    const sim = draft.sim;

    // Locked entry — newest first, matches PortLog component shape. Beta-6 7340.
    const closingDayId = `Wk${closing.week}D${closing.dayInWeek}`;
    sim.portLog.unshift({
      dayId: closingDayId,
      dayLbl: closingDayLbl,
      week: closing.week,
      live: false,
      portfolioMV: closeMV,
      dayHighMV: closing.dailyHighMV,
      dayLowMV: closing.dailyLowMV,
      dayOpenTotalMV: closing.dayOpenTotalMV,
      effColl,
      creditLim,
      smoothedCredit,
      cashSnap: params.cash,
      positions: positionsData,
    });

    if (smoothedCredit != null) sim.smoothedCredit = smoothedCredit;

    // 12a: mark the most recent tickLog row as a day-close recompute boundary.
    if (sim.tickLog.length > 0) {
      sim.tickLog[sim.tickLog.length - 1].varUpdated = true;
    }

    // 12a: varDayLog — VaR/ES snapshot at day-close (Beta-6 line 7381).
    sim.varDayLog.push({
      week: closing.week,
      dayInWeek: closing.dayInWeek,
      pVar90: cache.pVar90pct ?? null,
      pVar95: cache.pVar95pct ?? null,
      pVar99: cache.pVar99pct ?? null,
      pVar99_5: cache.pVar99_5pct ?? null,
      pVar99_9: cache.pVar99_9pct ?? null,
      mcVar90: cache.mcVar90pct ?? null,
      mcVar95: cache.mcVar95pct ?? null,
      mcVar99: cache.mcVar99pct ?? null,
      mcVar99_5: cache.mcVar99_5pct ?? null,
      mcVar99_9: cache.mcVar99_9pct ?? null,
      histVar90: cache.histVar90pct ?? null,
      histVar95: cache.histVar95pct ?? null,
      histVar99: cache.histVar99pct ?? null,
      histVar99_5: cache.histVar99_5pct ?? null,
      histVar99_9: cache.histVar99_9pct ?? null,
      es99: cache.pES99pct ?? null,
      portVolAnn: cache.portVol ?? null,
    });

    // 12a: riskDayLog — secondary risk metrics at day-close (Beta-6 line 7404).
    sim.riskDayLog.push({
      week: closing.week,
      dayInWeek: closing.dayInWeek,
      hhi: cache.hhi ?? null,
      effectiveN: cache.effectiveN ?? null,
      sblocUtil: cache.sblocUtil ?? null,
      callThreshold: cache.callThreshold ?? null,
      varTerm1d: cache.varTerm1d ?? null,
      varTerm5d: cache.varTerm5d ?? null,
      varTerm10d: cache.varTerm10d ?? null,
      componentVaR: positions.map((p: any) => ({
        id: p._id,
        ticker: p.ticker,
        cvar: cache.componentVaR?.[p._id] ?? null,
      })),
    });

    // 9.4: annual performance paths (one point per simulated day-close).
    const dayNum = (closing.week - 1) * 5 + closing.dayInWeek;
    sim.annualPortPath.push({ day: dayNum, mv: closeMV });
    sim.annualCreditPath.push({ day: dayNum, credit: creditLim ?? 0 });

    // 12c: crash-safe streaming day-close row used by perf metrics + CSV export.
    const pnlDayUSD =
      closeMV - (closing.dayOpenTotalMV ?? closeMV) - (sim.capitalChangedToday ?? 0);
    const prevTotalMV =
      closing.prevDayPrices.reduce(
        (s: number, px: number, i: number) => s + px * positions[i].shares,
        0,
      ) + params.cash;
    sim.dailyRows.push({
      seed: sim.seed,
      week: closing.week,
      day: closing.dayInWeek,
      dayNum,
      portfolioMV: closeMV,
      pnlDayUSD,
      pnlDayPct: prevTotalMV > 0 ? pnlDayUSD / prevTotalMV : 0,
      pnlCumUSD: closeEquityMV - entryMV + params.realizedPnL,
      drawdownPct: sim.peakMV > 0 ? (sim.peakMV - closeEquityMV) / sim.peakMV : 0,
      creditLim,
      smoothCredit: smoothedCredit,
      varP99: cache.pVar99pct ?? null,
      es99: cache.pES99pct ?? null,
      mcVar99: cache.mcVar99pct ?? null,
      histVar99: cache.histVar99pct ?? null,
    });
  });
}
