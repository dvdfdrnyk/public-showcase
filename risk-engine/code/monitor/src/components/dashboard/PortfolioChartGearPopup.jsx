// Beta 6 lines 1591-1599 (markup) + 5153-5196 (handlers) + 1610-1614 (bench
// ticker markup) + 3223 (_fetchBenchmark) + 5198-5222 (toggle + ticker blur).
//
// Six action buttons stacked in a small dropdown anchored under the gear:
//   Pause/Resume — POST /api/sim/:id/{pause,resume} (label flips with sim state)
//   Reset        — POST /api/sim/:id/reset
//   Line / OHLC  — params.chartMode toggle (active class tracks current mode)
//   Benchmark    — params.benchmarkOn toggle (active class tracks state) —
//                  expands a Ticker / μ / σ sub-pane below the row when on.
//                  Beta 6 had these controls in a separate row under the
//                  chart header; the refactor consolidates them inside the
//                  popup so the gear is the single surface for chart config.
//                  Toggling on auto-fetches the ticker and overwrites μ/σ
//                  from historical drift+vol (Beta 6 line 5206); blur on the
//                  ticker input re-fetches when benchmarkOn (Beta 6 line 5221).
//   Trade        — opens the order panel default Add tab
//
// Outside-click dismiss is owned by the parent (PortfolioChart attaches a
// document-level listener while the popup is open).
//
// C.4 (2026-05-21): pause/resume/reset now go through the backend session
// REST surface + snapshot reconcile (mirrors RunControls). Handlers became
// async; the popup remains open until the await resolves so the user sees
// the spinner-equivalent (button click immediately closes the popup but the
// state change lands on the next snapshot, identical to Beta-6 perceived UX).

import { useState } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { fetchBenchmark } from '../../lib/api/tickers.js';

export default function PortfolioChartGearPopup({ open, onClose }) {
  const running     = useStore(s => s.sim.running);
  const paused      = useStore(s => s.sim.paused);
  const chartMode   = useStore(s => s.params.chartMode);
  const benchmarkOn = useStore(s => s.params.benchmarkOn);
  const benchMu     = useStore(s => s.params.benchMu);
  const benchSigma  = useStore(s => s.params.benchSigma);
  const benchTicker = useStore(s => s.params.benchTicker);
  const histLookback = useStore(s => s.params.histLookback);
  const setParam        = useStore(s => s.setParam);
  const setBenchmarkOn  = useStore(s => s.setBenchmarkOn);
  const setBenchMu      = useStore(s => s.setBenchMu);
  const setBenchSigma   = useStore(s => s.setBenchSigma);
  const setBenchTicker  = useStore(s => s.setBenchTicker);
  const openOrderPanel  = useStore(s => s.openOrderPanel);

  // Local-only state: the ticker field's editing buffer and the most-recent
  // fetch outcome ('idle' | 'fetching' | 'success' | 'error'). Reset on
  // popup unmount, which is fine — fetches resolve into the store regardless.
  const [tickerInp,  setTickerInp]  = useState(benchTicker);
  const [fetchState, setFetchState] = useState({ status: 'idle', error: null });
  // Bumped on each successful fetch so the (uncontrolled) μ/σ inputs remount
  // and pick up the freshly-written defaultValue. User-driven edits don't
  // bump it, so typing into μ/σ keeps focus.
  const [fetchNonce, setFetchNonce] = useState(0);

  if (!open) return null;

  const isActive = running || paused;

  const runBenchmarkFetch = async (ticker) => {
    setFetchState({ status: 'fetching', error: null });
    const r = await fetchBenchmark(ticker, histLookback);
    if (r.ok) {
      setBenchMu(r.drift);
      setBenchSigma(r.vol);
      setFetchState({ status: 'success', error: null });
      setFetchNonce(n => n + 1);
    } else {
      setFetchState({ status: 'error', error: r.error });
    }
  };

  const onPauseResume = async () => {
    onClose();
    const { sessionId, applySimSnapshot } = useStore.getState();
    if (!sessionId) return;
    try {
      const snap = running ? await simApi.pause(sessionId)
                : paused  ? await simApi.resume(sessionId)
                : null;
      if (snap) applySimSnapshot(snap);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] gear pause/resume failed:', err);
    }
  };

  const onReset = () => {
    onClose();
    if (!isActive) return;
    useStore.getState().openConfirmResetSession();
  };

  const onLine = () => { setParam('chartMode', 'line'); };
  const onOHLC = () => { setParam('chartMode', 'ohlc'); };

  // Beta 6 line 5206: toggling Benchmark ON auto-fetches the configured
  // ticker so μ/σ reflect real historical drift+vol instead of the 8% / 16%
  // defaults. Toggling OFF leaves μ/σ alone.
  const onBenchmark = () => {
    const next = !benchmarkOn;
    setBenchmarkOn(next);
    if (next) runBenchmarkFetch(benchTicker);
  };

  const onTrade = () => { onClose(); openOrderPanel({}); };

  // μ/σ inputs accept percent units, store decimal. Slice clamps to
  // [-75%, 75%] for μ and [0, 300%] for σ (Beta 6 lines 5227, 5231).
  const onMuChange = (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) setBenchMu(v / 100);
  };
  const onSigmaChange = (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) setBenchSigma(v / 100);
  };

  // Ticker: uppercase as user types; on blur, commit + (re)fetch when
  // benchmarkOn. Empty input reverts to the persisted value (Beta 6 line 5218).
  const onTickerInput = (e) => { setTickerInp(e.target.value.toUpperCase()); };
  const onTickerBlur = () => {
    const val = tickerInp.trim().toUpperCase();
    if (!val) { setTickerInp(benchTicker); return; }
    setTickerInp(val);
    if (val !== benchTicker) setBenchTicker(val);
    if (benchmarkOn) runBenchmarkFetch(val);
  };
  const onTickerKeyDown = (e) => { if (e.key === 'Enter') e.target.blur(); };

  const muPct    = (benchMu    * 100).toFixed(1);
  const sigmaPct = (benchSigma * 100).toFixed(1);

  // Status line under the ticker input — "Fetching…" / error in red /
  // "<TICKER> (<range> historical)" once a fetch has succeeded.
  const rangeLabel = histLookback === '1y' ? '1yr' : histLookback === '5y' ? '5yr' : '2yr';
  const statusText =
    fetchState.status === 'fetching' ? 'Fetching…' :
    fetchState.status === 'error'    ? fetchState.error :
    fetchState.status === 'success'  ? `${benchTicker} (${rangeLabel} historical)` :
                                       `${benchTicker} GBM`;
  const statusColor = fetchState.status === 'error' ? 'var(--red)' : 'var(--faint)';

  return (
    <div className="chart-gear-popup open" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="gear-btn"
        onClick={onPauseResume}
        disabled={!isActive}
        title={!isActive ? 'No active simulation' : undefined}
      >
        {running ? '⏸ Pause' : paused ? '▶ Resume' : '⏸ Pause'}
      </button>
      <button
        type="button"
        className="gear-btn"
        onClick={onReset}
        disabled={!isActive}
        title={!isActive ? 'No active simulation' : undefined}
      >↺ Reset</button>

      <hr className="gear-tier-divider" />

      <button
        type="button"
        className={`gear-btn ${chartMode === 'line' ? 'active' : ''}`}
        onClick={onLine}
      >Line</button>
      <button
        type="button"
        className={`gear-btn ${chartMode === 'ohlc' ? 'active' : ''}`}
        onClick={onOHLC}
      >OHLC</button>
      <button
        type="button"
        className={`gear-btn ${benchmarkOn ? 'active' : ''}`}
        onClick={onBenchmark}
      >Benchmark</button>

      {benchmarkOn && (
        <div style={{
          marginTop: 4, padding: '6px 6px 4px',
          borderTop: '1px solid rgba(255,255,255,.08)',
          display: 'flex', flexDirection: 'column', gap: 4,
        }}>
          <label style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            fontFamily: 'var(--serif)', fontSize: 9, color: 'var(--muted)',
            letterSpacing: '.04em',
          }}>
            Ticker
            <input
              type="text" maxLength={10}
              value={tickerInp}
              onChange={onTickerInput}
              onBlur={onTickerBlur}
              onKeyDown={onTickerKeyDown}
              style={{
                width: 56, fontSize: 10, padding: '2px 4px',
                background: '#0c0c0c', border: '1px solid #2a2a2a',
                color: '#ccc', borderRadius: 3, textTransform: 'uppercase',
              }}
            />
          </label>
          <div style={{
            fontFamily: 'var(--serif)', fontSize: 9, fontStyle: 'italic',
            color: statusColor, letterSpacing: '.04em',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {statusText}
          </div>
          <label style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            fontFamily: 'var(--serif)', fontSize: 9, color: 'var(--muted)',
            letterSpacing: '.04em',
          }}>
            μ&nbsp;(%/yr)
            <input
              key={`mu-${fetchNonce}`}
              type="number" step="0.5" min="-75" max="75"
              defaultValue={muPct}
              onChange={onMuChange}
              style={{
                width: 56, fontSize: 10, padding: '2px 4px',
                background: '#0c0c0c', border: '1px solid #2a2a2a',
                color: '#ccc', borderRadius: 3,
              }}
            />
          </label>
          <label style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            fontFamily: 'var(--serif)', fontSize: 9, color: 'var(--muted)',
            letterSpacing: '.04em',
          }}>
            σ&nbsp;(%/yr)
            <input
              key={`sigma-${fetchNonce}`}
              type="number" step="0.5" min="0" max="300"
              defaultValue={sigmaPct}
              onChange={onSigmaChange}
              style={{
                width: 56, fontSize: 10, padding: '2px 4px',
                background: '#0c0c0c', border: '1px solid #2a2a2a',
                color: '#ccc', borderRadius: 3,
              }}
            />
          </label>
        </div>
      )}

      <hr className="gear-tier-divider" />

      <button
        type="button"
        className="gear-btn"
        onClick={onTrade}
        disabled={!isActive}
        title={!isActive ? 'Start the sim to open trades' : undefined}
      >Trade</button>
    </div>
  );
}
