// Beta 6 lines 1700-1722 (markup) + _rebuildClosedLog (line 3754).
// Hidden until at least one closed/trimmed entry exists in sim.closedLog.

import { useStore } from '../../store/index.js';
import { fmt$, fmtPct } from '../../lib/utils/format.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

export default function ClosedLog() {
  const log = useStore(s => s.sim.closedLog);
  if (!log.length) return null;

  return (
    <ProfilerWrap id="ClosedLog">
    <div className="section-card" style={{ marginTop: '1rem' }}>
      <div className="section-title">Closed &amp; Trimmed Positions</div>
      <div style={{ maxHeight: 240, overflowY: 'auto' }}>
        <table className="data-table port-log-tbl" style={{ fontSize: 10, width: '100%' }}>
          <thead>
            <tr>
              <th>Ticker</th>
              <th>Action</th>
              <th>Day</th>
              <th>Entry $</th>
              <th>Close $</th>
              <th>Shares</th>
              <th>Entry MV</th>
              <th>Close MV</th>
              <th>P&amp;L ($)</th>
              <th>P&amp;L (%)</th>
            </tr>
          </thead>
          <tbody>
            {log.map((e, i) => {
              const entryMV = e.entryPx * e.shares;
              const closeMV = e.closePx * e.shares;
              const pnlUSD  = closeMV - entryMV;
              const pnlPct  = entryMV > 0 ? pnlUSD / entryMV : 0;
              const pnlColor = pnlUSD >= 0 ? '#4ade80' : '#f87171';
              return (
                <tr key={i}>
                  <td>{e.ticker}</td>
                  <td>{e.type}</td>
                  <td>{e.day}</td>
                  <td>{fmt$(e.entryPx)}</td>
                  <td>{fmt$(e.closePx)}</td>
                  <td>{e.shares}</td>
                  <td>{fmt$(entryMV)}</td>
                  <td>{fmt$(closeMV)}</td>
                  <td style={{ color: pnlColor }}>{fmt$(pnlUSD)}</td>
                  <td style={{ color: pnlColor }}>{fmtPct(pnlPct)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
    </ProfilerWrap>
  );
}
