// Beta 6 lines 7668-7833 (_openAlterModal + _buildAlterCard + footer wiring).
// Opens from the VaR sticky bar; renders one card per risky position with a
// Trim Shares control (number ↔ % slider sync) and a full Close button.
//
// Trigger snapshot lives in store (`sim.alterModalTriggers`) — captured at
// open time so further tick mutations to `sim.currentTriggers` don't change
// what the modal shows. Per Beta 6 line 7673 the portfolio-only case (no
// position-type triggers) builds synthetic per-position cards using the
// looser Z95 / 0.75·Z95 thresholds.
//
// Trim and Close use distinct paths:
//   Trim  → trimRiskyPosition()  in lib/portfolio/orders.js (logs + addresses)
//   Close → placeOrder({tab:'close', orderType:'mkt', posId})  (existing path)
// Auto-closes the modal when the last position card disappears (Beta 6 7820).

import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';

// Same Z95 Beta 6 hardcodes inline at line 7682. Mirrored from lib/risk/var.js.
const Z95      = 1.6448536269514722;
const SQRT_252 = Math.sqrt(252);

// Build cards from the trigger snapshot. Beta 6 line 7669-7694.
function deriveCards(triggers, positions, sim) {
  const posTriggers = (triggers || []).filter(t => t.type === 'position');
  if (posTriggers.length > 0) return { cards: posTriggers, portfolioOnly: false };

  // Portfolio-level only — render a card for every position with the looser
  // Z95-based thresholds Beta 6 uses in this fallback (line 7682).
  const cards = positions.map((p, i) => {
    const openPx = sim.openPrices[i] || p.entryPrice;
    const curPx  = sim.prices[i]     || p.entryPrice;
    const ret    = openPx > 0 ? (curPx - openPx) / openPx : 0;
    const redThr = Z95 * (p.vol || 0) / SQRT_252;
    const yelThr = redThr * 0.75;
    const level  = Math.abs(ret) >= redThr ? 'red' : 'yellow';
    return {
      type: 'position',
      ticker: p.ticker,
      posId: p._id,
      ret,
      absRet: Math.abs(ret),
      redThr,
      yelThr,
      level,
    };
  });
  return { cards, portfolioOnly: true };
}

export default function AlterRiskyModal() {
  const open      = useStore(s => s.sim.alterModalOpen);
  const triggers  = useStore(s => s.sim.alterModalTriggers);
  const close     = useStore(s => s.closeAlterModal);
  const positions = useStore(s => s.positions);

  // Compute cards once per (open, triggers) — synthetic-card path needs a
  // sim snapshot, taken at modal-open via getState() so subsequent ticks
  // don't shift the displayed thresholds.
  const { cards, portfolioOnly } = useMemo(() => {
    if (!open) return { cards: [], portfolioOnly: false };
    const { sim, positions: ps } = useStore.getState();
    return deriveCards(triggers, ps, sim);
  }, [open, triggers]);

  // Auto-close when every card's underlying position has been closed.
  // Mirrors Beta 6 line 7820 — but using subscribed `positions` so a Close
  // from elsewhere (e.g. close from another panel) also dismisses us.
  useEffect(() => {
    if (!open) return;
    if (cards.length === 0) return;
    const stillOpen = cards.some(c => positions.some(p => p._id === c.posId));
    if (!stillOpen) close();
  }, [open, cards, positions, close]);

  if (!open) return null;

  return (
    <div
      className="alter-modal-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="alter-modal-box">
        <div className="alter-modal-header">
          <span className="alter-modal-title">Alter Risky Positions</span>
          <button className="btn-alter-modal-x" type="button" onClick={close}>×</button>
        </div>

        <div className="alter-modal-body">
          {portfolioOnly && (
            <p style={{
              fontFamily: 'var(--serif)',
              fontSize:    11,
              fontStyle:   'italic',
              color:       'var(--faint)',
              marginBottom: '.65rem',
            }}>
              Portfolio-level risk threshold exceeded. Review individual positions below.
            </p>
          )}

          {cards.length === 0 && (
            <p style={{
              fontFamily: 'var(--serif)',
              fontSize:    11,
              fontStyle:   'italic',
              color:       'var(--faint)',
            }}>
              No risky positions to display.
            </p>
          )}

          {cards.map((trig) => {
            const pos = positions.find(p => p._id === trig.posId);
            if (!pos) return null;
            return <AlterPosCard key={trig.posId} trig={trig} pos={pos} />;
          })}
        </div>

        <div className="alter-modal-footer">
          <button className="btn-sm" type="button" onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}

// ── PER-POSITION CARD ───────────────────────────────────────────────────
// Beta 6 line 7699 _buildAlterCard. Two-way input sync between the shares
// number input and the percent slider. Trim button reads whichever value
// is current; Close button delegates to placeOrder() so the existing
// closedLog 'close' + risk-log 'Closed' addressing path runs.

function AlterPosCard({ trig, pos }) {
  const [pct,    setPct]    = useState(25);
  const [shares, setShares] = useState('');

  const placeholder = Math.max(1, Math.round(pos.shares * 0.25));
  const sharesMax   = Math.max(1, pos.shares - 1);

  const onPctChange = (e) => {
    const newPct = parseInt(e.target.value, 10);
    if (!Number.isFinite(newPct)) return;
    setPct(newPct);
    setShares(String(Math.max(1, Math.round(pos.shares * newPct / 100))));
  };

  const onSharesChange = (e) => {
    const v = e.target.value;
    setShares(v);
    const n = parseInt(v, 10);
    if (!Number.isFinite(n) || pos.shares <= 0) return;
    const newPct = Math.max(1, Math.min(99, Math.round((n / pos.shares) * 100)));
    setPct(newPct);
  };

  const onTrim = async () => {
    const parsed   = parseInt(shares, 10);
    const trimAmt  = Number.isFinite(parsed) && parsed > 0
      ? parsed
      : Math.max(1, Math.round(pos.shares * pct / 100));
    const { sessionId, applySimSnapshot } = useStore.getState();
    if (!sessionId) return;
    try {
      const snap = await simApi.trimRiskyPosition(sessionId, pos._id, trimAmt);
      applySimSnapshot(snap);
      // Reset controls so the card stays usable for follow-on trims
      // (mirrors Beta 6 line 7808-7812).
      setShares('');
      setPct(25);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] trimRiskyPosition failed:', err);
    }
  };

  const onClose = async () => {
    const { sessionId, applySimSnapshot } = useStore.getState();
    if (!sessionId) return;
    try {
      const snap = await simApi.placeOrder(sessionId, {
        tab: 'close', orderType: 'mkt', posId: pos._id,
      });
      applySimSnapshot(snap);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] placeOrder close failed:', err);
    }
  };

  const retSign  = trig.ret >= 0 ? '+' : '';
  const retPct   = (trig.ret * 100).toFixed(2);
  const thrPct   = (trig.redThr * 100).toFixed(2);
  const dist     = trig.absRet - trig.redThr;
  const distSign = dist >= 0 ? '+' : '';
  const distPct  = (Math.abs(dist) * 100).toFixed(2);
  const distCls  = trig.level === 'red' ? 'c-red' : 'c-amb';
  const retCls   = trig.ret < 0 ? 'c-red' : 'c-grn';

  return (
    <div className={`alter-pos-card level-${trig.level}`}>
      <div className="alter-pos-header">
        <span className="alter-pos-ticker">{trig.ticker}</span>
        <span className={`alter-pos-badge level-${trig.level}`}>
          {trig.level === 'red' ? 'RED ALERT' : 'ELEVATED RISK'}
        </span>
      </div>

      <div className="alter-pos-stats">
        <div>
          <div className="alter-stat-lbl">Intraday Return</div>
          <div className={`alter-stat-val ${retCls}`}>{retSign}{retPct}%</div>
        </div>
        <div>
          <div className="alter-stat-lbl">VaR 95% Threshold</div>
          <div className="alter-stat-val">±{thrPct}%</div>
        </div>
        <div>
          <div className="alter-stat-lbl">Distance</div>
          <div className={`alter-stat-val ${distCls}`}>{distSign}{distPct}%</div>
        </div>
      </div>

      <div className="alter-actions">
        <div>
          <div className="alter-trim-lbl">Trim Shares</div>
          <div className="alter-trim-inputs">
            <input
              type="number"
              className="alter-trim-shares"
              placeholder={String(placeholder)}
              min="1"
              max={sharesMax}
              title="Exact shares to remove"
              value={shares}
              onChange={onSharesChange}
            />
            <input
              type="range"
              className="alter-trim-pct-sl"
              min="1" max="99" step="1"
              value={pct}
              onChange={onPctChange}
            />
            <span className="alter-trim-pct-lbl">{pct}%</span>
            <button className="btn-sm alter-btn-trim" type="button" onClick={onTrim}>Trim</button>
          </div>
        </div>
        <button className="btn-close-pos alter-btn-close" type="button" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
