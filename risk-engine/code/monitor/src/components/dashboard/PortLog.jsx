// Beta 6 lines 1885-1933 (markup) + rebuildPortLog (line 7237) + week view
// (_buildWeekGroups line 6992 + _rebuildPortLogWeekView line 7129).
//
// Two view modes: Day (default — flat per-day table) and Week (collapsible
// weekly summary rows, each expandable to reveal that week's per-day-per-
// position rows). Mode toggle lives in the gear popup (PortLogModePopup);
// the popup snapshots the pending selection and only commits on Confirm.
//
// Data shape: each portLog entry already carries enough to render the day
// view. The week view also reads `dayHighMV` / `dayLowMV` / `dayOpenTotalMV`
// added to the entry by lockPortLogDay so week-high / week-low / week-PnL%
// can be computed without re-running the math.

import { useEffect, useState } from 'react';
import { useStore } from '../../store/index.js';
import { fmt$, fmtPct } from '../../lib/utils/format.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';
import PortLogModePopup from './PortLogModePopup.jsx';

export default function PortLog() {
  const log     = useStore(s => s.sim.portLog);
  const mode    = useStore(s => s.sim.portLogMode);
  const expanded = useStore(s => s.sim.portLogExpanded);
  const setMode = useStore(s => s.setPortLogMode);
  const toggle  = useStore(s => s.togglePortLogExpanded);

  const [popupOpen, setPopupOpen] = useState(false);

  // Outside-click closes the popup. Same pattern as PortfolioChart's gear.
  useEffect(() => {
    if (!popupOpen) return;
    const onDocClick = () => setPopupOpen(false);
    const id = setTimeout(() => document.addEventListener('click', onDocClick), 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener('click', onDocClick);
    };
  }, [popupOpen]);

  const empty = log.length === 0;

  const onPopupConfirm = (pending) => {
    setMode(pending);
    setPopupOpen(false);
  };

  // Header columns rename in week mode (Beta 6 line 6976).
  const colDay   = mode === 'week' ? 'Week' : 'Day';
  const colPnlD  = mode === 'week' ? 'P&L ($) Week' : 'P&L ($) Day';
  const colPnlDP = mode === 'week' ? 'P&L (%) Week' : 'P&L (%) Day';
  const colHi    = mode === 'week' ? 'Week High'    : 'Day High';
  const colLo    = mode === 'week' ? 'Week Low'     : 'Day Low';

  return (
    <ProfilerWrap id="PortLog">
    <div className="section-card" style={{ marginTop: '.9rem' }}>
      <div className="section-title" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '.5rem',
      }}>
        <span>Historical Portfolio Log</span>
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            title="View settings"
            onClick={(e) => { e.stopPropagation(); setPopupOpen(o => !o); }}
            style={{
              fontSize: 13, background: 'transparent', color: 'var(--muted)',
              border: '1px solid var(--border)', borderRadius: 3,
              padding: '.2rem .45rem', cursor: 'pointer', letterSpacing: 0,
            }}
          >⚙</button>
          <PortLogModePopup
            open={popupOpen}
            mode={mode}
            onConfirm={onPopupConfirm}
            onClose={() => setPopupOpen(false)}
          />
        </div>
      </div>

      {empty ? (
        <div style={{
          fontFamily: 'var(--serif)', fontSize: 10, fontStyle: 'italic',
          color: 'var(--faint)', textAlign: 'center', padding: '.8rem 0',
        }}>
          Start simulation to populate the historical log
        </div>
      ) : (
        <div className="port-log-wrap">
          <table className="port-log-tbl">
            <thead>
              <tr>
                <th className="pl-h-day">{colDay}</th>
                <th className="pl-h-tkr">Ticker</th>
                <th>Entry</th>
                <th>Daily Close</th>
                <th>Mkt Value</th>
                <th>Weight</th>
                <th>P&amp;L ($) Cum.</th>
                <th>{colPnlD}</th>
                <th>P&amp;L (%) Cum.</th>
                <th>{colPnlDP}</th>
                <th>{colHi}</th>
                <th>{colLo}</th>
                <th>Portfolio MV</th>
                <th>Eff. Collateral</th>
                <th>Credit Limit</th>
              </tr>
            </thead>
            <tbody>
              {mode === 'week'
                ? renderWeekMode(log, expanded, toggle)
                : renderDayMode(log)}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </ProfilerWrap>
  );
}

// ── DAY MODE ─────────────────────────────────────────────────────────────

function renderDayMode(log) {
  return log.flatMap((dayEntry) => {
    const positions = dayEntry.positions ?? [];
    return positions.map((p, j) => renderDetailRow(dayEntry, p, j, positions.length));
  });
}

function renderDetailRow(dayEntry, p, j, posCount) {
  const dayLbl = j === 0 ? dayEntry.dayLbl : '';
  const isLive = dayEntry.live;
  const rowCls = isLive ? 'pl-summary-row pl-partial' : 'pl-summary-row pl-locked';
  const pnlCls = (v) => v > 0 ? 'pl-pos' : v < 0 ? 'pl-neg' : '';
  return (
    <tr key={`${dayEntry.dayLbl}-${p.ticker || j}`} className={rowCls}>
      <td className="pl-day">{dayLbl}</td>
      <td className="pl-tkr">{p.ticker || '—'}</td>
      <td>{p.entryPrice != null ? fmt$(p.entryPrice) : '—'}</td>
      <td>{p.closePx != null ? fmt$(p.closePx) : '—'}</td>
      <td>{p.mktValue != null ? fmt$(p.mktValue) : '—'}</td>
      <td>{p.weight != null ? fmtPct(p.weight) : '—'}</td>
      <td className={pnlCls(p.pnlCumUSD)}>{p.pnlCumUSD != null ? fmt$(p.pnlCumUSD) : '—'}</td>
      <td className={pnlCls(p.pnlDayUSD)}>{p.pnlDayUSD != null ? fmt$(p.pnlDayUSD) : '—'}</td>
      <td className={pnlCls(p.pnlCumPct)}>{p.pnlCumPct != null ? fmtPct(p.pnlCumPct) : '—'}</td>
      <td className={pnlCls(p.pnlDayPct)}>{p.pnlDayPct != null ? fmtPct(p.pnlDayPct) : '—'}</td>
      <td>{p.high != null ? fmt$(p.high) : '—'}</td>
      <td>{p.low  != null ? fmt$(p.low)  : '—'}</td>
      {j === 0 ? <td rowSpan={posCount || 1}>{dayEntry.portfolioMV != null ? fmt$(dayEntry.portfolioMV) : '—'}</td> : null}
      {j === 0 ? <td rowSpan={posCount || 1}>{dayEntry.effColl     != null ? fmt$(dayEntry.effColl)     : '—'}</td> : null}
      {j === 0 ? <td rowSpan={posCount || 1}>{dayEntry.creditLim   != null ? fmt$(dayEntry.creditLim)   : '—'}</td> : null}
    </tr>
  );
}

// ── WEEK MODE ────────────────────────────────────────────────────────────

// Group portLog entries by week number (newest week first); within a week,
// preserve portLog's newest-first order so days[0] is the week's last day.
// Beta 6 line 6992.
function buildWeekGroups(log) {
  const map = new Map();
  for (const entry of log) {
    const week = entry.week ?? parseWeek(entry.dayId);
    if (week == null) continue;
    if (!map.has(week)) map.set(week, []);
    map.get(week).push(entry);
  }
  return [...map.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([weekNum, days]) => ({ weekNum, days }));
}

function parseWeek(dayId) {
  const m = (dayId || '').match(/^Wk(\d+)D/);
  return m ? parseInt(m[1], 10) : null;
}

// Compute the weekly summary the WEEKLY row needs. Beta 6 line 7006.
function summariseWeek(days) {
  // days[0] = last day of week (newest in portLog); days[last] = first day.
  const last  = days[0];
  const first = days[days.length - 1];

  const closeMV   = last.portfolioMV;
  const pnlCumUSD = sumPositions(last, 'pnlCumUSD');
  const weekDayPnL = days.reduce((s, d) => s + sumPositions(d, 'pnlDayUSD'), 0);

  // Week open = the open MV at the start of the first day in this week.
  // Falls back to (lastDay.portfolioMV − weekDayPnL) for legacy entries
  // that don't carry dayOpenTotalMV.
  const weekOpenMV = first.dayOpenTotalMV ?? (closeMV - weekDayPnL);

  // Cum % uses the entryMV of positions still open at week-close. For
  // entries where every position has a positive closePx this is equivalent
  // to summing entryPrice × shares. shares isn't on the entry, but
  // mktValue / closePx == shares, so entryMV = entryPrice × mktValue / closePx.
  let entryMV = 0;
  for (const p of last.positions ?? []) {
    if (p.closePx > 0) entryMV += p.entryPrice * (p.mktValue / p.closePx);
  }

  const pnlCumPct  = entryMV   > 0 ? pnlCumUSD  / entryMV   : 0;
  const weekPnlPct = weekOpenMV > 0 ? weekDayPnL / weekOpenMV : 0;

  const weekHigh = days.reduce(
    (m, d) => Math.max(m, d.dayHighMV ?? d.portfolioMV ?? -Infinity),
    -Infinity,
  );
  const weekLow = days.reduce(
    (m, d) => Math.min(m, d.dayLowMV  ?? d.portfolioMV ?? Infinity),
    Infinity,
  );

  return {
    closeMV,
    pnlCumUSD,
    weekDayPnL,
    pnlCumPct,
    weekPnlPct,
    weekHigh: Number.isFinite(weekHigh) ? weekHigh : null,
    weekLow:  Number.isFinite(weekLow)  ? weekLow  : null,
    effColl:    last.effColl,
    creditLim:  last.creditLim ?? last.smoothedCredit,
  };
}

function sumPositions(entry, field) {
  return (entry.positions ?? []).reduce((s, p) => s + (p[field] ?? 0), 0);
}

function renderWeekMode(log, expanded, toggle) {
  const groups = buildWeekGroups(log);
  const rows = [];
  for (const { weekNum, days } of groups) {
    const weekId = `Wk${weekNum}`;
    const open   = !!expanded[weekId];
    const summary = summariseWeek(days);
    rows.push(renderWeekSummaryRow(weekId, weekNum, summary, open, () => toggle(weekId)));
    if (open) {
      // Reveal each day of the week as the standard per-position rows.
      for (const dayEntry of days) {
        const positions = dayEntry.positions ?? [];
        for (let j = 0; j < positions.length; j++) {
          rows.push(renderDetailRow(dayEntry, positions[j], j, positions.length));
        }
      }
    }
  }
  return rows;
}

function renderWeekSummaryRow(weekId, weekNum, s, open, onClick) {
  const pnlCls = (v) => v > 0 ? 'pl-pos' : v < 0 ? 'pl-neg' : '';
  return (
    <tr
      key={`week-${weekId}`}
      className="pl-summary-row pl-locked"
      style={{ cursor: 'pointer', background: 'rgba(255,255,255,.025)' }}
      onClick={onClick}
    >
      <td className="pl-day">
        <span style={{ display: 'inline-block', marginRight: 4, color: 'var(--muted)' }}>
          {open ? '▼' : '▶'}
        </span>
        Wk {weekNum}
      </td>
      <td className="pl-tkr" style={{ fontWeight: 700, letterSpacing: '.04em' }}>WEEKLY</td>
      <td>n/a</td>
      <td>n/a</td>
      <td>{s.closeMV != null ? fmt$(s.closeMV) : '—'}</td>
      <td>100%</td>
      <td className={pnlCls(s.pnlCumUSD)}>{fmt$(s.pnlCumUSD)}</td>
      <td className={pnlCls(s.weekDayPnL)}>{fmt$(s.weekDayPnL)}</td>
      <td className={pnlCls(s.pnlCumPct)}>{fmtPct(s.pnlCumPct)}</td>
      <td className={pnlCls(s.weekPnlPct)}>{fmtPct(s.weekPnlPct)}</td>
      <td>{s.weekHigh != null ? fmt$(s.weekHigh) : '—'}</td>
      <td>{s.weekLow  != null ? fmt$(s.weekLow)  : '—'}</td>
      <td>{s.closeMV   != null ? fmt$(s.closeMV)   : '—'}</td>
      <td>{s.effColl   != null ? fmt$(s.effColl)   : '—'}</td>
      <td>{s.creditLim != null ? fmt$(s.creditLim) : '—'}</td>
    </tr>
  );
}
