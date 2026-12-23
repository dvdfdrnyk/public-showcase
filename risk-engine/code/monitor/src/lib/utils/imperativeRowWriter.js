// Slice 21a (2026-05-26) — imperative per-row writer for PositionMonitor's
// per-tick textContent + color updates. Slice 21b (2026-05-26) — extended
// with VarCard cell + status label writers for VaRSummary's imperative
// bypass. Slice 22b-i (2026-05-26) — extended with OrderEntryPanel cell
// writer + PosSelect option writer for the modal's per-tick curPx display
// migration off the `useStore(s => s.sim.prices)` subscription. Slice
// 22b-ii (2026-05-26) — extended with LmtQueue per-row "Current" column
// writer for the trim/close branch's per-tick prices[posIdx] migration
// (buy/add-onto branch reads stable ghostPrice from order object;
// unified writer handles both action branches per order). All writers
// share the same shape: pure functions taking a refs object + a data
// snapshot, mutating only DOM properties (textContent, placeholder,
// className). Unit-testable without rendering React via plain-object refs
// (matches `reconcilerAttribution.test.js:8-14` convention).
//
// Why this exists: Slice 21's pre-scope chrome-devtools-mcp measurement
// attributed 2.07 ms/sec (0.90 ms/commit × 309 Hz-cap fires/window) to
// PositionMonitor — the dominant single React component contributor on
// `risk-engine-rewire` after Slice 18 (a)'s TickProvider collapse + Slice 20's
// LmtQueue narrow. The per-commit cost is React reconciling 50 rows × 9 cells
// per Hz-cap fire (text content + per-cell color + row background).
//
// Slice 21a's hybrid pattern (Q2 = C):
//   - useStore selectors keep row count / cash / idle / havePrices on React's
//     commit cycle (rare, structural changes).
//   - hzCappedSubscribe(subscribeTick, cb, 250) drives per-tick cell updates
//     OUTSIDE the React commit cycle — the component renders once on mount
//     with a stable skeleton (refs only, no textContent in JSX), and this
//     writer fills in the per-cell text + color per Hz-cap fire.
//
// Predicted reduction (pre-execution): 2.07 → ~0.10 ms/sec (~95% at the
// component; component drops to mount-only commits). Falsification target
// for the post-Slice-21a chrome-devtools-mcp re-measurement.
//
// Discuss-phase 2026-05-26 (STATE.md):
//   Q1 = B  Split into 21a (PM) + 21b (VaRSummary)
//   Q2 = C  Hybrid (useStore structural + subscribeTick cells)
//   Q3 = B  Text + colors imperative; guards/cash-row stay React
//   Q4 = A  hzCappedSubscribe @ 250ms (matches TickProvider DEFAULT_TICK_HZ_CAP_MS)
//   Q5 = A  Vitest helper specs + chrome-devtools-mcp re-measurement + focused smoke

import { fmt$, fmtPct, fmtPct2 } from './format.js';

// Color tokens mirror PositionMonitor.jsx's pre-Slice-21a inline literals
// (Beta 6 lines 1652-1675 markup). Centralised here so the imperative writer
// is the single source of truth; future row consumers (e.g. Slice 21b's
// VaRSummary writer) MUST NOT re-derive these.
const ROW_BG_POSITIVE = 'rgba(22,163,74,.04)';
const ROW_BG_NEGATIVE = 'rgba(220,38,38,.04)';
const ROW_BG_NEUTRAL  = 'transparent';
const WT_COLOR_DANGER  = '#f87171';   // wt > 0.25 — over-concentration
const WT_COLOR_WARN    = '#f59e0b';   // wt > 0.20 — approaching limit
const WT_COLOR_DEFAULT = 'inherit';
const PNL_COLOR_POS = '#4ade80';
const PNL_COLOR_NEG = '#f87171';

// Zero-crossing threshold for row background (matches Beta 6's per-row
// shading logic). Avoids visual flicker when PnL hovers around exactly 0
// during a tick — sub-cent drift stays neutral.
const PNL_ZERO_THRESHOLD = 0.01;

// Imperative writer for one PositionMonitor row's per-tick reactive cells.
// Caller is responsible for verifying the row's refs are populated (React
// ref callbacks fire on mount; first subscribeTick fire after a position-
// add may find the new row's refs not yet set — see PositionMonitor.jsx's
// loop guard).
//
// refs shape (one DOM element per role, populated by React ref callbacks
// during render):
//   { row, cur, mktVal, wt, pnlUSD, pnlPct, high, low }
//
// data shape (one row's reactive snapshot, computed by caller from the
// useStore.getState() snapshot inside the subscribeTick callback):
//   { px, entryPrice, shares, mv, dailyHigh, dailyLow }
export function writePositionRowCells(refs, data) {
  const { px, entryPrice, shares, mv, dailyHigh, dailyLow } = data;
  const mktVal = px * shares;
  const wt     = mv > 0 ? mktVal / mv : 0;
  const pnlUSD = (px - entryPrice) * shares;
  const pnlPct = entryPrice > 0 ? (px - entryPrice) / entryPrice : 0;

  const rowBg = pnlUSD >  PNL_ZERO_THRESHOLD ? ROW_BG_POSITIVE
              : pnlUSD < -PNL_ZERO_THRESHOLD ? ROW_BG_NEGATIVE
              : ROW_BG_NEUTRAL;
  const wtColor  = wt > 0.25 ? WT_COLOR_DANGER
                 : wt > 0.20 ? WT_COLOR_WARN
                 : WT_COLOR_DEFAULT;
  const pnlColor = pnlUSD >= 0 ? PNL_COLOR_POS : PNL_COLOR_NEG;

  refs.cur.textContent    = `$${px.toFixed(2)}`;
  refs.mktVal.textContent = fmt$(mktVal);
  refs.wt.textContent     = fmtPct2(wt);
  refs.pnlUSD.textContent = fmt$(pnlUSD);
  refs.pnlPct.textContent = fmtPct(pnlPct);
  refs.high.textContent   = `$${dailyHigh.toFixed(2)}`;
  refs.low.textContent    = `$${dailyLow.toFixed(2)}`;

  refs.row.style.background = rowBg;
  refs.wt.style.color       = wtColor;
  refs.pnlUSD.style.color   = pnlColor;
  refs.pnlPct.style.color   = pnlColor;
}

// Imperative writer for the cash row's two reactive cells. Cash row MOUNT
// stays React-managed (conditional on `cash > 0`); only mktVal + weight
// update per Hz-cap fire while mounted.
//
// refs shape: { mktVal, wt }
// data shape: { cash, mv }
export function writeCashRowCells(refs, data) {
  const { cash, mv } = data;
  refs.mktVal.textContent = fmt$(cash);
  refs.wt.textContent     = fmtPct2(mv > 0 ? cash / mv : 0);
}

// Slice 21b — CSS class strings mirror VaRSummary.jsx's pre-Slice-21b
// inline JSX literals (Beta 6 lines 1735-1779 markup). The `ph` modifier
// styles cells with no value (placeholder dash). Centralised here so the
// imperative writer is the single source of truth.
const VAR_CELL_CLASS_POPULATED = 'var-val';
const VAR_CELL_CLASS_PLACEHOLDER = 'var-val ph';
const VAR_CELL_PLACEHOLDER_TEXT = '—';

// Single-cell writer: applies populated/placeholder state per the Beta-6
// inline `fmtVal` helper. `isPct` selects fmtPct2 over fmt$ for the
// VaR 99% (%) cell — matches pre-Slice-21b VarCard's branching exactly.
function writeVarCell(ref, val, isPct) {
  if (val == null) {
    ref.textContent = VAR_CELL_PLACEHOLDER_TEXT;
    ref.className   = VAR_CELL_CLASS_PLACEHOLDER;
    return;
  }
  ref.textContent = isPct ? fmtPct2(val) : fmt$(val);
  ref.className   = VAR_CELL_CLASS_POPULATED;
}

// Imperative writer for one VarCard's 5 reactive cells (v95 / v99 / es99 /
// v995 / v99p). Called once per method (`p` / `mc` / `hs`) on each Hz-cap
// fire from VaRSummary's hzCappedSubscribe(subscribeTick, …) callback.
// VarCard's structural mount + More/Less expanded state stay React-
// managed (rare; user-action driven). Only the cell textContent + ph
// class flip per Hz-cap fire.
//
// refs shape: { v95, v99, es99, v995, v99p }
// data shape: { values } where `values` is `cache.varValues[methodKey]` —
//   `{ v95, v99, es99, v995, v99p }` when computed, or null/undefined when
//   the method hasn't produced a value yet (pre-sim or pre-first-cadence).
export function writeVarCardCells(refs, data) {
  const v = data.values || {};
  writeVarCell(refs.v95,  v.v95,  false);
  writeVarCell(refs.v99,  v.v99,  false);
  writeVarCell(refs.es99, v.es99, false);
  writeVarCell(refs.v995, v.v995, false);
  writeVarCell(refs.v99p, v.v99p, true);
}

// Imperative writer for VaRSummary's "· updated Xs ago" status label.
// Pre-Slice-21b the label was derived from `Date.now() - updatedAt` at
// render time, refreshed by the component's per-Hz-cap re-render. Post-
// Slice-21b VaRSummary doesn't re-render per-tick; this writer reproduces
// the same derivation per Hz-cap fire to preserve the refresh cadence
// (deliberate Beta-6 deviation per VaRSummary.jsx:83-93 — label freezes
// when sim is paused since no ticks fire; that contract is unchanged).
//
// Empty textContent when updatedAt is null (pre-first-VaR-cache) — the
// span stays mounted (React always renders it post-Slice-21b) but shows
// nothing. The leading "· " separator in the label string ensures the
// section title reads cleanly regardless of label state.
//
// ref shape: a single span element
// data shape: { updatedAt }  (timestamp ms; null when no VaR has been computed)
export function writeVarStatusLabel(ref, data) {
  const { updatedAt } = data;
  if (updatedAt == null) {
    ref.textContent = '';
    return;
  }
  const secs = (Date.now() - updatedAt) / 1000;
  ref.textContent = secs < 0.5 ? '· updated now' : `· updated ${secs.toFixed(1)}s ago`;
}

// Slice 22b-i — OrderEntryPanel imperative bypass writers. Modal-open path
// reads sim.prices ONLY when a position is selected (panel open with a
// posId — curPx display + PosSelect option labels + limit-price input
// placeholders). Pre-Slice-22b-i the per-tick reactivity came from the
// conditional selector `useStore(s => (request ? s.sim.prices : null))`
// which kept React's commit phase running per tick while modal-open.
// Post-Slice-22b-i the same UX (curPx fresh per Hz-cap fire) lands via
// imperative writes; the React commit phase fires only on structural
// change (tab switch, posId change, positions add/remove).
//
// CSS class for the "Est. Proceeds" green styling — matches Beta 6's
// per-tab `c-grn` literal on the close-tab proceeds span. The writer
// drops the class when curPx is null so the "—" placeholder reads
// neutral (consistent with the Beta-6 pre-prices fallback).
const PROCEEDS_CLASS_POSITIVE = 'c-grn';
const PROCEEDS_CLASS_PLACEHOLDER = '';

// Imperative writer for the six per-tick reactive sites on OrderEntryPanel.
// Caller is responsible for null-checking the ref shape — at most one tab
// is mounted at a time (Add / Trim / Close are mutually-exclusive
// conditional branches in JSX), so the writer guards each ref entry with
// `if (refs.X)` and silently skips the unmounted-tab sites.
//
// refs shape (each may be null when the corresponding JSX site is unmounted):
//   priceDisplay        : <span> ("Current Price" InfoRow value, one of 3 tabs)
//   proceedsDisplay     : <span> ("Est. Proceeds" Close-tab value)
//   addMktPlaceholder   : <input> (Add tab + posId, "Add Price")
//   addLmtPlaceholder   : <input> (Add tab + lmt orderType, "Limit Price")
//   trimLmtPlaceholder  : <input> (Trim tab + lmt orderType, "Limit Price")
//   closeLmtPlaceholder : <input> (Close tab + lmt orderType, "Limit Price")
//
// data shape: { curPx, shares }
//   curPx is the live price for the selected position (sim.prices[selIdx])
//   when available, falling back to position.entryPrice when not — same
//   precedence as pre-Slice-22b-i OrderEntryPanel.jsx:166-168. null when
//   no position is selected or the price array hasn't been populated yet.
//   shares is selPos.shares (positive integer) when a position is selected;
//   used for the Est. Proceeds product computation. 0 / undefined safe.
export function writeOrderEntryCells(refs, data) {
  const { curPx, shares } = data;
  const formatted = curPx != null ? `$${curPx.toFixed(2)}` : '—';
  const placeholderTxt = curPx != null ? curPx.toFixed(2) : '';

  if (refs.priceDisplay) refs.priceDisplay.textContent = formatted;

  if (refs.proceedsDisplay) {
    if (curPx != null && shares > 0) {
      refs.proceedsDisplay.textContent = fmt$(curPx * shares);
      refs.proceedsDisplay.className   = PROCEEDS_CLASS_POSITIVE;
    } else {
      refs.proceedsDisplay.textContent = '—';
      refs.proceedsDisplay.className   = PROCEEDS_CLASS_PLACEHOLDER;
    }
  }

  if (refs.addMktPlaceholder)   refs.addMktPlaceholder.placeholder   = placeholderTxt;
  if (refs.addLmtPlaceholder)   refs.addLmtPlaceholder.placeholder   = placeholderTxt;
  if (refs.trimLmtPlaceholder)  refs.trimLmtPlaceholder.placeholder  = placeholderTxt;
  if (refs.closeLmtPlaceholder) refs.closeLmtPlaceholder.placeholder = placeholderTxt;
}

// Imperative writer for PosSelect's per-option text content. Each option
// element shows `${ticker} — ${shares} sh @ $${cur}` where `cur` falls
// back to position.entryPrice when prices isn't populated (same precedence
// as pre-Slice-22b-i PosSelect at OrderEntryPanel.jsx:402).
//
// optionRefs: Map<positionId, HTMLOptionElement | null>. Populated by
// React ref callbacks during PosSelect render; entries may be missing or
// null briefly during mid-mount (position-add race). The writer iterates
// the positions array and skips per-position when the ref isn't yet
// populated, matching PositionMonitor.jsx:101's mid-mount race guard.
//
// data shape: { prices, positions }
//   prices is sim.prices array (or null when pre-sim); aligned to positions
//   by index. positions is the ordered store snapshot.
export function writePosSelectOptions(optionRefs, data) {
  const { prices, positions } = data;
  for (let i = 0; i < positions.length; i++) {
    const p  = positions[i];
    const el = optionRefs.get(p._id);
    if (el == null) continue;
    const cur = prices?.[i] ?? p.entryPrice;
    el.textContent = `${p.ticker} — ${p.shares} sh @ $${cur.toFixed(2)}`;
  }
}

// Slice 22b-ii — LmtQueue per-row "Current" column writer. Pre-Slice-22b-ii
// the column read came from a conditional selector `useStore(s => s.sim
// .lmtOrders.length > 0 ? s.sim.prices : null)` (Slice 20 narrowing) that
// fired per-tick when queue was non-empty. Post-Slice-22b-ii the same
// per-tick semantic lands via subscribeTick + hzCappedSubscribe.
//
// Action-branched logic mirrors pre-Slice-22b-ii LmtQueue.jsx:62-67:
//   - buy / add-onto: cur = o.ghostPrice (stable per order; backend writes
//     ghostPrice once on order placement, doesn't update per-tick — the
//     pre-Slice-22b-ii React render path effectively wrote the same value
//     per tick too, just via reconciliation).
//   - trim / close: cur = prices[posIdx] where posIdx is the matched
//     position's array index (per-tick live price).
//   - fallback: "—" placeholder when cur is null (posId not in positions,
//     prices array empty pre-sim, etc.).
//
// refs: Map<orderId, HTMLTableCellElement | null>. Populated by React ref
// callbacks during LmtQueue render. Entries may be missing or null briefly
// during mid-mount (order-add race); writer skips per-order on null ref.
//
// data shape: { orders, prices, positions }
//   orders is sim.lmtOrders (ordered array of pending limit orders);
//   prices is sim.prices (or null/undefined when pre-sim);
//   positions is the ordered positions array.
export function writeLmtQueueRowCells(refs, data) {
  const { orders, prices, positions } = data;
  for (const o of orders) {
    const el = refs.get(o.id);
    if (el == null) continue;
    let cur = null;
    if ((o.action === 'buy' || o.action === 'add-onto') && o.ghostPrice != null) {
      cur = o.ghostPrice;
    } else if (o.posId != null) {
      const posIdx = positions.findIndex(p => p._id === o.posId);
      if (posIdx >= 0 && prices != null) cur = prices[posIdx];
    }
    el.textContent = cur != null ? fmt$(cur) : '—';
  }
}

// Fix 3 (2026-06-17) — PositionPathsGrid per-cell header writer. Ports
// Beta-6 `_updatePosChartHeaders` (line 5708), which ran EVERY tick and
// wrote each cell's day-change %, day-change color, vol label, and the
// "$px  N sh  P&L: ±$N" detail line off `sim.prices[i]` + `sim.openPrices[i]`.
//
// Pre-fix the React port rendered these three values directly from
// `useStore(s => open ? s.sim.prices : null)` / `openPrices`, but the SSE
// onTick handler never writes sim.prices to the store (it feeds the
// tick-subscriber registry only — W-mirror deleted Slice 22b-iii). So the
// store's sim.prices / sim.openPrices only refreshed at a day_boundary, and
// the cell numbers froze between simulated days even though the per-cell
// Plotly line (which DOES read the registry) kept extending. This writer
// moves the three numbers onto the same per-tick imperative channel as the
// chart line (PositionMonitor / OrderEntryPanel precedent), so they update
// live as the sim runs.
//
// refs shape (per cell, populated by React ref callbacks):
//   { chg, vol, details }
//     chg     : <span class="pos-chart-chg">  — day-change % + color
//     vol     : <div  class="pos-chart-vol">   — blended-vol label (optional)
//     details : <div  class="pos-chart-details"> — "$px  N sh  P&L: ±$N"
//
// data shape (one cell's reactive snapshot):
//   { px, openPx, entryPrice, shares, blendedVol }
//     px / openPx come from sim.prices[i] / sim.openPrices[i]; the others
//     from the position object.
export function writePositionPathCells(refs, data) {
  const { px, openPx, entryPrice, shares, blendedVol } = data;
  if (px == null) return;
  const dayChg = openPx > 0 ? (px - openPx) / openPx : 0;
  const cumPnl = (px - entryPrice) * shares;

  if (refs.chg) {
    const sign = dayChg >= 0 ? '+' : '';
    refs.chg.textContent = `${sign}${(dayChg * 100).toFixed(2)}%`;
    refs.chg.style.color = dayChg >= 0 ? 'var(--grn)' : 'var(--red)';
  }
  if (refs.vol) {
    const bv = blendedVol ?? 0;
    refs.vol.textContent = bv > 0 ? `Vol: ${(bv * 100).toFixed(1)}%` : '';
  }
  if (refs.details) {
    // Detail line "$px  N sh  P&L: +-$N". Mirrors the pre-fix React JSX
    // verbatim: 2+1+2 non-breaking spaces (U+00A0) + Unicode minus (U+2212)
    // for negative P&L. P&L via fmt$ (thousands separator) matches the React
    // port; the ONLY behavioral change is these now refresh per tick instead
    // of freezing between simulated days.
    const pnlFormatted = cumPnl >= 0 ? `+${fmt$(cumPnl)}` : `−${fmt$(-cumPnl)}`;
    refs.details.textContent =
      `$${px.toFixed(2)}  ${shares} sh  P&L: ${pnlFormatted}`;
  }
}
