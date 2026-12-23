// Beta 6 lines 2110-2147 (markup) + updatePerfDash (line 9694).
// 4 var-cards: Returns, Risk-Adjusted, Drawdown, Market.

import { useStore } from '../../store/index.js';
import { fmtPct } from '../../lib/utils/format.js';

const fmtRat = (v) => v == null || !Number.isFinite(v) ? '—' : v.toFixed(2);

function MetricRow({ label, value, color }) {
  const isPlaceholder = value === '—';
  return (
    <div className="var-row">
      <span className="var-lbl">{label}</span>
      <span
        className={`var-val ${isPlaceholder ? 'ph' : ''}`}
        style={!isPlaceholder && color ? { color } : undefined}
      >{value}</span>
    </div>
  );
}

export default function PerfDashboardCard() {
  const rfr         = useStore(s => s.params.rfr);
  const benchmarkOn = useStore(s => s.params.benchmarkOn);
  // D.3a — cache.perfMetrics is written by backend analytics listener on
  // day_boundary (attach order: risk → portfolio → analytics so analytics
  // sees portfolio's dailyRows write). All summary metrics + drawdownSeries
  // + pRets live on this single cache object.
  const m = useStore(s => s.cache.perfMetrics);

  const negColor = (v) => v != null && v < 0 ? '#f87171' : undefined;

  // Returns
  const totalReturn = m ? fmtPct(m.totalReturn) : '—';
  const annReturn   = m ? fmtPct(m.annReturn)   : '—';
  const bmkReturn   = m && benchmarkOn && m.bmkAnnReturn != null ? fmtPct(m.bmkAnnReturn) : '—';

  // Risk-adjusted
  const sharpe  = m ? fmtRat(m.sharpe)  : '—';
  const sortino = m ? fmtRat(m.sortino) : '—';
  const calmar  = m ? fmtRat(m.calmar)  : '—';

  // Drawdown — display as negative percentage strings.
  const maxDD  = m && m.maxDD     > 0 ? `−${(m.maxDD     * 100).toFixed(2)}%` : (m ? '0.00%' : '—');
  const currDD = m && m.currentDD > 0 ? `−${(m.currentDD * 100).toFixed(2)}%` : (m ? '0.00%' : '—');

  // Market metrics — only when benchmark is on AND we have data.
  const marketAvail = !!(m && benchmarkOn);
  const beta  = marketAvail ? fmtRat(m.beta)  : '—';
  const alpha = marketAvail ? fmtPct(m.alpha) : '—';
  const ir    = marketAvail ? fmtRat(m.ir)    : '—';
  const te    = marketAvail ? fmtPct(m.te)    : '—';

  return (
    <div className="section-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '.75rem' }}>
        <div className="section-title" style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>
          Performance &amp; Risk Analytics
        </div>
        <span style={{ fontSize: 10, color: 'var(--muted)' }}>
          Risk-Free Rate: {rfr != null ? fmtPct(rfr) : '5.00%'}
        </span>
      </div>

      <div className="var-grid">
        {/* Returns */}
        <div className="var-card" style={{ borderTop: '2px solid #22c55e' }}>
          <div className="var-card-title">Returns</div>
          <MetricRow label="Total Return"        value={totalReturn} color={negColor(m?.totalReturn)} />
          <MetricRow label="Ann. Return (CAGR)"  value={annReturn}   color={negColor(m?.annReturn)} />
          <MetricRow label="Bmk Ann. Return"     value={bmkReturn}   color={benchmarkOn ? negColor(m?.bmkAnnReturn) : undefined} />
        </div>

        {/* Risk-Adjusted */}
        <div className="var-card" style={{ borderTop: '2px solid #3b82f6' }}>
          <div className="var-card-title">Risk-Adjusted</div>
          <MetricRow label="Sharpe Ratio"  value={sharpe}  color={negColor(m?.sharpe)} />
          <MetricRow label="Sortino Ratio" value={sortino} color={negColor(m?.sortino)} />
          <MetricRow label="Calmar Ratio"  value={calmar}  color={negColor(m?.calmar)} />
        </div>

        {/* Drawdown */}
        <div className="var-card" style={{ borderTop: '2px solid #f87171' }}>
          <div className="var-card-title">Drawdown</div>
          <MetricRow label="Max Drawdown"     value={maxDD}  color={m?.maxDD     > 0 ? '#f87171' : undefined} />
          <MetricRow label="Current Drawdown" value={currDD} color={m?.currentDD > 0 ? '#f87171' : undefined} />
        </div>

        {/* Market */}
        <div className="var-card" style={{ borderTop: '2px solid #f59e0b' }}>
          <div className="var-card-title">Market</div>
          <MetricRow label="Beta"          value={beta}  color={negColor(m?.beta)} />
          <MetricRow label="Alpha"         value={alpha} color={negColor(m?.alpha)} />
          <MetricRow label="Info. Ratio"   value={ir}    color={negColor(m?.ir)} />
          <MetricRow label="Tracking Error" value={te} />
          {!benchmarkOn && (
            <div style={{ fontSize: 9, color: 'var(--muted)', fontStyle: 'italic', marginTop: '.35rem' }}>
              Enable benchmark in chart settings to compute market metrics.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
