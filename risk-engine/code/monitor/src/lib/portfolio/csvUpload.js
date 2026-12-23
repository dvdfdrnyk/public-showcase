// Per-row historical-returns CSV upload. Beta 6 source: loadCsv (line 3447).
//
// Pure parser. The PositionRow component owns the FileReader + the call to
// the store's setCsvReturns action; this module only turns text into a
// validated Float64Array.
//
// Tolerant of either single-column (one return per line) or comma-separated
// payloads — Beta 6 splits on [\r\n,]+ so the same file can mix both.
// Non-numeric tokens (headers, blank cells) are silently dropped.

/** Minimum sample size — Beta 6 line 3458. Below this, downstream histVaR
 *  produces noise rather than a useful tail estimate. */
export const MIN_RETURNS = 30;

/**
 * Parse a CSV/text payload of historical returns.
 *
 * @param {string} text  raw file contents
 * @returns {{ ok: true, returns: Float64Array }
 *         | { ok: false, error: 'EMPTY' | 'TOO_FEW_VALUES', count: number }}
 */
export function parseReturnsCsv(text) {
  if (text == null || typeof text !== 'string') {
    return { ok: false, error: 'EMPTY', count: 0 };
  }
  const vals = text
    .split(/[\r\n,]+/)
    .map(s => s.trim())
    .filter(s => s !== '')
    .map(Number)
    // Number.isFinite drops NaN AND Infinity — Beta 6 only filtered NaN, but
    // an Infinity slipping into csvReturns would cascade NaN through every
    // downstream VaR computation (`(infinity - mean)²`).
    .filter(Number.isFinite);

  if (vals.length === 0)            return { ok: false, error: 'EMPTY',          count: 0 };
  if (vals.length < MIN_RETURNS)    return { ok: false, error: 'TOO_FEW_VALUES', count: vals.length };
  return { ok: true, returns: Float64Array.from(vals) };
}
