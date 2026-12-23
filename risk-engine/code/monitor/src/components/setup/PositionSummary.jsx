// Beta 6 lines 1372-1394 (markup) + 5023-5090 (refreshSummaryTable). Right-panel
// summary table — pre-sim it shows entry-price weights and zero P&L; once
// sim is running, the live Position Monitor on the dashboard takes over but
// this card stays available on the Setup tab.

import { useStore } from '../../store/index.js';
import { selectEntryPortfolioValue } from '../../store/selectors.js';

const fmt$    = (v) => '$' + Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct  = (v) => (v * 100).toFixed(2) + '%';
const fmtSign = (v) => (v >= 0 ? '+' : '−');

export default function PositionSummary() {
  const positions = useStore(s => s.positions);
  const totalMV   = useStore(selectEntryPortfolioValue);

  const empty = positions.length === 0;

  return (
    <div className="section-card">
      <div className="section-title">
        Position Summary
        <span className="section-title-count">{positions.length}</span>
      </div>
      <table className="data-table" id="summary-table">
        <thead>
          <tr>
            <th>Ticker</th>
            <th>Entry Price</th>
            <th>Shares</th>
            <th>Mkt Value</th>
            <th>Weight</th>
            <th>P&amp;L ($)</th>
            <th>P&amp;L (%)</th>
          </tr>
        </thead>
        <tbody>
          {empty && (
            <tr>
              <td colSpan={7} style={{ textAlign: 'center', color: 'var(--faint)', fontFamily: 'var(--serif)', fontStyle: 'italic', padding: '1.4rem 0' }}>
                Add positions to see summary
              </td>
            </tr>
          )}
          {!empty && positions.map(p => {
            const px      = Number(p.entryPrice) || 0;
            const sh      = Number(p.shares) || 0;
            const mv      = px * sh;
            const weight  = totalMV > 0 ? mv / totalMV : 0;
            // Pre-sim: P&L vs entry is always 0. The live Monitor on the
            // dashboard renders the running P&L from sim.prices.
            return (
              <tr key={p._id}>
                <td>{p.ticker || '—'}</td>
                <td>{px > 0 ? fmt$(px) : '—'}</td>
                <td>{sh > 0 ? sh.toLocaleString('en-US') : '—'}</td>
                <td>{mv > 0 ? fmt$(mv) : '—'}</td>
                <td>{mv > 0 ? fmtPct(weight) : '—'}</td>
                <td className="c-muted">{fmtSign(0)}{fmt$(0)}</td>
                <td className="c-muted">{fmtPct(0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
