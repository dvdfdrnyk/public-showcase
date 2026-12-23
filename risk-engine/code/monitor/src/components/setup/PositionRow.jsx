// Single position entry row. Beta 6 source: makeRow() (line 3339) +
// _applyTickerFetch (line 3179).
//
// On ticker blur:
//   1. Skip if empty / unchanged from last successful fetch / duplicate
//   2. Show "Fetching…" label
//   3. fetchPositionData updates drift/vol/csvReturns on success or
//      writes fetchError on failure
//   4. Refresh button (shown on error) re-attempts the fetch

import { useState, useRef } from 'react';
import { useStore } from '../../store/index.js';
import { fetchPositionData, getCachedTickerData } from '../../lib/api/tickers.js';
import { exportTickerCsv } from '../../lib/export/csv.js';
import { parseReturnsCsv, MIN_RETURNS } from '../../lib/portfolio/csvUpload.js';

export default function PositionRow({ pos }) {
  const updatePosition    = useStore(s => s.updatePosition);
  const openRemoveConfirm = useStore(s => s.openRemoveConfirm);
  const setCsvReturns     = useStore(s => s.setCsvReturns);
  const tickerIsDup    = useStore(s => s.tickerIsDuplicate);
  const isSimActive    = useStore(s => s.sim.running || s.sim.paused);
  const lookback       = useStore(s => s.params.histLookback);
  const openOrderPanel = useStore(s => s.openOrderPanel);

  const [fetching, setFetching] = useState(false);
  const [csvMsg,   setCsvMsg]   = useState(null);     // { kind:'ok'|'err', text }
  const lastFetched = useRef(null);     // last successfully fetched ticker for this row
  const csvMsgTimer = useRef(null);

  // Beta 6: lock ticker/price during sim; only shares are editable (trim).
  const lockMain = isSimActive;

  const onTickerChange = (e) => {
    const v = (e.target.value || '').toUpperCase();
    updatePosition(pos._id, { ticker: v });
  };

  const doFetch = async (ticker) => {
    setFetching(true);
    try {
      await fetchPositionData(pos._id, ticker, lookback);
      lastFetched.current = ticker;
    } catch (_) {
      // fetchPositionData wrote fetchError on the position; component
      // re-renders to show it.
    } finally {
      setFetching(false);
    }
  };

  const onTickerBlur = () => {
    const t = (pos.ticker || '').trim().toUpperCase();
    if (!t) return;

    // Hard duplicate rule (Beta 6 line 3384).
    if (tickerIsDup(t, pos._id)) {
      updatePosition(pos._id, { fetchError: 'duplicate' });
      return;
    }
    if (pos.fetchError === 'duplicate') {
      updatePosition(pos._id, { fetchError: null });
    }

    // Skip if same ticker was already successfully fetched for this row.
    if (lastFetched.current === t && pos.drift != null && pos.vol != null) return;
    doFetch(t);
  };

  const onPriceChange = (e) => {
    const v = e.target.value === '' ? null : parseFloat(e.target.value);
    updatePosition(pos._id, { entryPrice: v });
  };

  const onPriceBlur = (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v) && v > 0) {
      updatePosition(pos._id, { entryPrice: Math.round(v * 100) / 100 });
    }
  };

  const onSharesChange = (e) => {
    const v = e.target.value === '' ? null : parseFloat(e.target.value);
    updatePosition(pos._id, { shares: v });
  };

  const flashCsvMsg = (msg) => {
    setCsvMsg(msg);
    clearTimeout(csvMsgTimer.current);
    csvMsgTimer.current = setTimeout(() => setCsvMsg(null), 4000);
  };

  // Beta 6 loadCsv (line 3447). Parser is pure (lib/portfolio/csvUpload.js);
  // this handler owns the FileReader call + the store write.
  const onCsvUp = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';                                       // allow re-import
    if (!file) return;

    let text;
    try { text = await file.text(); }
    catch { flashCsvMsg({ kind: 'err', text: 'Could not read file.' }); return; }

    const r = parseReturnsCsv(text);
    if (!r.ok) {
      flashCsvMsg({ kind: 'err', text: r.error === 'TOO_FEW_VALUES'
        ? `Need ≥ ${MIN_RETURNS} return values (got ${r.count}).`
        : 'No numeric values found in file.' });
      return;
    }
    setCsvReturns(pos._id, r.returns, null, true); // uploaded=true → custom provenance (rides the request body)
    flashCsvMsg({ kind: 'ok', text: `Loaded ${r.returns.length} daily returns.` });
  };

  const tickerDup = pos.fetchError === 'duplicate';
  const showError = pos.fetchError && pos.fetchError !== 'duplicate';
  const csvLoaded = pos.csvReturns && pos.csvReturns.length > 0;

  return (
    <div
      className={`pos-entry-wrap ${isSimActive ? 'active-in-sim' : ''}`}
      data-rid={pos._id}
      onClick={(e) => {
        // Beta 6 line 3367: click the row background (not inputs/buttons)
        // mid-sim to open the trade panel on Trim for this position.
        if (!isSimActive) return;
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT') return;
        openOrderPanel({ posId: pos._id, tab: 'trim' });
      }}
    >
      <div className="pos-entry-row" data-rid={pos._id}>
        <input
          type="text"
          className={`ticker-inp ${tickerDup ? 'ticker-dup-err' : ''}`}
          data-f="ticker"
          placeholder="AAPL"
          maxLength={10}
          value={pos.ticker ?? ''}
          readOnly={lockMain}
          onChange={onTickerChange}
          onBlur={onTickerBlur}
        />
        <input
          type="number"
          data-f="price"
          placeholder="0.00"
          min="0.01"
          step="0.01"
          value={pos.entryPrice ?? ''}
          readOnly={lockMain}
          onChange={onPriceChange}
          onBlur={onPriceBlur}
        />
        <input
          type="number"
          data-f="shares"
          placeholder="0"
          min="1"
          step="1"
          value={pos.shares ?? ''}
          onChange={onSharesChange}
        />
        <label
          className={`btn-csv-up ${csvLoaded ? 'loaded' : ''}`}
          title={csvLoaded
            ? `${pos.csvReturns.length} daily returns loaded — click to replace`
            : `Upload historical returns (.csv) — one return per line or comma-separated, ≥ ${MIN_RETURNS} values`}
          style={isSimActive ? { pointerEvents: 'none', opacity: 0.5 } : { cursor: 'pointer' }}
          // Beta 6 line 3367 click handler on the row background opens the
          // trade panel mid-sim — stop propagation so a CSV-upload click
          // doesn't accidentally trigger the trade panel too.
          onClick={(e) => e.stopPropagation()}
        >
          CSV
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            style={{ display: 'none' }}
            onChange={onCsvUp}
            disabled={isSimActive}
          />
        </label>
        <button
          className="btn-csv-dl"
          type="button"
          title={
            getCachedTickerData(pos.ticker, lookback)
              ? `Download ${pos.ticker} historical data`
              : 'Fetch historical data first (blur the ticker field)'
          }
          disabled={!getCachedTickerData(pos.ticker, lookback)}
          onClick={() => exportTickerCsv(pos.ticker)}
        >CSV</button>
        <button
          className="btn-remove-row"
          title="Remove"
          type="button"
          onClick={() => openRemoveConfirm({
            mode:   'single',
            posId:  pos._id,
            ticker: (pos.ticker || '').trim() || 'this position',
          })}
        >×</button>
      </div>

      {/* Status line: fetching / duplicate / fetch error / csv upload feedback */}
      {(fetching || tickerDup || showError || csvMsg) && (
        <div className="ticker-fetch-row">
          {fetching && (
            <span className="ticker-fetching-lbl">Fetching…</span>
          )}
          {tickerDup && (
            <div className="ticker-fetch-err visible">
              Duplicate ticker — already in portfolio
            </div>
          )}
          {showError && !fetching && (
            <div className="ticker-fetch-err visible">
              {pos.fetchError}
              <button
                type="button"
                className="ticker-refresh-btn btn-sm"
                onClick={() => {
                  const t = (pos.ticker || '').trim().toUpperCase();
                  if (t) doFetch(t);
                }}
              >Refresh</button>
            </div>
          )}
          {csvMsg && (
            <div style={{
              fontFamily: 'var(--serif)', fontSize: 9, fontStyle: 'italic',
              color: csvMsg.kind === 'err' ? '#f87171' : '#4ade80',
              marginTop: csvMsg && (fetching || tickerDup || showError) ? 3 : 0,
            }}>
              {csvMsg.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
