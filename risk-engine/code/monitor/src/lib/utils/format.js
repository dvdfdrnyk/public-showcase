// Display formatters mirroring Beta 6's fmt$, fmtPct, fmtPct2, fmtSign
// (defined inline at various call sites; centralised here for the React port).

export const fmt$ = (v, opts = {}) => {
  const { sign = false, decimals = 2 } = opts;
  if (v == null || !Number.isFinite(v)) return '—';
  const abs  = Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  });
  if (sign) return v >= 0 ? `+$${abs}` : `−$${abs}`;
  return v < 0 ? `−$${abs}` : `$${abs}`;
};

export const fmtPct  = (v, decimals = 2) =>
  v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(decimals)}%`;

export const fmtPct2 = (v) => fmtPct(v, 2);

export const fmtSign = (v) => (v >= 0 ? '+' : '−');

// Compact USD formatter used in chart axes / sparkline badges.
export const fmt$Compact = (v) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
};
