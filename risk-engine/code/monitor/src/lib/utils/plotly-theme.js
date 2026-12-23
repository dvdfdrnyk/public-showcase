// Shared Plotly layout fragments for the dark-theme charts. Beta 6 had
// these inlined per-chart; the React port centralises so a future theme
// change (e.g. light mode) is one file.

export const PLOTLY_CONFIG = {
  displayModeBar: false,
  responsive:     true,
};

const AXIS = {
  gridcolor:     'rgba(255,255,255,.05)',
  zerolinecolor: 'rgba(255,255,255,.05)',
  linecolor:     '#2a2a2a',
  tickfont:      { size: 9, color: '#888', family: 'Arial' },
  color:         'rgba(255,255,255,.5)',
};

/**
 * Default dark layout. Pass `overrides` to merge per-chart fields.
 * Note: shallow-merges xaxis/yaxis — caller's keys win.
 */
export function darkLayout(overrides = {}) {
  const { xaxis = {}, yaxis = {}, ...rest } = overrides;
  return {
    paper_bgcolor: 'transparent',
    plot_bgcolor:  '#0c0c0c',
    font:          { family: 'Arial', color: '#666', size: 10 },
    showlegend:    false,
    hovermode:     'x unified',
    hoverlabel:    {
      bgcolor:     '#111',
      bordercolor: '#333',
      font:        { size: 10, color: '#ccc', family: 'Arial' },
    },
    xaxis: { ...AXIS, ...xaxis },
    yaxis: { ...AXIS, ...yaxis },
    ...rest,
  };
}
