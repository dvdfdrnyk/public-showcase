// PortfolioOverview — cross-portfolio overview list (08-11, D-10/D-12).
//
// Enumerates the seeded demo portfolios (08-10 GET /dev/roster) and shows, per
// user, the latest engine verdict (08-06 GET /risk/:userId, devops all-scope):
// credit limit + LTV + APR tier (the verdict triple, Req 4) + concentration/VaR
// reference + connection status + last-updated. Clicking a row selects that
// portfolio (the in-dashboard switcher, D-10) — the parent scopes the Stage-3
// ImportAccountControl ("import account → simulation") to it.
//
// Refresh: an initial fetch + a `refreshTick` prop bump (the parent bumps it on
// each `/risk/stream` event so the overview re-reads after a verdict changes —
// push-then-read). Read-only; ADDITIVE to the existing simulator (zero
// regression, Req 8).

import { useEffect, useState } from 'react';
import { fetchPortfolioOverview } from '../lib/api/risk-portfolios.js';

function aprPct(verdict) {
  if (!verdict) return '—';
  if (typeof verdict.aprBps === 'number') return `${(verdict.aprBps / 100).toFixed(2)}%`;
  return verdict.aprTier ?? '—';
}

function creditLimit(verdict) {
  if (!verdict || verdict.creditLimitRecommendation == null) return '—';
  return `$${Number(verdict.creditLimitRecommendation).toLocaleString()}`;
}

function ltvPct(verdict) {
  if (!verdict || verdict.ltv == null) return '—';
  return `${(Number(verdict.ltv) * 100).toFixed(1)}%`;
}

function verdictTier(row) {
  if (row.connectionStatus !== 'connected') return 'unconnected';
  const v = row.verdict;
  if (!v) return 'none';
  // WR-06 (08 REVIEW): denial is detected by the SPECIFIC hard-reject reason
  // code, NOT by the mere presence of any reason code. The engine ALWAYS
  // attaches reason codes to a clean run ('engine_v1_blended_ltv',
  // 'plaid_connected', 'portfolio_present', …), so `reasonCodes.length > 0`
  // rendered every eligible connected portfolio as "denied".
  if (Array.isArray(v.reasonCodes) && v.reasonCodes.includes('eligibility_hard_reject')) {
    return 'denied';
  }
  return 'connected';
}

function verdictLabel(row) {
  const tier = verdictTier(row);
  switch (tier) {
    case 'connected': return 'eligible';
    case 'denied': return 'denied';
    case 'unconnected': return 'unconnected';
    default: return 'no verdict';
  }
}

function lastUpdated(verdict) {
  if (!verdict?.computedAt) return '—';
  const d = new Date(verdict.computedAt);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString();
}

export default function PortfolioOverview({ refreshTick = 0, selectedUserId, onSelect }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    fetchPortfolioOverview({ signal: ctrl.signal })
      .then((data) => {
        setRows(data);
        setError(null);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setError(err?.message || 'roster read failed');
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [refreshTick]);

  return (
    <div className="monitor-panel">
      <div className="monitor-panel-head">
        <h2 className="monitor-panel-title">Cross-portfolio overview</h2>
        <span className="monitor-panel-sub">
          {loading ? 'loading…' : `${rows.length} portfolios · devops scope`}
        </span>
      </div>

      {error && <p className="role-gate-msg role-gate-error">{error}</p>}

      <table className="portfolio-overview">
        <thead>
          <tr>
            <th>Account</th>
            <th>Verdict</th>
            <th>Credit limit</th>
            <th>LTV</th>
            <th>APR</th>
            <th>Connection</th>
            <th>Last updated</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.userId}
              className={`is-clickable${row.userId === selectedUserId ? ' is-selected' : ''}`}
              onClick={() => onSelect?.(row)}
            >
              <td>
                <div>{row.label || row.userId}</div>
                <div style={{ color: 'var(--faint)', fontSize: '0.7rem' }}>{row.userId}</div>
              </td>
              <td>
                <span className={`verdict-pill tier-${verdictTier(row)}`}>
                  {verdictLabel(row)}
                </span>
              </td>
              <td>{creditLimit(row.verdict)}</td>
              <td>{ltvPct(row.verdict)}</td>
              <td>{aprPct(row.verdict)}</td>
              <td>
                <span className={`conn-dot ${row.connectionStatus}`} />
                {row.connectionStatus}
              </td>
              <td>{lastUpdated(row.verdict)}</td>
            </tr>
          ))}
          {!loading && rows.length === 0 && !error && (
            <tr>
              <td colSpan={7} style={{ color: 'var(--muted)' }}>
                No seeded portfolios. Run <code>POST /dev/seed-roster</code> (08-10).
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
