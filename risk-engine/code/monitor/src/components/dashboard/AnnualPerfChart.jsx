// Beta 6 lines 1724-1730 (markup) + _updateAnnualChart (line 7452).
// Stacked: portfolio MV (top, ~200px) + credit limit (bottom, ~160px).
// Updates on day-boundary (sim.annualPortPath length change). Plotly.react
// each time — series tops out at 252 points so a full redraw is fine.

import { useEffect, useRef } from 'react';
import { useStore } from '../../store/index.js';
import { darkLayout, PLOTLY_CONFIG } from '../../lib/utils/plotly-theme.js';
import { loadPlotly } from '../../lib/utils/plotly-loader.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

function buildPortLayout() {
  return darkLayout({
    height: 200,
    margin: { t: 4, b: 28, l: 60, r: 8 },
    xaxis:  { tickmode: 'array', tickvals: [], ticktext: [], range: [0, 252] },
    yaxis:  { tickformat: ',.0f', tickprefix: '$' },
  });
}

function buildCreditLayout() {
  return darkLayout({
    height: 160,
    margin: { t: 4, b: 28, l: 60, r: 8 },
    xaxis:  { tickmode: 'array', tickvals: [], ticktext: [], range: [0, 252] },
    yaxis:  { tickformat: ',.0f', tickprefix: '$' },
  });
}

// Tick labels: every 5 days = "Day N / WkN" (Beta 6 line 7460).
function axisTicks(maxDay) {
  const last = Math.max(252, maxDay);
  const tickvals = [];
  const ticktext = [];
  for (let d = 5; d <= last; d += 5) {
    tickvals.push(d);
    ticktext.push(`Day ${d}<br>Wk${Math.round(d / 5)}`);
  }
  return { tickvals, ticktext };
}

export default function AnnualPerfChart() {
  const portRef    = useRef(null);
  const creditRef  = useRef(null);
  const portInit   = useRef(false);
  const creditInit = useRef(false);

  const portPath   = useStore(s => s.sim.annualPortPath);
  const creditPath = useStore(s => s.sim.annualCreditPath);
  const isActive   = useStore(s => s.sim.running || s.sim.paused);

  const havePort = portPath.length >= 1;

  // Portfolio MV chart
  useEffect(() => {
    if (!portRef.current || !havePort) return;
    const el = portRef.current;
    const xs = portPath.map(p => p.day);
    const ys = portPath.map(p => p.mv);
    const trace = {
      x: xs, y: ys,
      type: 'scatter', mode: 'lines',
      name: 'Portfolio MV',
      line: { color: '#fff', width: 1.5 },
      hovertemplate: 'Day %{x}<br>$%{y:,.0f}<extra></extra>',
    };
    const { tickvals, ticktext } = axisTicks(xs[xs.length - 1] ?? 0);
    const layout = buildPortLayout();
    layout.xaxis.tickvals = tickvals;
    layout.xaxis.ticktext = ticktext;
    let cancelled = false;
    loadPlotly().then(Plotly => {
      if (cancelled) return;
      if (!portInit.current) {
        Plotly.newPlot(el, [trace], layout, PLOTLY_CONFIG);
        portInit.current = true;
      } else {
        Plotly.react(el, [trace], layout);
      }
    });
    return () => { cancelled = true; };
  }, [portPath, havePort]);

  // Credit limit chart
  useEffect(() => {
    if (!creditRef.current || creditPath.length < 1) return;
    const el = creditRef.current;
    const xs = creditPath.map(p => p.day);
    const ys = creditPath.map(p => p.credit);
    const trace = {
      x: xs, y: ys,
      type: 'scatter', mode: 'lines',
      name: 'Credit Limit',
      line: { color: '#3b82f6', width: 1.5 },
      hovertemplate: 'Day %{x}<br>$%{y:,.0f}<extra></extra>',
    };
    const { tickvals, ticktext } = axisTicks(xs[xs.length - 1] ?? 0);
    const layout = buildCreditLayout();
    layout.xaxis.tickvals = tickvals;
    layout.xaxis.ticktext = ticktext;
    let cancelled = false;
    loadPlotly().then(Plotly => {
      if (cancelled) return;
      if (!creditInit.current) {
        Plotly.newPlot(el, [trace], layout, PLOTLY_CONFIG);
        creditInit.current = true;
      } else {
        Plotly.react(el, [trace], layout);
      }
    });
    return () => { cancelled = true; };
  }, [creditPath]);

  // Cleanup on unmount.
  useEffect(() => () => {
    if (portInit.current && portRef.current) {
      const el = portRef.current;
      loadPlotly().then(P => P.purge(el));
    }
    if (creditInit.current && creditRef.current) {
      const el = creditRef.current;
      loadPlotly().then(P => P.purge(el));
    }
    portInit.current = false;
    creditInit.current = false;
  }, []);

  if (!isActive && portPath.length === 0) return null;

  return (
    <ProfilerWrap id="AnnualPerfChart">
    <div className="section-card" style={{ marginTop: '1rem' }}>
      <div className="section-title">Annual Performance</div>
      {!havePort ? (
        <div style={{
          height: 60, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'var(--serif)', fontStyle: 'italic', color: 'var(--faint)', fontSize: 11,
        }}>
          Start simulation to populate annual chart
        </div>
      ) : (
        <>
          <div ref={portRef}   style={{ height: 200, width: '100%' }} />
          <div ref={creditRef} style={{ height: 160, width: '100%' }} />
        </>
      )}
    </div>
    </ProfilerWrap>
  );
}
