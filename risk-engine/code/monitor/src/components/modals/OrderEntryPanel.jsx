// Beta 6 lines 2246-2264 (markup) + openOrderPanel (line 8006) +
// _renderOpBody (line 8031) + _handleOrderConfirm (line 8244).
//
// Slide-in from the right. Always rendered in the DOM at right:-360px;
// .open class toggles right:0 — see modals.css for the transition.
//
// Three tabs (Add / Trim / Close) × two order types (Market / Limit).
// Field set varies by tab + posId. On Confirm dispatches placeOrder().

import { useEffect, useRef, useState } from 'react';
import { useStore, subscribeTick } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { fmt$ } from '../../lib/utils/format.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';
import { hzCappedSubscribe } from '../../lib/utils/hzCappedSubscribe.js';
import {
  writeOrderEntryCells,
  writePosSelectOptions,
} from '../../lib/utils/imperativeRowWriter.js';
import { DEFAULT_TICK_HZ_CAP_MS } from '../dashboard/TickContext.jsx';
import DuplicatePositionPopup from './DuplicatePositionPopup.jsx';

const ERROR_COPY = {
  NO_SIM:             'Start simulation to use this action.',
  EMPTY_FIELDS:       'Fill all fields.',
  BAD_LMT_PRICE:      'Enter a valid limit price.',
  INSUFFICIENT_CASH:  'Insufficient cash for this order.',
  POSITION_NOT_FOUND: 'Position not found.',
  TRIM_TOO_LARGE:     'Trim amount exceeds shares held.',
  NEED_FULL_CLOSE:    'Use Close tab to close entire position.',
};

function parseNum(s) {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : null;
}

export default function OrderEntryPanel() {
  // Slice 16 (2026-05-26) narrowed `useStore(s => s.sim)` to
  // `useStore(s => (request ? s.sim.prices : null))` — closed-panel commits
  // bailed via Object.is(null, null); open path re-rendered per tick.
  //
  // Slice 22b-i (2026-05-26) — useRef + textContent imperative bypass for
  // the per-tick curPx display sites (3 InfoRow "Current Price" + 1 "Est.
  // Proceeds" Close-tab + 4 limit-price input placeholders + PosSelect
  // option labels). The `prices` useStore subscription is gone; modal-open
  // path now subscribes to the tick registry via hzCappedSubscribe @ 250ms
  // and imperatively writes the reactive cells. React commits only on
  // structural change (request / tab / orderType / posId / positions add-
  // remove). UX contract unchanged: open-modal curPx refresh cadence still
  // matches TickProvider (DEFAULT_TICK_HZ_CAP_MS=250). Closed-modal +
  // no-selection states have zero subscription cost (the useEffect early-
  // returns when `!request || posId == null`).
  //
  // Pre-Slice-22b-i `curPx` was a JS variable derived inline at render
  // time from `prices[selIdx]`. Post-Slice-22b-i no `curPx` lives in
  // render scope; the imperative writer computes it per Hz-cap fire from
  // the subscribeTick payload and writes directly to the DOM refs.
  const request         = useStore(s => s.sim.orderPanelRequest);
  const close           = useStore(s => s.closeOrderPanel);
  const openOrderPanel  = useStore(s => s.openOrderPanel);
  const positions       = useStore(s => s.positions);
  const running         = useStore(s => s.sim.running);
  const paused          = useStore(s => s.sim.paused);
  const cash            = useStore(s => s.params.cash);
  const isActive        = running || paused;

  // Local form state
  const [tab, setTab]             = useState('add');
  const [orderType, setOrderType] = useState('mkt');
  const [posId, setPosId]         = useState(null);
  const [ticker, setTicker]       = useState('');
  const [price, setPrice]         = useState('');
  const [shares, setShares]       = useState('');
  const [trimShares, setTrimShares] = useState('');
  const [lmtPrice, setLmtPrice]   = useState('');
  const [error, setError]         = useState(null);
  // Duplicate-ticker popup request: null | { ticker, pos }. Shown on blur of
  // the new-position ticker input when the value matches an existing position
  // (Beta 6 line 8210). Cleared by Cancel or by a panel reset.
  const [dupReq, setDupReq]       = useState(null);

  // Reset form when the request changes (panel opens / posId changes).
  useEffect(() => {
    if (!request) return;
    setTab(request.tab);
    setOrderType('mkt');
    setPosId(request.posId);
    setTicker('');
    setPrice('');
    setShares('');
    setTrimShares('');
    setLmtPrice('');
    setError(null);
    setDupReq(null);
  }, [request]);

  // For Trim/Close tabs, default posId to the first position when not set.
  useEffect(() => {
    if (!request) return;
    if ((tab === 'trim' || tab === 'close') && positions.length > 0) {
      const exists = positions.some(p => p._id === posId);
      if (!exists) setPosId(positions[0]._id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, positions.length, request]);

  // ── Slice 22b-i imperative bypass refs + writer wiring ──────────────────
  //
  // cellRefs: per-mount refs for the 6 reactive sites. Each entry is null
  // when the corresponding JSX site is unmounted (conditional tab branches
  // + conditional orderType=lmt branches). The writer guards each entry
  // with a null check (see writeOrderEntryCells in imperativeRowWriter.js).
  const cellRefs = useRef({
    priceDisplay:        null,
    proceedsDisplay:     null,
    addMktPlaceholder:   null,
    addLmtPlaceholder:   null,
    trimLmtPlaceholder:  null,
    closeLmtPlaceholder: null,
  });
  // posSelectRefs: per-option refs for PosSelect's <option> elements,
  // keyed by position._id. React ref callbacks fire with the DOM element
  // on mount and with null on unmount.
  const posSelectRefs = useRef(new Map());

  // Curried ref setters. Identity changes on each OrderEntryPanel render
  // but the component only re-renders on structural change (rare).
  const setCellRef = (key) => (el) => { cellRefs.current[key] = el; };
  // `id` rather than `posId` to avoid shadowing the outer-scope React state.
  const setOptRef  = (id) => (el) => {
    if (el == null) posSelectRefs.current.delete(id);
    else            posSelectRefs.current.set(id, el);
  };

  // One-shot sync on structural change (mount, tab/posId/positions change).
  // Reads current store state and writes the cells immediately — covers
  // the paused-sim case where no ticks fire after modal-open, and the
  // mid-Hz-cap-window case where the panel-open transition lands between
  // two cap fires. While sim is running, the subscribeTick effect below
  // takes over for ongoing updates.
  useEffect(() => {
    if (!request || posId == null) return;
    const state = useStore.getState();
    const selPos = state.positions.find(p => p._id === posId);
    if (!selPos) return;
    const selIdx = state.positions.indexOf(selPos);
    const px = state.sim.prices?.[selIdx];
    const curPx = px != null ? px : selPos.entryPrice;
    writeOrderEntryCells(cellRefs.current, { curPx, shares: selPos.shares });
    writePosSelectOptions(posSelectRefs.current, {
      prices: state.sim.prices, positions: state.positions,
    });
  }, [request, posId, positions]);

  // Per-tick subscribeTick — gated on request && posId so closed-modal +
  // no-selection states have zero subscription cost (no Set entry on
  // tickSubscribers). hzCappedSubscribe @ DEFAULT_TICK_HZ_CAP_MS matches
  // TickProvider's cadence so curPx refresh rate is unchanged from
  // pre-Slice-22b-i.
  useEffect(() => {
    if (!request || posId == null) return;
    const sub = hzCappedSubscribe(subscribeTick, (payload) => {
      const { sim, positions: emitPositions } = payload;
      const idx = emitPositions.findIndex(p => p._id === posId);
      if (idx < 0) return;  // selected position closed mid-stream
      const px = sim.prices?.[idx];
      const selPos = emitPositions[idx];
      const curPx = px != null ? px : selPos?.entryPrice ?? null;
      writeOrderEntryCells(cellRefs.current, {
        curPx,
        shares: selPos?.shares ?? 0,
      });
      writePosSelectOptions(posSelectRefs.current, {
        prices: sim.prices, positions: emitPositions,
      });
    }, DEFAULT_TICK_HZ_CAP_MS);
    return () => sub.unsubscribe();
  }, [request, posId]);

  const open = !!request;

  const onClose = () => {
    setError(null);
    close();
  };

  const onConfirm = async () => {
    setError(null);
    const { sessionId, applySimSnapshot, showInsufficientCash } = useStore.getState();
    if (!sessionId) {
      setError(ERROR_COPY.NO_SIM);
      return;
    }
    try {
      const snap = await simApi.placeOrder(sessionId, {
        tab,
        orderType,
        posId,
        ticker,
        entryPrice: parseNum(price),
        shares:     parseNum(shares),
        trimShares: parseNum(trimShares),
        lmtPrice:   parseNum(lmtPrice),
      });
      applySimSnapshot(snap);
      onClose();
    } catch (err) {
      // D.2 semantic-mapped error codes — backend returns 400/404/409/422
      // with `{ error: <CODE>, message }`. Surface the user-friendly copy
      // when we recognize the code; fall back to the raw code otherwise.
      const code = err?.body?.error || err?.code || 'UNKNOWN';
      setError(ERROR_COPY[code] || `Order rejected: ${code}`);
      // INSUFFICIENT_CASH used to also trigger a dedicated popup before D.3 —
      // the lib/portfolio/orders.js path called showInsufficientCash directly.
      // Preserve that UX hook at the route-error boundary.
      if (code === 'INSUFFICIENT_CASH' && typeof showInsufficientCash === 'function') {
        showInsufficientCash({
          tab, orderType, ticker,
          entryPrice: parseNum(price),
          shares:     parseNum(shares),
          lmtPrice:   parseNum(lmtPrice),
        });
      }
    }
  };

  const onTickerBlur = () => {
    const v = (ticker || '').trim().toUpperCase();
    if (!v) return;
    const dup = positions.find(p => p.ticker === v);
    if (dup) setDupReq({ ticker: v, pos: dup });
  };

  const onDupAddOnto = () => {
    const targetId = dupReq?.pos?._id;
    setDupReq(null);
    // Re-open the panel scoped to the existing position with the Add tab.
    // The useEffect on `request` resets all form fields to the add-onto
    // shape (Beta 6 line 8216).
    if (targetId != null) openOrderPanel({ posId: targetId, tab: 'add' });
  };

  const onDupCancel = () => setDupReq(null);

  // Confirm button label
  const confirmLabel =
    orderType === 'lmt' ? 'Queue Limit Order'
    : tab === 'add'    ? (posId != null ? 'Add Shares' : 'Add Position')
    : tab === 'trim'   ? 'Submit Order (Trim)'
    :                    'Submit Order (Close All)';

  // Currently selected position (for trim/close/add-onto). Per-tick curPx
  // is no longer computed at render — the imperative writer above handles
  // all per-tick reactive sites (Current Price displays, limit-price
  // placeholders, Est. Proceeds, PosSelect option labels).
  const selPos = posId != null ? positions.find(p => p._id === posId) : null;

  return (
    <ProfilerWrap id="OrderEntryPanel">
    <>
      <div
        className={`op-backdrop ${open ? 'open' : ''}`}
        onClick={onClose}
      />
      <aside className={`order-panel ${open ? 'open' : ''}`}>
        <div className="op-header">
          <span className="op-title">Trade / Order Entry</span>
          <button className="op-close-btn" type="button" onClick={onClose}>×</button>
        </div>

        <div className="op-tabs">
          {['add', 'trim', 'close'].map(t => (
            <button
              key={t}
              type="button"
              className={`op-tab ${tab === t ? 'active' : ''}`}
              onClick={() => { setTab(t); setError(null); }}
            >
              {t === 'add' ? 'Add' : t === 'trim' ? 'Trim' : 'Close'}
            </button>
          ))}
        </div>

        <div className="op-body">
          <div className="op-type-row">
            <button
              type="button"
              className={`op-type-btn ${orderType === 'mkt' ? 'active' : ''}`}
              onClick={() => { setOrderType('mkt'); setError(null); }}
            >Market</button>
            <button
              type="button"
              className={`op-type-btn ${orderType === 'lmt' ? 'active' : ''}`}
              onClick={() => { setOrderType('lmt'); setError(null); }}
              disabled={!isActive}
              title={!isActive ? 'Limit orders require an active sim' : undefined}
            >Limit</button>
          </div>

          {/* ── ADD tab ───────────────────────────────────────────── */}
          {tab === 'add' && posId == null && (
            <>
              <Field label="Ticker">
                <input
                  type="text"
                  value={ticker}
                  maxLength={10}
                  placeholder="AAPL"
                  style={{ width: '100%', textTransform: 'uppercase' }}
                  onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  onBlur={onTickerBlur}
                />
              </Field>
              <Field label="Entry Price ($)">
                <input
                  type="number" placeholder="0.00" min="0.01" step="0.01"
                  value={price} onChange={(e) => setPrice(e.target.value)} style={{ width: '100%' }}
                />
              </Field>
              <Field label="Shares">
                <input
                  type="number" placeholder="0" min="1" step="1"
                  value={shares} onChange={(e) => setShares(e.target.value)} style={{ width: '100%' }}
                />
              </Field>
              {orderType === 'lmt' && (
                <Field label="Limit Price ($) — executes when price ≤ this">
                  <input
                    type="number" placeholder="0.00" min="0.01" step="0.01"
                    value={lmtPrice} onChange={(e) => setLmtPrice(e.target.value)} style={{ width: '100%' }}
                  />
                </Field>
              )}
              <InfoRow label="Available Cash" value={fmt$(cash)} />
            </>
          )}

          {tab === 'add' && posId != null && (
            selPos ? (
              <>
                <InfoRow label="Ticker"        value={<strong>{selPos.ticker}</strong>} />
                <InfoRow label="Current Price" valueRef={setCellRef('priceDisplay')} />
                <InfoRow label="Shares Held"   value={String(selPos.shares)} />
                <Field label="Add Price ($)">
                  <input
                    ref={setCellRef('addMktPlaceholder')}
                    type="number" min="0.01" step="0.01"
                    value={price} onChange={(e) => setPrice(e.target.value)} style={{ width: '100%' }}
                  />
                </Field>
                <Field label="Shares to Add">
                  <input
                    type="number" placeholder="0" min="1" step="1"
                    value={shares} onChange={(e) => setShares(e.target.value)} style={{ width: '100%' }}
                  />
                </Field>
                {orderType === 'lmt' && (
                  <Field label="Limit Price ($) — executes when price ≤ this">
                    <input
                      ref={setCellRef('addLmtPlaceholder')}
                      type="number" min="0.01" step="0.01"
                      value={lmtPrice} onChange={(e) => setLmtPrice(e.target.value)} style={{ width: '100%' }}
                    />
                  </Field>
                )}
                <InfoRow label="Available Cash" value={fmt$(cash)} />
              </>
            ) : (
              <p className="op-field-lbl" style={{ color: 'var(--faint)', fontStyle: 'italic' }}>
                Position not found.
              </p>
            )
          )}

          {/* ── TRIM tab ──────────────────────────────────────────── */}
          {tab === 'trim' && (
            positions.length === 0 ? (
              <Empty>No active positions to trim.</Empty>
            ) : selPos ? (
              <>
                <Field label="Position">
                  <PosSelect positions={positions} value={posId} onChange={setPosId} setOptRef={setOptRef} />
                </Field>
                <InfoRow label="Current Price" valueRef={setCellRef('priceDisplay')} />
                <InfoRow label="Shares Held"   value={String(selPos.shares)} />
                <hr className="op-divider" />
                <Field label="Shares to Sell">
                  <input
                    type="number" placeholder="0" min="1" step="1"
                    value={trimShares} onChange={(e) => setTrimShares(e.target.value)} style={{ width: '100%' }}
                  />
                </Field>
                {orderType === 'lmt' && (
                  <Field label="Limit Price ($) — sell when price ≥ this">
                    <input
                      ref={setCellRef('trimLmtPlaceholder')}
                      type="number" min="0.01" step="0.01"
                      value={lmtPrice} onChange={(e) => setLmtPrice(e.target.value)} style={{ width: '100%' }}
                    />
                  </Field>
                )}
              </>
            ) : null
          )}

          {/* ── CLOSE tab ─────────────────────────────────────────── */}
          {tab === 'close' && (
            positions.length === 0 ? (
              <Empty>No active positions to close.</Empty>
            ) : selPos ? (
              <>
                <Field label="Position to Close">
                  <PosSelect positions={positions} value={posId} onChange={setPosId} setOptRef={setOptRef} />
                </Field>
                <InfoRow label="Current Price" valueRef={setCellRef('priceDisplay')} />
                <InfoRow
                  label="Est. Proceeds"
                  value={<span ref={setCellRef('proceedsDisplay')} />}
                />
                {orderType === 'lmt' && (
                  <Field label="Limit Price ($) — close when price ≥ this">
                    <input
                      ref={setCellRef('closeLmtPlaceholder')}
                      type="number" min="0.01" step="0.01"
                      value={lmtPrice} onChange={(e) => setLmtPrice(e.target.value)} style={{ width: '100%' }}
                    />
                  </Field>
                )}
              </>
            ) : null
          )}

          {/* Confirm + error */}
          {(positions.length > 0 || tab === 'add' && posId == null) && (
            <button
              type="button"
              className="btn-op-confirm"
              onClick={onConfirm}
            >{confirmLabel}</button>
          )}
          {error && (
            <div className="op-err" style={{ display: 'block' }}>{error}</div>
          )}
        </div>
      </aside>

      <DuplicatePositionPopup
        open={!!dupReq}
        ticker={dupReq?.ticker}
        pos={dupReq?.pos}
        onAddOnto={onDupAddOnto}
        onCancel={onDupCancel}
      />
    </>
    </ProfilerWrap>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <label className="op-field-lbl">{label}</label>
      {children}
    </div>
  );
}

function InfoRow({ label, value, valueRef }) {
  // Slice 22b-i — `valueRef` is an optional ref callback for the value
  // <span>. Used by the imperative writer to update per-tick reactive
  // sites (Current Price displays, Est. Proceeds) without re-rendering
  // OrderEntryPanel. When `valueRef` is set, `value` is typically empty
  // / placeholder JSX; the writer fills in textContent on first Hz-cap
  // fire after mount.
  return (
    <div className="op-info-row">
      <span className="op-info-lbl">{label}</span>
      <span className="op-info-val" ref={valueRef}>{value}</span>
    </div>
  );
}

function Empty({ children }) {
  return (
    <p style={{
      fontFamily: 'var(--serif)', fontSize: 10, fontStyle: 'italic',
      color: 'var(--faint)', textAlign: 'center', padding: '.8rem 0',
    }}>{children}</p>
  );
}

// Slice 22b-i — `prices` prop dropped; per-option text is filled in
// imperatively by writePosSelectOptions on each Hz-cap fire from
// OrderEntryPanel's subscribeTick effect. The JSX option label uses
// `p.entryPrice` as the mount-time placeholder; the imperative writer
// overwrites with live price on first fire after mount. `setOptRef` is
// the curried ref-callback factory (key = position._id) from the parent.
function PosSelect({ positions, value, onChange, setOptRef }) {
  return (
    <select
      style={{ width: '100%' }}
      value={value ?? ''}
      onChange={(e) => onChange(parseInt(e.target.value, 10))}
    >
      {positions.map((p) => (
        <option key={p._id} value={p._id} ref={setOptRef(p._id)}>
          {p.ticker} — {p.shares} sh @ ${p.entryPrice.toFixed(2)}
        </option>
      ))}
    </select>
  );
}
