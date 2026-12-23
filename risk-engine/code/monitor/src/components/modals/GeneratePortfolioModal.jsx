// Beta 6 lines 4486-5020 — Generate Portfolio modal.
//
// Two-stage workflow:
//   State A — Setup (target GMV + ticker count + sector/ticker filters)
//   State B — Preview (table of fetched tickers with editable shares/weights,
//             refresh / auto-replace for failed rows, then Load)
//
// Controlled by parent (open + onClose props) — matches ManageSavedPortfoliosModal
// and EditPortfolioModal. PositionTable owns the open state.
//
// All read/write goes through the Zustand store and the existing
// fetchTickerData / fetchPositionData / loadPreset paths — no DOM
// getElementById/querySelector calls. Logged in DEVIATIONS.md.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/index.js';
import { loadPreset } from '../../lib/portfolio/presets.js';
import {
  COMPANY_NAMES,
  GENERATION_POOL,
  generateTickers,
  generateWeights,
  computeGeneratedVolRange,
  shuffle,
  peekNextPortfolioName,
  nextPortfolioName,
} from '../../lib/portfolio/generation.js';
import {
  fetchTickerData,
  fetchPositionData,
  getCachedLogReturns,
} from '../../lib/api/tickers.js';

const GMV_PRESETS = [50000, 100000, 250000, 500000, 1_000_000];
const PRESET_LABELS = { 50000:'$50k', 100000:'$100k', 250000:'$250k', 500000:'$500k', 1000000:'$1M' };
const TICKER_MIN = 5;
const TICKER_MAX = 50;

// Initial filter state — every sector + every ticker enabled.
function initialFilters() {
  const f = {};
  for (const sec of GENERATION_POOL) {
    f[sec.sector] = {
      enabled: true,
      tickers: Object.fromEntries(sec.tickers.map(t => [t.ticker, true])),
    };
  }
  return f;
}

function buildFilteredPool(filters) {
  const pool = [];
  for (const sec of GENERATION_POOL) {
    const f = filters[sec.sector];
    if (!f || !f.enabled) continue;
    const tickers = sec.tickers.filter(t => f.tickers[t.ticker]);
    if (tickers.length > 0) pool.push({ sector: sec.sector, tickers });
  }
  return pool;
}

function countFilteredTickers(filters) {
  return buildFilteredPool(filters).reduce((s, sec) => s + sec.tickers.length, 0);
}

function totalPoolTickers() {
  return GENERATION_POOL.reduce((s, sec) => s + sec.tickers.length, 0);
}

// Format $ with no decimals — used for GMV labels + table cells.
const fmtUSD0 = (v) => '$' + Math.round(v ?? 0).toLocaleString('en-US');

export default function GeneratePortfolioModal({ open, onClose }) {
  const positions         = useStore(s => s.positions);
  const isSimActive       = useStore(s => s.sim.running || s.sim.paused);
  const lookback          = useStore(s => s.params.histLookback);
  const corrMatrix        = useStore(s => s.params.corrMatrix);
  const rho               = useStore(s => s.params.rho);
  const openRemoveConfirm = useStore(s => s.openRemoveConfirm);

  // Setup-state.
  const [overwriteMode, setOverwriteMode] = useState('overwrite');
  const [gmv,           setGmv]           = useState(250000);
  const [targetT,       setTargetT]       = useState(12);
  const [filters,       setFilters]       = useState(initialFilters);
  const [filtersOpen,   setFiltersOpen]   = useState(false);
  const [expandedSec,   setExpandedSec]   = useState({});

  // Stage + preview state.
  const [stage,             setStage]             = useState('setup');   // 'setup' | 'loading' | 'preview'
  const [setupCollapsed,    setSetupCollapsed]    = useState(false);
  const [previewPositions,  setPreviewPositions]  = useState([]);
  const [previewSwapLog,    setPreviewSwapLog]    = useState([]);
  const [previewName,       setPreviewName]       = useState('');
  const [fetchProgress,     setFetchProgress]     = useState(null);
  const [loadingMsg,        setLoadingMsg]        = useState(null);

  // Reset everything when the modal opens; gate against opening mid-sim
  // (matches Beta 6 line 4487).
  useEffect(() => {
    if (!open) return;
    setStage('setup');
    setSetupCollapsed(false);
    setPreviewPositions([]);
    setPreviewSwapLog([]);
    setPreviewName('');
    setLoadingMsg(null);
    setFetchProgress(null);
  }, [open]);

  // Defensive — caller should not open this while sim is running.
  useEffect(() => {
    if (open && isSimActive) onClose();
  }, [open, isSimActive, onClose]);

  const filteredPoolForCount = useMemo(() => buildFilteredPool(filters), [filters]);

  if (!open || isSimActive) return null;
  const availableTickers     = filteredPoolForCount.reduce((s, sec) => s + sec.tickers.length, 0);
  const totalTickers         = totalPoolTickers();
  const enabledSectors       = filteredPoolForCount.length;
  const tooFew               = availableTickers < 5;
  const undershoot           = !tooFew && availableTickers < targetT;

  const onToggleSector = (sector, on) => {
    setFilters(prev => {
      const next = { ...prev };
      const tickers = Object.fromEntries(
        Object.keys(next[sector].tickers).map(t => [t, on]),
      );
      next[sector] = { enabled: on, tickers };
      return next;
    });
  };

  const onToggleTicker = (sector, ticker, on) => {
    setFilters(prev => {
      const next = { ...prev };
      const tickers = { ...next[sector].tickers, [ticker]: on };
      const anyOn = Object.values(tickers).some(Boolean);
      next[sector] = { enabled: anyOn, tickers };
      return next;
    });
  };

  const onFilterSelectAll = () => setFilters(initialFilters());

  const onFilterClearAll = () => {
    const next = {};
    for (const sec of GENERATION_POOL) {
      next[sec.sector] = {
        enabled: false,
        tickers: Object.fromEntries(sec.tickers.map(t => [t.ticker, false])),
      };
    }
    setFilters(next);
  };

  // ── State A → State B: run generation pipeline ────────────────────────
  const onGenerate = async () => {
    const pool = buildFilteredPool(filters);
    const total = pool.reduce((s, sec) => s + sec.tickers.length, 0);
    if (total < 5) return;
    const effectiveT = Math.min(targetT, total);

    setStage('loading');
    setSetupCollapsed(true);
    setLoadingMsg(`Fetching prices for ${effectiveT} ticker${effectiveT === 1 ? '' : 's'}…`);

    const { selected, swapLog } = await generateTickers(effectiveT, pool, new Set());
    setPreviewSwapLog(swapLog);

    const fetchResults = await Promise.allSettled(
      selected.map(s => fetchTickerData(s.ticker, lookback)),
    );

    const positionsRaw = selected.map((s, i) => {
      const res = fetchResults[i];
      const ok  = res.status === 'fulfilled' && Number.isFinite(res.value?.lastClose);
      return {
        ticker:       s.ticker,
        sector:       s.sector,
        fetchedPrice: ok ? res.value.lastClose : null,
        vol:          ok ? res.value.vol       : 0.25,
        shares:       0,
        dollarValue:  0,
        actualWeight: 0,
        rebalMode:    'rebalance',
        fetchStatus:  ok ? 'ok' : 'failed',
      };
    });

    const valid = positionsRaw.filter(p => p.fetchStatus === 'ok');
    if (valid.length > 0) {
      const { shares, actualGMV } = await generateWeights(valid, gmv);
      let vi = 0;
      for (const p of positionsRaw) {
        if (p.fetchStatus === 'ok') {
          p.shares       = shares[vi];
          p.dollarValue  = p.shares * p.fetchedPrice;
          p.actualWeight = actualGMV > 0 ? p.dollarValue / actualGMV : 0;
          vi++;
        }
      }
    }

    setPreviewPositions(positionsRaw);
    setPreviewName(prev => prev || peekNextPortfolioName());
    setStage('preview');
    setLoadingMsg(null);
  };

  // ── Preview row edits ─────────────────────────────────────────────────
  // Recompute dollarValue + actualWeight against the current sum-of-values
  // for every row. If the edited row's mode is 'rebalance' we also scale
  // the other rows so their total holds editedW share of the total. If the
  // mode is 'adjust-gmv' we leave others alone and let GMV drift.
  const refreshPreviewRow = (idxEdited, mutate) => {
    setPreviewPositions(prev => {
      const next = prev.map(p => ({ ...p }));
      mutate(next[idxEdited]);
      const ok = next.filter(p => p.fetchStatus === 'ok');
      const editedRow = next[idxEdited];
      const editedDV  = (editedRow.fetchedPrice || 0) * editedRow.shares;
      editedRow.dollarValue = editedDV;

      const mode = editedRow.rebalMode;
      if (mode === 'rebalance' && ok.length > 1) {
        const currentTotal = ok.reduce((s, p) => s + (p.fetchedPrice || 0) * p.shares, 0);
        const sumOther     = currentTotal - editedDV;
        if (sumOther > 0) {
          const targetSum = gmv - editedDV;
          if (targetSum > 0) {
            const scale = targetSum / sumOther;
            ok.forEach((p, _i) => {
              if (p === editedRow) return;
              const newDV = (p.fetchedPrice || 0) * p.shares * scale;
              p.shares      = Math.max(1, Math.round(newDV / (p.fetchedPrice || 1)));
              p.dollarValue = p.shares * (p.fetchedPrice || 0);
            });
          }
        }
      }

      const totalDV = ok.reduce((s, p) => s + (p.dollarValue || 0), 0);
      next.forEach(p => {
        p.dollarValue  = (p.fetchedPrice || 0) * p.shares;
        p.actualWeight = totalDV > 0 ? p.dollarValue / totalDV : 0;
      });
      return next;
    });
  };

  const onSharesEdit = (idx, value) => {
    const n = Math.max(1, parseInt(value, 10) || 1);
    refreshPreviewRow(idx, p => { p.shares = n; });
  };

  const onWeightEdit = (idx, value) => {
    const newW = parseFloat(value) / 100;
    if (!Number.isFinite(newW) || newW <= 0) return;
    refreshPreviewRow(idx, p => {
      p.shares = Math.max(1, Math.round(newW * gmv / (p.fetchedPrice || 1)));
    });
  };

  const onRebalModeChange = (idx, mode) => {
    setPreviewPositions(prev => prev.map((p, i) => i === idx ? { ...p, rebalMode: mode } : p));
  };

  // ── Failed-row recovery ───────────────────────────────────────────────
  const onRefreshRow = async (idx) => {
    const ticker = previewPositions[idx]?.ticker;
    if (!ticker) return;
    setPreviewPositions(prev => prev.map((p, i) =>
      i === idx ? { ...p, fetchStatus: 'fetching' } : p,
    ));
    try {
      const r = await fetchTickerData(ticker, lookback);
      const shares = Math.max(1, Math.round(0.05 * gmv / r.lastClose));
      setPreviewPositions(prev => {
        const next = prev.map((p, i) => i === idx
          ? { ...p, fetchedPrice: r.lastClose, vol: r.vol, fetchStatus: 'ok',
              shares, dollarValue: shares * r.lastClose }
          : p);
        const totalDV = next.filter(p => p.fetchStatus === 'ok')
          .reduce((s, p) => s + p.dollarValue, 0);
        return next.map(p => ({
          ...p,
          actualWeight: totalDV > 0 && p.fetchStatus === 'ok'
            ? p.dollarValue / totalDV : 0,
        }));
      });
    } catch {
      setPreviewPositions(prev => prev.map((p, i) =>
        i === idx ? { ...p, fetchStatus: 'failed' } : p,
      ));
    }
  };

  const onAutoReplaceRow = async (idx) => {
    const failedPos = previewPositions[idx];
    if (!failedPos) return;
    const usedTickers = new Set([
      ...positions.map(p => (p.ticker || '').toUpperCase()),
      ...previewPositions.map(p => p.ticker.toUpperCase()),
    ]);
    usedTickers.delete(failedPos.ticker.toUpperCase());

    const pool = buildFilteredPool(filters);
    const sameSec = pool.find(s => s.sector === failedPos.sector);
    let replacement = null;
    let replacementSector = failedPos.sector;
    if (sameSec) {
      replacement = sameSec.tickers.find(t => !usedTickers.has(t.ticker.toUpperCase())) ?? null;
    }
    if (!replacement) {
      for (const sec of shuffle([...pool])) {
        if (sec.sector === failedPos.sector) continue;
        const r = sec.tickers.find(t => !usedTickers.has(t.ticker.toUpperCase()));
        if (r) {
          replacement = r;
          replacementSector = sec.sector;
          setPreviewSwapLog(prev => [...prev, {
            exhaustedSector:   failedPos.sector,
            replacementSector: sec.sector,
            replacementTicker: r.ticker,
          }]);
          break;
        }
      }
    }
    if (!replacement) {
      window.alert('No replacements available — adjust filters or reduce ticker count.');
      return;
    }

    setPreviewPositions(prev => prev.map((p, i) => i === idx
      ? { ...p, ticker: replacement.ticker, sector: replacementSector, fetchStatus: 'fetching' }
      : p));

    try {
      const r = await fetchTickerData(replacement.ticker, lookback);
      const shares = Math.max(1, Math.round(0.05 * gmv / r.lastClose));
      setPreviewPositions(prev => {
        const next = prev.map((p, i) => i === idx
          ? { ...p, fetchedPrice: r.lastClose, vol: r.vol, fetchStatus: 'ok',
              shares, dollarValue: shares * r.lastClose }
          : p);
        const totalDV = next.filter(p => p.fetchStatus === 'ok')
          .reduce((s, p) => s + p.dollarValue, 0);
        return next.map(p => ({
          ...p,
          actualWeight: totalDV > 0 && p.fetchStatus === 'ok'
            ? p.dollarValue / totalDV : 0,
        }));
      });
    } catch {
      setPreviewPositions(prev => prev.map((p, i) =>
        i === idx ? { ...p, fetchStatus: 'failed' } : p,
      ));
    }
  };

  // ── Load Portfolio ────────────────────────────────────────────────────
  const onLoadPortfolio = async () => {
    const okRows = previewPositions.filter(p => p.fetchStatus === 'ok');
    if (okRows.length === 0) return;

    const finalName = (previewName || '').trim() || nextPortfolioName();
    const lib = {
      name: finalName,
      p: okRows.map(p => ({
        ticker: p.ticker,
        price:  p.fetchedPrice,
        shares: p.shares,
      })),
    };

    const result = loadPreset(lib, overwriteMode);
    if (!result.ok) {
      // Mirrors Beta 6 line 4496 — if mid-sim somehow happens, just close.
      onClose();
      return;
    }

    // Bump localStorage counter even if user kept the auto-pre-filled name —
    // matches Beta 6 line 5002.
    if (!previewName.trim()) nextPortfolioName();

    onClose();

    // Sequential auto-fetch of historical data for the freshly added rows,
    // mirroring QuickLoadCard's pattern (Beta 6 _fetchPresetPositions).
    const ids = result.loadedIds;
    if (ids.length === 0) return;
    setFetchProgress({ current: 0, total: ids.length });
    const tickersById = new Map(
      useStore.getState().positions.map(p => [p._id, p.ticker]),
    );
    for (let i = 0; i < ids.length; i++) {
      const id     = ids[i];
      const ticker = tickersById.get(id);
      if (ticker) {
        try { await fetchPositionData(id, ticker, lookback); }
        catch { /* per-row fetchError surfaces inline */ }
      }
      setFetchProgress({ current: i + 1, total: ids.length });
    }
    setFetchProgress(null);

    // Compute vol range for JSON export — Beta 6 line 5014. Only meaningful
    // for the rows we just loaded (others may have stale params).
    const refreshedPositions = useStore.getState().positions.filter(p => ids.includes(p._id));
    if (refreshedPositions.length > 0) {
      const totalLoadedDV = okRows.reduce((s, p) => s + p.dollarValue, 0);
      const weights = okRows
        .filter(p => refreshedPositions.some(rp => rp.ticker === p.ticker))
        .map(p => totalLoadedDV > 0 ? p.dollarValue / totalLoadedDV : 0);
      const range = computeGeneratedVolRange(
        refreshedPositions,
        weights,
        corrMatrix,
        rho,
        (ticker) => getCachedLogReturns(ticker, lookback),
      );
      useStore.getState().setStateValue('generatedVolRange', range);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────

  const setupBody = (
    <div>
      {positions.length > 0 && (
        <div className="gen-setup-row">
          <span className="gen-label">
            Existing Portfolio:
            <span className="section-title-count" style={{ marginLeft: 6 }}>
              {positions.length} {positions.length === 1 ? 'position' : 'positions'}
            </span>
          </span>
          <select
            className="btn-sm"
            value={overwriteMode}
            onChange={(e) => setOverwriteMode(e.target.value)}
          >
            <option value="overwrite">Overwrite</option>
            <option value="append">Append</option>
          </select>
          <button
            type="button"
            className="btn-sm"
            onClick={() => openRemoveConfirm({ mode: 'all' })}
            title="Clear every existing position before generating (with confirmation)"
          >
            Remove All
          </button>
        </div>
      )}

      <div className="gen-setup-row">
        <span className="gen-label">Target Portfolio Value:</span>
        <input
          type="number"
          value={gmv}
          min="1000"
          step="1000"
          onChange={(e) => setGmv(Math.max(1000, parseInt(e.target.value, 10) || 250000))}
          style={{
            width: 100, background: 'var(--surface)', border: '1px solid var(--border2)',
            color: 'var(--fg)', padding: '3px 6px', fontSize: 10, borderRadius: 3,
          }}
        />
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {GMV_PRESETS.map(v => (
            <button
              key={v}
              type="button"
              className={`btn-sm gen-preset-gmv ${gmv === v ? 'active' : ''}`}
              onClick={() => setGmv(v)}
            >
              {PRESET_LABELS[v]}
            </button>
          ))}
        </div>
      </div>

      <div className="gen-setup-row">
        <span className="gen-label">Number of Tickers:</span>
        <input
          type="range"
          min={TICKER_MIN}
          max={TICKER_MAX}
          value={targetT}
          onChange={(e) => setTargetT(parseInt(e.target.value, 10))}
          style={{ flex: 1, minWidth: 80 }}
        />
        <input
          type="number"
          min={TICKER_MIN}
          max={TICKER_MAX}
          value={targetT}
          onChange={(e) => {
            const n = parseInt(e.target.value, 10);
            if (Number.isFinite(n)) {
              setTargetT(Math.max(TICKER_MIN, Math.min(TICKER_MAX, n)));
            }
          }}
          style={{
            width: 50, background: 'var(--surface)', border: '1px solid var(--border2)',
            color: 'var(--fg)', padding: '3px 5px', fontSize: 10, borderRadius: 3,
          }}
        />
      </div>

      <div className="gen-filter-section" style={{ marginTop: 6 }}>
        <button
          type="button"
          className="gen-filter-toggle"
          onClick={() => setFiltersOpen(o => !o)}
        >
          <span>{filtersOpen ? '▼' : '▶'}</span>
          Filters
          <span className="gen-filter-summary"
            style={{ color: 'var(--muted)', fontSize: 9, marginLeft: 4 }}
          >
            {availableTickers === totalTickers
              ? 'All sectors included'
              : `${enabledSectors} of ${GENERATION_POOL.length} sectors · ${availableTickers} of ${totalTickers} tickers included`}
          </span>
        </button>
        {filtersOpen && (
          <div style={{
            maxHeight: 280, overflowY: 'auto', marginTop: 5,
            border: '1px solid var(--border)', borderRadius: 3, padding: '4px 8px',
          }}>
            <div style={{
              display: 'flex', gap: 4, paddingBottom: 4, marginBottom: 4,
              borderBottom: '1px solid rgba(255,255,255,.06)',
            }}>
              <button
                type="button"
                className="btn-sm"
                onClick={onFilterSelectAll}
                disabled={availableTickers === totalTickers}
                title="Enable every sector and every ticker"
              >
                Select All
              </button>
              <button
                type="button"
                className="btn-sm"
                onClick={onFilterClearAll}
                disabled={availableTickers === 0}
                title="Disable every sector and every ticker"
              >
                Clear All
              </button>
            </div>
            {GENERATION_POOL.map(sec => {
              const f = filters[sec.sector];
              const isExpanded = !!expandedSec[sec.sector];
              return (
                <div className="gen-sector-item" key={sec.sector}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <label style={{
                      display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
                      flex: 1, fontFamily: 'var(--serif)', fontSize: 10,
                    }}>
                      <input
                        type="checkbox"
                        checked={f.enabled}
                        onChange={(e) => onToggleSector(sec.sector, e.target.checked)}
                      />
                      {sec.sector}
                    </label>
                    <button
                      type="button"
                      className="btn-sm gen-sector-expand"
                      onClick={() => setExpandedSec(prev => ({
                        ...prev, [sec.sector]: !prev[sec.sector],
                      }))}
                    >
                      {isExpanded ? '▼' : '▶'}
                    </button>
                  </div>
                  {isExpanded && (
                    <div className="gen-ticker-chk-wrap"
                      style={{ paddingLeft: 14, marginTop: 2 }}
                    >
                      {sec.tickers.map(t => (
                        <label key={t.ticker}>
                          <input
                            type="checkbox"
                            checked={!!f.tickers[t.ticker]}
                            onChange={(e) => onToggleTicker(sec.sector, t.ticker, e.target.checked)}
                          />
                          <span>{t.ticker}</span>
                          <span style={{ color: 'var(--faint)' }}> — {COMPANY_NAMES[t.ticker] ?? ''}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="gen-warn" style={{ minHeight: 14 }}>
        {tooFew && '⚠ Too few tickers selected. Expand filters to continue.'}
        {undershoot && `⚠ Only ${availableTickers} tickers available — count will be reduced to ${availableTickers}.`}
      </div>

      <div className="gen-actions-row">
        <button
          type="button"
          className="btn-sm"
          onClick={onGenerate}
          disabled={tooFew}
        >
          Generate
        </button>
        <button type="button" className="btn-sm" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );

  // Sector-breakdown lines for state B.
  const sectorBreakdown = (() => {
    const totalDV = previewPositions
      .filter(p => p.fetchStatus === 'ok')
      .reduce((s, p) => s + p.dollarValue, 0);
    const m = new Map();
    for (const p of previewPositions) {
      const cur = m.get(p.sector) ?? { count: 0, val: 0 };
      cur.count++;
      cur.val += p.fetchStatus === 'ok' ? p.dollarValue : 0;
      m.set(p.sector, cur);
    }
    return [...m.entries()].sort((a, b) => b[1].val - a[1].val).map(([sec, d]) => ({
      sector: sec,
      count:  d.count,
      val:    d.val,
      pct:    totalDV > 0 ? (d.val / totalDV) * 100 : 0,
    }));
  })();

  const actualGmv  = previewPositions.reduce(
    (s, p) => s + (p.fetchStatus === 'ok' ? p.dollarValue : 0), 0,
  );
  const anyFailed  = previewPositions.some(p => p.fetchStatus !== 'ok');

  const previewBody = (
    <div>
      {loadingMsg && <div className="gen-loading">{loadingMsg}</div>}

      {previewSwapLog.length > 0 && (
        <div className="gen-swap-banner">
          ℹ {previewSwapLog.map(s =>
            `${s.exhaustedSector} exhausted — substituted ${s.replacementTicker} from ${s.replacementSector}`,
          ).join('; ')}
        </div>
      )}

      <div style={{ marginBottom: 6 }}>
        <span className="gen-label">Portfolio Name:</span>
        <input
          type="text"
          value={previewName}
          onChange={(e) => setPreviewName(e.target.value)}
          style={{
            width: '100%', background: 'var(--surface)', border: '1px solid var(--border2)',
            color: 'var(--fg)', padding: '3px 7px', fontSize: 10, borderRadius: 3,
            boxSizing: 'border-box', marginTop: 3,
          }}
        />
      </div>

      <div style={{ maxHeight: '42vh', overflowY: 'auto', marginBottom: 6 }}>
        <table className="gen-preview-tbl">
          <thead>
            <tr>
              <th>Ticker</th><th>Sector</th><th>Price</th>
              <th>Shares</th><th>$ Value</th><th>Weight %</th><th>Rebalance</th>
            </tr>
          </thead>
          <tbody>
            {previewPositions.map((pos, i) => {
              if (pos.fetchStatus !== 'ok') {
                const fetching = pos.fetchStatus === 'fetching';
                return (
                  <tr key={`${pos.ticker}-${i}`}>
                    <td><strong>{pos.ticker}</strong></td>
                    <td style={{ color: 'var(--muted)', fontSize: 9 }}>{pos.sector}</td>
                    <td colSpan={4} style={{
                      color: 'var(--red)', fontFamily: 'var(--serif)',
                      fontSize: 9, fontStyle: 'italic',
                    }}>
                      {fetching ? '… fetching' : '⚠ Fetch failed'}
                      {!fetching && (
                        <>
                          <button
                            type="button"
                            className="btn-sm gen-refresh-btn"
                            style={{ marginLeft: 4 }}
                            onClick={() => onRefreshRow(i)}
                          >
                            Refresh
                          </button>
                          <button
                            type="button"
                            className="btn-sm gen-autoreplace-btn"
                            style={{ marginLeft: 2 }}
                            onClick={() => onAutoReplaceRow(i)}
                          >
                            Auto-Replace
                          </button>
                        </>
                      )}
                    </td>
                    <td></td>
                  </tr>
                );
              }
              return (
                <tr key={`${pos.ticker}-${i}`}>
                  <td><strong>{pos.ticker}</strong></td>
                  <td style={{ color: 'var(--muted)', fontSize: 9 }}>{pos.sector}</td>
                  <td>${pos.fetchedPrice?.toFixed(2) ?? '—'}</td>
                  <td>
                    <input
                      type="number"
                      className="gen-shares-inp"
                      value={pos.shares}
                      min="1"
                      onChange={(e) => onSharesEdit(i, e.target.value)}
                    />
                  </td>
                  <td className="gen-val-cell">{fmtUSD0(pos.dollarValue)}</td>
                  <td>
                    <input
                      type="number"
                      className="gen-weight-inp"
                      value={(pos.actualWeight * 100).toFixed(2)}
                      step="0.01"
                      onChange={(e) => onWeightEdit(i, e.target.value)}
                    />
                  </td>
                  <td>
                    <select
                      className="gen-rebal-sel"
                      value={pos.rebalMode}
                      onChange={(e) => onRebalModeChange(i, e.target.value)}
                    >
                      <option value="rebalance">Rebalance Others</option>
                      <option value="adjust-gmv">Adjust GMV</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {sectorBreakdown.length > 0 && (
        <div className="gen-sector-breakdown">
          {sectorBreakdown.map(b => (
            <div className="gen-sector-row" key={b.sector}>
              <span style={{ minWidth: 180, color: 'var(--fg)' }}>{b.sector}</span>
              <span style={{ minWidth: 70, color: 'var(--muted)' }}>{b.count} pos</span>
              <span style={{ minWidth: 90, color: 'var(--fg)' }}>{fmtUSD0(b.val)}</span>
              <span style={{ color: 'var(--muted)' }}>{b.pct.toFixed(1)}%</span>
            </div>
          ))}
        </div>
      )}

      <div className="gen-gmv-row">
        <span>Target GMV: <strong>{fmtUSD0(gmv)}</strong></span>
        <span>Actual GMV: <strong>{actualGmv > 0 ? fmtUSD0(actualGmv) : '—'}</strong></span>
      </div>

      <div className="gen-actions-row">
        <button
          type="button"
          className="btn-sm"
          onClick={onLoadPortfolio}
          disabled={anyFailed || previewPositions.length === 0}
        >
          Load Portfolio
        </button>
        <button
          type="button"
          className="btn-sm"
          onClick={() => { setStage('setup'); setSetupCollapsed(false); }}
        >
          Regenerate
        </button>
        <button type="button" className="btn-sm" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );

  return (
    <div
      className="gen-modal-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="gen-modal-box">
        <div className="gen-modal-hd">
          <span className="gen-modal-title">Generate Portfolio</span>
          <button type="button" className="btn-alter-modal-x" onClick={onClose}>×</button>
        </div>
        <div className="gen-modal-body">
          {!setupCollapsed && setupBody}
          {setupCollapsed && (
            <div
              style={{
                cursor: 'pointer', color: 'var(--muted)', fontSize: 9,
                fontFamily: 'var(--serif)', marginBottom: 6,
              }}
              onClick={() => setSetupCollapsed(false)}
            >
              ▶ Setup — click to expand
            </div>
          )}
          {(stage === 'preview' || stage === 'loading') && previewBody}
        </div>
      </div>
      {fetchProgress && (
        // Tiny floating toast outside the box, in case the user clicks
        // away — sits above the closed overlay.
        <div style={{
          position: 'fixed', bottom: 24, right: 24, zIndex: 1101,
          background: 'var(--surface)', border: '1px solid var(--border2)',
          padding: '.4rem .7rem', fontFamily: 'var(--serif)', fontSize: 10,
          color: 'var(--text)', borderRadius: 3,
        }}>
          Fetching historical data… {fetchProgress.current} of {fetchProgress.total}
        </div>
      )}
    </div>
  );
}
