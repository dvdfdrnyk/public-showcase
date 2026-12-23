// Beta 6 lines 2087-2092 (markup) + drawdown chart in updatePerfDash
// (line 9768). Underwater drawdown line, filled red.

import { useEffect, useRef } from 'react';
import { useStore } from '../../store/index.js';
import { darkLayout, PLOTLY_CONFIG } from '../../lib/utils/plotly-theme.js';
import { loadPlotly } from '../../lib/utils/plotly-loader.js';

function buildLayout(minDD) {
  return darkLayout({
    height: 160,
    margin: { t: 4, b: 28, l: 48, r: 8 },
    yaxis:  {
      tickformat: '.1f',
      ticksuffix: '%',
      // Beta 6 line 9786: keep at least a small zero buffer at the top.
      range: [Math.min(minDD * 1.1, -0.1), 2],
    },
  });
}

export default function DrawdownChartCard() {
  const ref         = useRef(null);
  const initialized = useRef(false);

  const dailyRows   = useStore(s => s.sim.dailyRows);
  const perfMetrics = useStore(s => s.cache.perfMetrics);

  // D.3a — cache.perfMetrics is written by backend analytics listener on
  // day_boundary (attach order: risk → portfolio → analytics so analytics
  // sees portfolio's dailyRows write). drawdownSeries lives on the cache
  // object alongside annReturn / annVol / sharpe / etc.
  const series = perfMetrics?.drawdownSeries ?? null;
  const points = series?.length ?? 0;
  const enough = points >= 2;

  useEffect(() => {
    if (!enough || !ref.current) {
      if (initialized.current && ref.current) {
        const el = ref.current;
        loadPlotly().then(P => P.purge(el));
        initialized.current = false;
      }
      return;
    }
    const el = ref.current;
    const xs = dailyRows.map((_, i) => i + 1);
    const minDD = Math.min(...series);
    const trace = {
      x: xs, y: series,
      type: 'scatter', mode: 'lines',
      name: 'Drawdown',
      line: { color: '#f87171', width: 1.5 },
      fill: 'tozeroy',
      fillcolor: 'rgba(220,38,38,.2)',
      hovertemplate: 'Day %{x}<br>DD: %{y:.2f}%<extra></extra>',
    };
    const layout = buildLayout(minDD);
    let cancelled = false;
    loadPlotly().then(Plotly => {
      if (cancelled) return;
      if (!initialized.current) {
        Plotly.newPlot(el, [trace], layout, PLOTLY_CONFIG);
        initialized.current = true;
      } else {
        Plotly.react(el, [trace], layout);
      }
    });
    return () => { cancelled = true; };
  }, [dailyRows, enough, series]);

  useEffect(() => () => {
    if (initialized.current && ref.current) {
      const el = ref.current;
      loadPlotly().then(P => P.purge(el));
      initialized.current = false;
    }
  }, []);

  return (
    <div className="section-card">
      <div className="section-title">Drawdown (%)</div>
      {!enough ? (
        <div style={{
          height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'var(--muted)', fontSize: 12,
        }}>
          Awaiting simulation data…
        </div>
      ) : (
        <div ref={ref} style={{ height: 160, width: '100%' }} />
      )}
    </div>
  );
}
