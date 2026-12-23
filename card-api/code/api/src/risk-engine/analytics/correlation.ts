// Correlation-heatmap data — tickers (axis labels) + the N×N z-matrix used by
// the dev/ops monitor's CorrHeatmapCard render path.
//
// Ports 4. Code/risk-engine/backend/src/analytics/correlation.js (Beta-6 line
// 9152, `renderCorrHeatmap` → `computeCorrHeatmapData`). Lifted verbatim for
// 08-11 monitor parity (restores POST /api/analytics/correlation that 08-05's
// sim-only control-surface port left behind).
//
// Pure + request-driven: the frontend original read positions/params from the
// store; this takes them as plain inputs (same pure subset). Falls back to
// equicorrelation (ρ off-diagonal, 1 on the diagonal) when corrMatrix is null.

const ANNOTATION_THRESHOLD = 10; // cell labels only when N ≤ 10

export interface CorrHeatmapArgs {
  positions: Array<{ ticker?: string }>;
  params: { corrMatrix: number[][] | null; rho: number };
}

export interface CorrHeatmapData {
  tickers: string[];
  z: number[][];
  showAnnotations: boolean;
  /** true when N ≥ 2 (the equicorrelation fallback note is only meaningful then) */
  showFallbackNote: boolean;
}

/**
 * Compute the heatmap data. Returns null when there are no positions.
 */
export function computeCorrHeatmapData({ positions, params }: CorrHeatmapArgs): CorrHeatmapData | null {
  const n = positions.length;
  if (n === 0) return null;

  const tickers = positions.map((p) => p.ticker || '—');
  const corrMat = params.corrMatrix;
  const rho = params.rho;

  const z: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    const row: number[] = new Array(n);
    for (let j = 0; j < n; j++) {
      row[j] = corrMat ? corrMat[i][j] : i === j ? 1.0 : rho;
    }
    z[i] = row;
  }

  return {
    tickers,
    z,
    showAnnotations: n <= ANNOTATION_THRESHOLD,
    showFallbackNote: n >= 2,
  };
}
