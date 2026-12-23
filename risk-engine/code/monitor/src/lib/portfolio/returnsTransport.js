// Decides which per-position historical-returns ride a request body.
//
// 2026-06-18 reconstruction: the backend rebuilds per-position returns server-side
// at sim-start (correlation matrix + csvReturns) BY TICKER from the market-data
// layer, so a ticker-fetched position's csvReturns (~500 values each) no longer
// need to be sent — dropping them is the 256 KB-cap 413 unblock for 15+ position
// sims. BUT a CUSTOM CSV upload has no market-data source, so those returns MUST
// still be shipped (the user deliberately provided them).
//
// Discriminator: the EXPLICIT `csvUploaded` provenance flag, set true only by the
// CSV-upload path (PositionRow.jsx → setCsvReturns(id, returns, null, true)) and
// false by a ticker fetch (lib/api/tickers.js). An earlier version inferred this
// from "has csvReturns but no csvTimestamps", but that mis-fires after the backend
// repopulates ticker-fetched csvReturns server-side at sim-start (no timestamps)
// and that snapshot round-trips into the store via applySimSnapshot — on the next
// run those would be re-sent and blow the 256 KB cap (the re-run 413). The flag is
// immune to that round-trip.

/**
 * @param {{csvReturns?: any, csvUploaded?: boolean}} pos
 * @returns {boolean} true when the position carries deliberately-uploaded returns
 *   (a CSV upload, not a ticker fetch / server repopulation).
 */
export function isCustomUploadedReturns(pos) {
  const hasReturns = !!pos?.csvReturns && (pos.csvReturns.length ?? 0) > 0;
  return pos?.csvUploaded === true && hasReturns;
}

/**
 * Map a positions array for transport: preserve custom CSV-uploaded returns
 * (sent as a plain array — compact JSON that parses straight to number[]
 * server-side) and strip ticker-fetched returns (the server reconstructs those
 * by ticker). Positions with no returns are passed through with the fields
 * removed (no-op).
 *
 * @param {object[]} positions
 * @returns {object[]}
 */
export function stripTickerReturns(positions) {
  return (positions ?? []).map((p) => {
    if (isCustomUploadedReturns(p)) {
      // Preserve the custom series; drop csvTimestamps (uploads have none).
      // eslint-disable-next-line no-unused-vars
      const { csvTimestamps, ...rest } = p;
      return { ...rest, csvReturns: Array.from(p.csvReturns) };
    }
    // eslint-disable-next-line no-unused-vars
    const { csvReturns, csvTimestamps, ...rest } = p;
    return rest;
  });
}
