// Dynamic loader for Plotly. Each chart component awaits this in its mount
// effect so plotly.js-dist-min ships as a separate Vite chunk instead of
// inflating the main bundle (~5 MB unminified, ~1.5 MB gzipped pre-split).
//
// The promise is cached so the second + subsequent callers resolve on the
// next microtask without a network or parse round-trip. First-paint JS no
// longer includes Plotly; the chunk loads on demand when the first chart
// effect runs (typically when the user opens the Correlation Matrix card on
// Setup, switches to Dashboard, or expands Position Price Paths).

let cached = null;

export function loadPlotly() {
  if (!cached) {
    cached = import('plotly.js-dist-min').then(m => m.default || m);
  }
  return cached;
}
