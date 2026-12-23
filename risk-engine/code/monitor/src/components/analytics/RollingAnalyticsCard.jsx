// Beta 6 lines 2094-2108 (markup) + rolling charts in updatePerfDash
// (line 9800+). Two stacked line charts: Rolling Sharpe + Rolling Vol.

import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/index.js';
import { darkLayout, PLOTLY_CONFIG } from '../../lib/utils/plotly-theme.js';
import { loadPlotly } from '../../lib/utils/plotly-loader.js';

const WINDOWS = [20, 63, 126];
const DEFAULT_ROLLING_WINDOW = 20;
const TRADING_DAYS = 252;

// Inlined rolling Sharpe + Vol over a sliding window. Beta 6 line 9675 —
// kept client-side because the window picker is UI-interactive (rolling re-
// compute on every pill click would otherwise cost a round-trip). The
// underlying per-day log returns are backend-computed and read from
// cache.perfMetrics.pRets — only the windowed aggregation is local.
function rollingMetrics(pRets, window, rfr, dailyRows) {
  const out = { sharpe: [], vol: [] };
  if (!pRets || pRets.length < window) return out;
  for (let i = window; i <= pRets.length; i++) {
    const slice = pRets.slice(i - window, i);
    let sum = 0;
    for (const r of slice) sum += r;
    const mean = sum / window;
    let vSum = 0;
    for (const r of slice) vSum += (r - mean) ** 2;
    const vari = vSum / (window - 1);
    const aVol = Math.sqrt(vari * TRADING_DAYS);
    const aRet = mean * TRADING_DAYS;
    out.sharpe.push(aVol > 0 ? (aRet - rfr) / aVol : 0);
    out.vol.push(aVol);
    void dailyRows;
  }
  return out;
}

function buildLayout({ ticksuffix = '', tickformat = '.2f' } = {}) {
  return darkLayout({
    height: 140,
    margin: { t: 4, b: 28, l: 48, r: 8 },
    yaxis:  { tickformat, ticksuffix },
  });
}

export default function RollingAnalyticsCard() {
  const [window, setWindow] = useState(DEFAULT_ROLLING_WINDOW);

  const sharpeRef    = useRef(null);
  const volRef       = useRef(null);
  const sharpeInit   = useRef(false);
  const volInit      = useRef(false);

  const dailyRows  = useStore(s => s.sim.dailyRows);
  const rfr        = useStore(s => s.params.rfr);
  const perfMetrics = useStore(s => s.cache.perfMetrics);

  // D.3a — cache.perfMetrics.pRets are backend-computed daily log returns
  // (analytics day_boundary handler). Rolling Sharpe + Vol over the
  // UI-picked window stay client-side because the picker is interactive
  // (round-tripping per pill click would be wasteful).
  const rolling = perfMetrics?.pRets
    ? rollingMetrics(perfMetrics.pRets, window, rfr ?? 0.05, dailyRows)
    : null;
  const points = rolling?.sharpe?.length ?? 0;
  const enough = points >= 1;

  // Rolling Sharpe
  useEffect(() => {
    if (!enough || !sharpeRef.current) {
      if (sharpeInit.current && sharpeRef.current) {
        const el = sharpeRef.current;
        loadPlotly().then(P => P.purge(el));
        sharpeInit.current = false;
      }
      return;
    }
    const el = sharpeRef.current;
    const xs = rolling.sharpe.map((_, i) => window + i);
    const trace = {
      x: xs, y: rolling.sharpe,
      type: 'scatter', mode: 'lines',
      name: 'Rolling Sharpe',
      line: { color: '#3b82f6', width: 1.5 },
      hovertemplate: 'Day %{x}<br>Sharpe: %{y:.2f}<extra></extra>',
    };
    const layout = buildLayout();
    let cancelled = false;
    loadPlotly().then(Plotly => {
      if (cancelled) return;
      if (!sharpeInit.current) {
        Plotly.newPlot(el, [trace], layout, PLOTLY_CONFIG);
        sharpeInit.current = true;
      } else {
        Plotly.react(el, [trace], layout);
      }
    });
    return () => { cancelled = true; };
  }, [rolling, window, enough]);

  // Rolling Vol
  useEffect(() => {
    if (!enough || !volRef.current) {
      if (volInit.current && volRef.current) {
        const el = volRef.current;
        loadPlotly().then(P => P.purge(el));
        volInit.current = false;
      }
      return;
    }
    const el = volRef.current;
    const xs = rolling.vol.map((_, i) => window + i);
    // Annualised vol → percent for display.
    const ys = rolling.vol.map(v => v * 100);
    const trace = {
      x: xs, y: ys,
      type: 'scatter', mode: 'lines',
      name: 'Rolling Vol',
      line: { color: '#f59e0b', width: 1.5 },
      hovertemplate: 'Day %{x}<br>Vol: %{y:.1f}%<extra></extra>',
    };
    const layout = buildLayout({ tickformat: '.1f', ticksuffix: '%' });
    let cancelled = false;
    loadPlotly().then(Plotly => {
      if (cancelled) return;
      if (!volInit.current) {
        Plotly.newPlot(el, [trace], layout, PLOTLY_CONFIG);
        volInit.current = true;
      } else {
        Plotly.react(el, [trace], layout);
      }
    });
    return () => { cancelled = true; };
  }, [rolling, window, enough]);

  // Cleanup on unmount.
  useEffect(() => () => {
    if (sharpeInit.current && sharpeRef.current) {
      const el = sharpeRef.current;
      loadPlotly().then(P => P.purge(el));
    }
    if (volInit.current && volRef.current) {
      const el = volRef.current;
      loadPlotly().then(P => P.purge(el));
    }
    sharpeInit.current = false;
    volInit.current    = false;
  }, []);

  const insufficientMsg = `Insufficient data — ${window}d of simulation required`;

  return (
    <div className="section-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.6rem' }}>
        <div className="section-title" style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>
          Rolling Analytics
        </div>
        <div className="analytics-pills">
          {WINDOWS.map(w => (
            <button
              key={w}
              type="button"
              className={`a-pill ${window === w ? 'active' : ''}`}
              onClick={() => setWindow(w)}
            >{w}d</button>
          ))}
        </div>
      </div>

      {!enough ? (
        <>
          <div style={{
            height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--muted)', fontSize: 12, textAlign: 'center',
          }}>Sharpe — {insufficientMsg}</div>
          <div style={{
            height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--muted)', fontSize: 12, textAlign: 'center', marginTop: '.4rem',
          }}>Vol — {insufficientMsg}</div>
        </>
      ) : (
        <>
          <div ref={sharpeRef} style={{ height: 140, width: '100%' }} />
          <div ref={volRef}    style={{ height: 140, width: '100%', marginTop: '.4rem' }} />
        </>
      )}
    </div>
  );
}
