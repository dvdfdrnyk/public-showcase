// Pure SVG geometry helpers. UI-only; no compute / no store / no DOM access.
// Extracted from lib/risk/credit.js as part of Phase D.3a — the risk module
// itself is slated for atomic deletion in D.3b once D.3a's UI rewires land,
// but arcPath is pure UI-arithmetic that the CreditDashboard hero arc still
// needs. It carried the Beta-6 line ref forward from credit.js.

/**
 * SVG path string for one segment of the half-circle credit hero arc.
 * Beta 6 line 6774.
 *
 * Arc spans the upper semicircle from `Math.PI` to `0`. `startFrac` and
 * `endFrac` are 0..1 fractions along that sweep.
 *
 * @param {number} cx          centre x
 * @param {number} cy          centre y
 * @param {number} r           radius
 * @param {number} startFrac   0..1 sweep start
 * @param {number} endFrac     0..1 sweep end (> startFrac, else empty path)
 * @returns {string} SVG path d-attribute string
 */
export function arcPath(cx, cy, r, startFrac, endFrac) {
  if (endFrac <= startFrac + 0.001) return '';
  const sa = Math.PI - startFrac * Math.PI;
  const ea = Math.PI - endFrac   * Math.PI;
  const x1 = cx + r * Math.cos(sa);
  const y1 = cy - r * Math.sin(sa);
  const x2 = cx + r * Math.cos(ea);
  const y2 = cy - r * Math.sin(ea);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${(endFrac - startFrac) > 0.5 ? 1 : 0} 0 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}
