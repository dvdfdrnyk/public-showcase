// Beta 6 lines 1499-1511 (markup) + renderCorrHeatmap (line 9152).
// Plotly heatmap of the pairwise correlation matrix. Hidden when there are
// no positions. Updates on positions / params.rho / params.corrMatrix change.

import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/index.js';
import { computeCorrHeatmapDataRemote } from '../../lib/api/analytics.js';
import { PLOTLY_CONFIG } from '../../lib/utils/plotly-theme.js';
import { loadPlotly } from '../../lib/utils/plotly-loader.js';

const ANNOTATION_THRESHOLD = 10;

function buildLayout(n) {
  return {
    paper_bgcolor: 'transparent',
    plot_bgcolor:  'transparent',
    margin:        { t: 20, r: 10, b: 60, l: 60 },
    xaxis:         { side: 'bottom', tickfont: { size: 9, color: '#888' }, autorange: true },
    yaxis:         { autorange: 'reversed', tickfont: { size: 9, color: '#888' } },
    font:          { family: 'Arial', color: '#666' },
  };
}

function buildTrace({ tickers, z }) {
  return {
    type: 'heatmap',
    z,
    x: tickers,
    y: tickers,
    colorscale: [[0, '#dc2626'], [0.5, '#1a1a1a'], [1, '#ffffff']],
    zmin: -1,
    zmax: 1,
    colorbar: {
      thickness: 8,
      len:       0.8,
      tickfont:  { size: 8, color: '#888' },
    },
    hovertemplate: '%{y} / %{x}: %{z:.2f}<extra></extra>',
  };
}

function buildAnnotations(tickers, z) {
  const out = [];
  for (let i = 0; i < tickers.length; i++) {
    for (let j = 0; j < tickers.length; j++) {
      out.push({
        x: tickers[j], y: tickers[i],
        text: z[i][j].toFixed(2),
        showarrow: false,
        font: {
          size:  9,
          color: z[i][j] > 0.5 ? '#111' : '#ccc',
          family: 'Arial',
        },
      });
    }
  }
  return out;
}

export default function CorrHeatmapCard() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const ref = useRef(null);
  const initialized = useRef(false);

  // Subscribe to the inputs that drive heatmap content.
  const positions    = useStore(s => s.positions);
  const rho          = useStore(s => s.params.rho);
  const corrMat      = useStore(s => s.params.corrMatrix);
  const histLookback = useStore(s => s.params.histLookback);

  // D.3a — POST /api/analytics/correlation on input change. Backend's
  // computeCorrHeatmapData runs over positions + params; result is the same
  // shape the local compute used to return. Pre-D.3a this ran locally.
  useEffect(() => {
    if (positions.length === 0) {
      setData(null);
      return;
    }
    let cancelled = false;
    computeCorrHeatmapDataRemote({ positions, params: { corrMatrix: corrMat, rho, histLookback } })
      .then(result => { if (!cancelled) setData(result); })
      .catch(err => {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] computeCorrHeatmapDataRemote failed:', err);
        if (!cancelled) setData(null);
      });
    return () => { cancelled = true; };
  }, [positions, rho, corrMat, histLookback]);

  useEffect(() => {
    // Only mount when expanded — keeps Plotly off the page until needed.
    if (!open || !ref.current || !data) {
      // Clean up if the user collapses the card or empties positions.
      if (initialized.current && ref.current) {
        const el = ref.current;
        loadPlotly().then(P => P.purge(el));
        initialized.current = false;
      }
      return;
    }

    const el = ref.current;
    const n  = data.tickers.length;
    el.style.height = `${Math.max(200, n * 40)}px`;

    const layout = {
      ...buildLayout(n),
      annotations: data.showAnnotations ? buildAnnotations(data.tickers, data.z) : [],
    };

    let cancelled = false;
    loadPlotly().then(Plotly => {
      if (cancelled) return;
      if (!initialized.current) {
        Plotly.newPlot(el, [buildTrace(data)], layout, PLOTLY_CONFIG);
        initialized.current = true;
      } else {
        Plotly.react(el, [buildTrace(data)], layout);
      }
    });
    return () => { cancelled = true; };
    // Run on data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data]);

  // Cleanup on unmount.
  useEffect(() => () => {
    if (initialized.current && ref.current) {
      const el = ref.current;
      loadPlotly().then(P => P.purge(el));
      initialized.current = false;
    }
  }, []);

  if (positions.length === 0) return null;

  return (
    <div className="section-card" style={{ marginTop: '1rem' }}>
      <div
        className="section-title"
        style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '.4rem' }}
        onClick={() => setOpen(o => !o)}
      >
        Historical Correlation Matrix
        <span style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1, transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>
      </div>

      {open && (
        <div style={{ marginTop: '.45rem' }}>
          <div ref={ref} style={{ height: 200 }} />
          {data?.showFallbackNote && (
            <p className="info-note" style={{ marginTop: '.4rem', fontStyle: 'italic' }}>
              Parametric: variance-covariance with pairwise historical correlations
              (ρ slider used for tickers without fetched data).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
