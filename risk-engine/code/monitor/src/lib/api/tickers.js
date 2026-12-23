// Replaces Beta 6 fetchTickerData() (line 3127) — instead of public CORS
// proxies, hits the Node backend's /api/tickers/:symbol endpoint.
//
// Module-scoped cache mirrors Beta 6's `_tickerCache` Map (line 3128). Used
// by:
//   - The setup tab's per-row ticker fetch on blur
//   - The correlation matrix builder at sim start (via getLogReturns)
//   - The historical-sim VaR fallback (via cache.embeddedReturns isn't this;
//     histVaR reads csvReturns off positions, populated via setCsvReturns).

import { apiGet, ApiError } from './client.js';
import { useStore } from '../../store/index.js';

const _cache = new Map();    // `${ticker}_${range}` → payload
const _inflight = new Map(); // `${ticker}_${range}` → Promise — dedup concurrent calls

function key(ticker, range) {
  return `${(ticker || '').toUpperCase()}_${range}`;
}

/**
 * Raw ticker fetch. Caches by (ticker, range) — repeat calls are O(1).
 * Concurrent calls for the same key share a single in-flight Promise.
 *
 * @param {string} ticker
 * @param {'1y'|'2y'|'5y'} range
 * @returns {Promise<{drift:number, vol:number, lastClose:number, logReturns:number[], adjClose:number[], timestamps:number[]}>}
 */
export function fetchTickerData(ticker, range = '2y') {
  const k = key(ticker, range);
  if (_cache.has(k)) return Promise.resolve(_cache.get(k));
  if (_inflight.has(k)) return _inflight.get(k);

  const p = apiGet(`/tickers/${encodeURIComponent(ticker)}?range=${encodeURIComponent(range)}`)
    .then(payload => {
      _cache.set(k, payload);
      return payload;
    })
    .finally(() => { _inflight.delete(k); });

  _inflight.set(k, p);
  return p;
}

/** Cached lookup of historical log returns; `null` if not yet fetched. */
export function getCachedLogReturns(ticker, range) {
  return _cache.get(key(ticker, range))?.logReturns ?? null;
}

/** Full cached payload for a (ticker, range) pair, or null. Used by the
 *  CSV export module to read adjClose + timestamps. */
export function getCachedTickerData(ticker, range) {
  return _cache.get(key(ticker, range)) ?? null;
}

/** Drop all cache entries — used by Refresh All on the Setup tab. */
export function clearTickerCache() {
  _cache.clear();
  _inflight.clear();
}

// ── POSITION-AWARE FETCH ─────────────────────────────────────────────────

const ERROR_COPY = {
  INVALID_TICKER:    'Enter a valid ticker',
  DELISTED:          'Ticker has been delisted and no longer trades regularly',
  INSUFFICIENT_DATA: 'Not enough historical data for this ticker',
  NETWORK:           'Network error — could not fetch data',
  BAD_SYMBOL:        'Invalid ticker symbol',
  BAD_RANGE:         'Invalid lookback range',
  UPSTREAM_ERROR:    'Upstream data provider error — try again',
};

function userFacingError(err) {
  if (!(err instanceof ApiError)) return err?.message || 'Network error — could not fetch data';
  return ERROR_COPY[err.code] || err.message || 'Network error — could not fetch data';
}

/**
 * The price a successful fetch writes onto a position: the latest close,
 * rounded to cents. `null` when the payload has no usable close (the position
 * then keeps its own price).
 */
export function livePrice(r) {
  return Number.isFinite(r?.lastClose) && r.lastClose > 0
    ? Math.round(r.lastClose * 100) / 100
    : null;
}

/**
 * Fetch the live price of each ticker without touching the store, for a
 * preview of what loading those tickers will cost (Quick Load). Same cache as
 * fetchPositionData, so the load that follows reuses these responses.
 *
 * @param {string[]} tickers
 * @param {'1y'|'2y'|'5y'} range
 * @returns {Promise<Record<string, number>>} upper-cased ticker → price; a
 *   ticker whose fetch fails is left out
 */
export async function fetchLivePrices(tickers, range) {
  const syms = tickers.map(t => (t || '').trim().toUpperCase());
  const results = await Promise.allSettled(syms.map(t => fetchTickerData(t, range)));
  const prices = {};
  results.forEach((res, i) => {
    const price = res.status === 'fulfilled' ? livePrice(res.value) : null;
    if (price != null) prices[syms[i]] = price;
  });
  return prices;
}

/**
 * Fetch + apply Yahoo data for a single position. Mirrors Beta 6's
 * _applyTickerFetch (line 3179) + _applyFetchResult (line 3270): on success
 * writes `entryPrice` (the live close — Beta 6 `livePos.entryPrice = r.lastClose`
 * at line 3274 + the price-input fill at line 3191/3281), `drift`, `vol`,
 * `csvReturns`, `csvTimestamps`, sets `paramLocked = true`, clears `fetchError`.
 * On failure, sets `fetchError` to a user-facing message.
 *
 * @param {number} positionId
 * @param {string} ticker
 * @param {'1y'|'2y'|'5y'} range
 * @returns {Promise<void>}
 */
export async function fetchPositionData(positionId, ticker, range) {
  const store = useStore.getState();
  const t = (ticker || '').trim().toUpperCase();
  if (!t) return;

  try {
    const r = await fetchTickerData(t, range);
    // Race guard — if the user typed a different ticker after we issued
    // this request, ignore the stale response.
    const cur = useStore.getState().positions.find(p => p._id === positionId);
    if (!cur || (cur.ticker || '').toUpperCase() !== t) return;

    const patch = {
      drift:       r.drift,
      vol:         r.vol,
      paramLocked: true,
      fetchError:  null,
    };
    // Beta 6 _applyFetchResult (line 3274) / _applyTickerFetch (line 3191):
    // the live market close (`lastClose`, from Yahoo meta.regularMarketPrice)
    // is written to the position's price. Without this the position kept its
    // static preset price (or stayed empty for a manually-typed ticker), so
    // positions never reflected the live market price. Round to 2 dp to match
    // the Beta 6 price-input display (`.toFixed(2)`) and the manual onPriceBlur
    // rounding in PositionRow (see livePrice).
    const price = livePrice(r);
    if (price != null) patch.entryPrice = price;
    store.updatePosition(positionId, patch);
    if (Array.isArray(r.logReturns) && r.logReturns.length > 0) {
      store.setCsvReturns(positionId, r.logReturns, r.timestamps ?? null);
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
    const msg = userFacingError(err);
    const cur = useStore.getState().positions.find(p => p._id === positionId);
    if (!cur || (cur.ticker || '').toUpperCase() !== t) return;
    store.updatePosition(positionId, { fetchError: msg, paramLocked: false });
    throw err;
  }
}

// ── BENCHMARK FETCH ──────────────────────────────────────────────────────

/**
 * Fetch annualised drift + vol for the benchmark ticker. Mirrors Beta 6's
 * _fetchBenchmark (line 3223). Caller is responsible for committing μ/σ to
 * the store via setBenchMu / setBenchSigma — this helper only fetches and
 * surfaces a structured result so the UI can render fetching/error states.
 *
 * @param {string} ticker
 * @param {'1y'|'2y'|'5y'} range
 * @returns {Promise<{ok:true, drift:number, vol:number} | {ok:false, error:string}>}
 */
export async function fetchBenchmark(ticker, range = '2y') {
  const t = (ticker || '').trim().toUpperCase();
  if (!t) return { ok: false, error: ERROR_COPY.INVALID_TICKER };
  try {
    const r = await fetchTickerData(t, range);
    return { ok: true, drift: r.drift, vol: r.vol };
  } catch (err) {
    return { ok: false, error: userFacingError(err) };
  }
}
