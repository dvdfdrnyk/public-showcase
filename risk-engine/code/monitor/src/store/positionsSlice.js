// Positions slice — replaces direct mutations of Beta 6 `S.positions`.
// Position shape (verified against Beta 6 syncPositions(), line 3490):
//   { _id, ticker, entryPrice, shares, drift, vol, csvReturns, csvTimestamps, paramLocked, fetchError }
//
// In Beta 6, `_rowId` (line 3120) was a monotonic id minted by makeRow(). React owns position
// lifecycle directly now, so addPosition() mints the id and removePosition() drops it.

let _nextId = 1;
const newId = () => _nextId++;

/**
 * Mint a new position id without going through addPosition. Used by the
 * orders module when it needs to insert into store.positions AND extend
 * the sim slice's per-position arrays (sim.prices, sim.openPrices, …) in
 * one immer transaction.
 */
export const newPositionId = () => _nextId++;

const DEFAULT_DRIFT = 0.08;
const DEFAULT_VOL   = 0.25;

function makePosition(overrides = {}) {
  return {
    _id:           overrides._id ?? newId(),
    ticker:        overrides.ticker        ?? '',
    entryPrice:    overrides.entryPrice    ?? null,
    shares:        overrides.shares        ?? null,
    drift:         overrides.drift         ?? DEFAULT_DRIFT,
    vol:           overrides.vol           ?? DEFAULT_VOL,
    csvReturns:    overrides.csvReturns    ?? null,
    csvTimestamps: overrides.csvTimestamps ?? null,
    // True ONLY for a deliberate user CSV upload (no market-data source). Ticker
    // fetches leave it false. This is the provenance signal the transport layer
    // (lib/portfolio/returnsTransport.js) uses to decide whether csvReturns must
    // ride the request body — an explicit flag instead of the fragile "has
    // csvReturns but no csvTimestamps" heuristic, which mis-fires once the backend
    // repopulates ticker-fetched csvReturns server-side (no timestamps) and that
    // round-trips into the store via applySimSnapshot.
    csvUploaded:   overrides.csvUploaded   ?? false,
    paramLocked:   overrides.paramLocked   ?? false,
    fetchError:    overrides.fetchError    ?? null,
  };
}

export const createPositionsSlice = (set, get) => ({
  positions: [],

  // Add a single position. Returns the new _id so the caller can wire up DOM/CSV refs if needed.
  addPosition: (overrides = {}) => {
    const pos = makePosition(overrides);
    set(state => { state.positions.push(pos); });
    return pos._id;
  },

  removePosition: (id) => set(state => {
    state.positions = state.positions.filter(p => p._id !== id);
  }),

  // Patch any subset of fields on a position.
  updatePosition: (id, patch) => set(state => {
    const pos = state.positions.find(p => p._id === id);
    if (pos) Object.assign(pos, patch);
  }),

  // Convenience wrapper for ticker-fetch / CSV-upload code paths.
  // Beta 6 line 3197: pos.csvReturns = new Float64Array(r.logReturns)
  // `uploaded` marks provenance: true from the CSV-upload path, false (default)
  // from a ticker fetch — so a re-fetch clears a stale upload flag.
  setCsvReturns: (id, returns, timestamps = null, uploaded = false) => set(state => {
    const pos = state.positions.find(p => p._id === id);
    if (!pos) return;
    pos.csvReturns    = returns ? Float64Array.from(returns) : null;
    pos.csvTimestamps = timestamps;
    pos.csvUploaded   = uploaded;
  }),

  // Bulk replace — used by preset/generate load (Beta 6 lines 3968, 4026, 4973).
  // Each input may include or omit `_id`; missing ids get freshly minted.
  replaceAllPositions: (positions = []) => set(state => {
    state.positions = positions.map(p => makePosition(p));
  }),

  clearPositions: () => set(state => { state.positions = []; }),

  // Hard duplicate check — Beta 6 _tickerIsDuplicate (line 2796).
  // Returns true if `ticker` already exists on any other position.
  tickerIsDuplicate: (ticker, excludeId = null) => {
    const t = (ticker || '').trim().toUpperCase();
    if (!t) return false;
    return get().positions.some(
      p => p._id !== excludeId && (p.ticker || '').toUpperCase() === t,
    );
  },
});
