// Beta 6 lines 1396-1444 (markup) + applyPreset (line 3960).
// 26-portfolio dropdown + confirmation popup with metadata.

import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/index.js';
import { PORTFOLIO_LIBRARY, presetMetadata, loadPreset } from '../../lib/portfolio/presets.js';
import { fetchPositionData, fetchLivePrices } from '../../lib/api/tickers.js';
import { useSavedPortfolios } from '../../hooks/useSavedPortfolios.js';
import { fmt$ } from '../../lib/utils/format.js';

const DUP_BANNER_MS = 6000;

export default function QuickLoadCard() {
  const positions      = useStore(s => s.positions);
  const isSimActive    = useStore(s => s.sim.running || s.sim.paused);
  const clearPositions = useStore(s => s.clearPositions);
  const lookback       = useStore(s => s.params.histLookback);

  const { list: savedList } = useSavedPortfolios();

  const [pendingIdx, setPendingIdx]     = useState('');     // selected dropdown value (string)
  const [skippedTickers, setSkipped]    = useState(null);   // null | string[]
  const [fetchProgress, setProgress]    = useState(null);   // null | { current, total }
  const [livePrices, setLivePrices]     = useState(null);   // null (loading) | { TICKER: price }
  const skippedTimer                    = useRef(null);

  // Selected entry (preset OR saved portfolio). Saved entries come from the
  // backend and are addressed as `saved_<id>` to disambiguate from preset
  // indexes — Beta 6 line 2705.
  let pendingLib = null;
  if (pendingIdx !== '') {
    if (pendingIdx.startsWith('saved_')) {
      const id = pendingIdx.slice('saved_'.length);
      pendingLib = savedList.find(s => s.id === id) ?? null;
    } else {
      pendingLib = PORTFOLIO_LIBRARY[parseInt(pendingIdx, 10)] ?? null;
    }
  }
  const meta = pendingLib ? presetMetadata(pendingLib, livePrices) : null;

  // Price the selected entry at the live prices the load will write (the
  // stored preset prices are a Beta 6 snapshot), so the popup's Value matches
  // the portfolio that lands in the table.
  useEffect(() => {
    setLivePrices(null);
    if (!pendingLib) return;
    let cancelled = false;
    fetchLivePrices(pendingLib.p.map(p => p.ticker), lookback)
      .then(prices => { if (!cancelled) setLivePrices(prices); });
    return () => { cancelled = true; };
  }, [pendingLib, lookback]);

  // Auto-hide the duplicate-skipped banner after a few seconds.
  useEffect(() => {
    if (!skippedTickers) return;
    skippedTimer.current = setTimeout(() => setSkipped(null), DUP_BANNER_MS);
    return () => clearTimeout(skippedTimer.current);
  }, [skippedTickers]);

  const onSelectChange = (e) => {
    setPendingIdx(e.target.value);
    setSkipped(null);
  };

  const onCancel = () => {
    setPendingIdx('');
    setSkipped(null);
  };

  const onApply = async (mode) => {
    if (!pendingLib) return;
    // Beta 6 confirm-on-overwrite when current portfolio isn't empty.
    if (mode === 'overwrite' && positions.length > 0) {
      const ok = window.confirm(
        `Replace current ${positions.length} position(s) with "${pendingLib.name}"?`,
      );
      if (!ok) return;
    }
    const result = loadPreset(pendingLib, mode);
    setPendingIdx('');
    setSkipped(result.ok && result.skipped.length > 0 ? result.skipped : null);
    if (!result.ok || result.loadedIds.length === 0) return;

    // Sequential auto-fetch — Beta 6 _fetchPresetPositions (line 3315).
    // Per-row error state already renders inline if any one ticker fails.
    const ids = result.loadedIds;
    const tickersById = new Map(
      useStore.getState().positions.map(p => [p._id, p.ticker]),
    );
    setProgress({ current: 0, total: ids.length });
    for (let i = 0; i < ids.length; i++) {
      const id     = ids[i];
      const ticker = tickersById.get(id);
      if (ticker) {
        try { await fetchPositionData(id, ticker, lookback); }
        catch (_) { /* per-row fetchError already set */ }
      }
      setProgress({ current: i + 1, total: ids.length });
    }
    setProgress(null);
  };

  const onClearAll = () => {
    if (positions.length > 0 && !window.confirm('Clear all positions?')) return;
    clearPositions();
    setSkipped(null);
  };

  return (
    <div className="section-card">
      <div className="section-title">Quick Load — Sample Portfolios</div>
      <p className="info-note" style={{ marginBottom: '.55rem' }}>
        Select a portfolio to pre-fill the position table.
      </p>

      <div style={{ display: 'flex', gap: '.35rem', alignItems: 'center' }}>
        <select
          style={{ flex: 1 }}
          value={pendingIdx}
          onChange={onSelectChange}
          disabled={isSimActive}
          title={isSimActive ? 'Reset simulation to load a different preset' : undefined}
        >
          <option value="">— Select a portfolio —</option>
          <optgroup label="Preset Portfolios">
            {PORTFOLIO_LIBRARY.map((preset, i) => (
              <option key={i} value={i}>
                {i + 1}. {preset.name}
              </option>
            ))}
          </optgroup>
          {savedList.length > 0 && (
            <optgroup label="Saved Portfolios">
              {savedList.map(s => (
                <option key={s.id} value={`saved_${s.id}`}>{s.name}</option>
              ))}
            </optgroup>
          )}
        </select>
        <button
          className="btn-sm danger"
          type="button"
          onClick={onClearAll}
          disabled={isSimActive}
          title={isSimActive ? 'Reset simulation to clear positions' : 'Remove all positions'}
        >
          Clear All
        </button>
      </div>

      {/* Preset popup — appears once a preset is selected from the dropdown */}
      {pendingLib && meta && (
        <div className="preset-popup" style={{ display: 'block' }}>
          <span className="preset-popup-name">{meta.name}</span>
          <div className="preset-meta">
            <span className="preset-meta-item"><strong>Sector:</strong> {meta.sector}</span>
            <span className="preset-meta-item"><strong>Positions:</strong> {meta.count}</span>
            <span className="preset-meta-item"><strong>Value:</strong> {meta.totalValue == null ? 'Pricing…' : fmt$(meta.totalValue)}</span>
            <span className="preset-meta-item"><strong>Est. Vol:</strong> {meta.volRange} ann.</span>
          </div>
          <div className="preset-popup-actions">
            <button className="btn-sm" type="button" onClick={() => onApply('overwrite')}>
              Overwrite Portfolio
            </button>
            <button className="btn-sm" type="button" onClick={() => onApply('append')}>
              Add to Existing
            </button>
            <button className="btn-sm" type="button" onClick={onCancel} style={{ marginLeft: 'auto' }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Fetch progress (Beta 6 _fetchPresetPositions status line, line 3315) */}
      {fetchProgress && (
        <div className="fetch-status-line">
          Fetching historical data… {fetchProgress.current} of {fetchProgress.total}
        </div>
      )}

      {/* Duplicate-skipped banner (Beta 6 line 3998) */}
      {skippedTickers && skippedTickers.length > 0 && (
        <div
          className="dup-skip-banner"
          style={{ display: 'block' }}
          onClick={() => setSkipped(null)}
        >
          ⚠ Skipped {skippedTickers.length} duplicate ticker
          {skippedTickers.length > 1 ? 's' : ''}: {skippedTickers.join(', ')} — already in portfolio.
        </div>
      )}
    </div>
  );
}
