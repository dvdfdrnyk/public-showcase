// Beta 6 lines 1735-1779 (markup) + setVaR (line 6652). 3-card grid: Parametric,
// Monte Carlo, Historical Simulation. "More" expands VaR 99.5% + VaR 99% (%).
// var-update-status shows "updated Xs ago" recomputed every render.
//
// Slice 3 of the per-component reconciler attribution work (2026-05-25)
// identified VaRSummary as the second-largest wrapped contributor at 1.71
// ms/sec; the slice (i) collapsed two whole-ref useStore calls into one
// useSyncExternalStore subscription with a 250ms Hz cap, and (ii) dropped
// an internal setInterval(setNow, 500ms) by deriving the "updated Xs ago"
// label from Date.now() at render time.
//
// Slice 18 (a) 2026-05-26 folded this component's per-mount
// subscribeTickHzCapped wrapper into the shared <TickProvider>; the
// VAR_SUMMARY_HZ_CAP_MS = 250 constant from Slice 3 lived at the provider
// as DEFAULT_TICK_HZ_CAP_MS.
//
// Slice 21b 2026-05-26 — useRef + textContent imperative bypass. Sibling
// to Slice 21a's PositionMonitor refactor. Same hybrid Option-C pattern:
// VarCard inlined into VaRSummary (the abstraction was used in exactly one
// place — see grep at slice scoping); 3 cards × 5 cells = 15 reactive
// textContent + className sites flow through `writeVarCardCells` (one
// helper call per method, called from VaRSummary's hzCappedSubscribe
// callback). Status label "updated Xs ago" written by `writeVarStatusLabel`
// per Hz-cap fire — preserves the per-tick refresh cadence the user sees
// today without re-rendering VaRSummary.
//
// Discuss-phase 2026-05-26 Slice 21b — Slice 21b-specific Qs (Q's from
// Slice 21a discuss carry over: Q1=B split into 21a+21b, Q2=C hybrid
// useStore+subscribeTick, Q4=A hzCappedSubscribe @ 250ms, Q5=A Vitest +
// chrome-devtools-mcp + smoke):
//   Q1 = A  Inline VarCard into VaRSummary           (over keep-with-prop-callback / forwardRef)
//   Q2 = A  Imperative status refresh per Hz-cap     (over fire-only-on-varLastUpdateTime-change / drop label)
//   Q3 = A  Text + ph class toggle                   (over text-only / drop ph class entirely)
//
// What stays React-managed:
//   - 3 var-card divs mount on initial render (static set; no add/remove).
//   - Internal `expanded` useState for More/Less toggle per card (user-
//     action driven; rare; structural).
//   - Toggle button onClick handler (event handler attachment via JSX).
//   - `var-more-section` open/closed className driven by `expanded` state.
//
// What's imperative (written per Hz-cap fire, OUTSIDE React's commit cycle):
//   - 5 var-val cells per card × 3 cards = 15 textContent sites
//   - Same 15 className sites (toggle between 'var-val' and 'var-val ph')
//   - 1 status label textContent ("· updated Xs ago" or '')
//
// Predicted reduction (falsification target for the post-Slice-21b chrome-
// devtools-mcp re-measurement at canonical 50pos/speed=10/line/grid-closed):
// VaRSummary 1.28 → ~0 ms/sec (component commits only on Expand/Collapse
// clicks, not on Hz-cap fires). Per the Slice 21a "diagnostic was 6× too
// conservative" finding, the App-level absolute saving may exceed the
// component-level number — VaRSummary's 15-fiber subtree is smaller than
// PositionMonitor's 450-fiber subtree so the parent-undercount amplification
// effect should be smaller in absolute terms, but the mechanism is the same.
//
// Slice does NOT lift to 23-street NestJS — pure React rendering pattern
// (useRef + DOM textContent) with no NestJS analog. Architectural
// principle (collapse per-tick rendering work into one shared imperative
// path) carries to NestJS's service-event-emitter consumer pattern but
// the backend production cadence is 1Hz per `varCadence` with no per-tick
// rendering.

import { useEffect, useRef, useState } from 'react';
import { subscribeTick } from '../../store/index.js';
import { hzCappedSubscribe } from '../../lib/utils/hzCappedSubscribe.js';
import {
  writeVarCardCells,
  writeVarStatusLabel,
} from '../../lib/utils/imperativeRowWriter.js';
import { DEFAULT_TICK_HZ_CAP_MS } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

const METHODS = [
  { key: 'p',  cls: 'var-card-param', title: 'Parametric',    sub: null              },
  { key: 'mc', cls: 'var-card-mc',    title: 'Monte Carlo',   sub: '(10,000 paths)' },
  { key: 'hs', cls: 'var-card-hs',    title: 'Historical Sim',sub: '(2,520 scen.)'  },
];

export default function VaRSummary() {
  // Local UI state for More/Less expanded toggle per method card. User-
  // action driven; rare; structural. VaRSummary re-renders when expanded
  // changes — that's the ONLY React commit path post-Slice-21b.
  const [expanded, setExpanded] = useState({ p: false, mc: false, hs: false });

  // cardRefs: { p: { v95, v99, es99, v995, v99p }, mc: {...}, hs: {...} }.
  // Populated by curried ref callbacks during render. Cells inside
  // var-more-section ARE always mounted (className toggles, no conditional
  // render), so refs stay populated across expand/collapse — no race window
  // from the More/Less toggle.
  const cardRefs = useRef({});
  // statusRef: the single span for "· updated Xs ago". Always mounted
  // post-Slice-21b (pre-Slice-21b React mounted/unmounted via `{status && …}`).
  // Empty textContent when no VaR has been computed yet.
  const statusRef = useRef(null);

  useEffect(() => {
    // Hz-capped imperative writer — same 250ms cadence as TickProvider
    // (DEFAULT_TICK_HZ_CAP_MS) so the staleness contract users see is
    // unchanged from pre-Slice-21b.
    const sub = hzCappedSubscribe(subscribeTick, (payload) => {
      const { cache } = payload;
      const varValues = cache.varValues;
      for (const m of METHODS) {
        const refs = cardRefs.current[m.key];
        if (refs == null) continue;  // card not yet mounted (mid-mount race)
        // Bail out if any of the 5 cell refs is missing — happens during
        // the brief window between React's ref-callback null-fire and the
        // new callback's element-fire on each VaRSummary re-render. The
        // partial-refs case writes to undefined.textContent which throws.
        if (refs.v95 == null || refs.v99 == null || refs.es99 == null ||
            refs.v995 == null || refs.v99p == null) continue;
        writeVarCardCells(refs, { values: varValues?.[m.key] });
      }
      if (statusRef.current != null) {
        writeVarStatusLabel(statusRef.current, { updatedAt: cache.varLastUpdateTime });
      }
    }, DEFAULT_TICK_HZ_CAP_MS);
    return () => sub.unsubscribe();
  }, []);

  // Curried ref callback. Each cell's setCardRef closure has a fresh
  // identity per render — React fires old(null) then new(el) for each
  // cell on VaRSummary re-renders (which happen only on expanded toggle).
  // We tolerate the brief null state inside the subscriber loop via the
  // per-cell null guard above. On true unmount (component unmount),
  // useEffect cleanup unsubscribes first so the loop won't fire against
  // stale refs.
  const setCardRef = (methodKey, cellKey) => (el) => {
    if (el == null) return;
    if (cardRefs.current[methodKey] == null) cardRefs.current[methodKey] = {};
    cardRefs.current[methodKey][cellKey] = el;
  };

  return (
    <ProfilerWrap id="VaRSummary">
    <div>
      <div className="section-card">
        <div className="section-title">
          Value at Risk — All Methods (1-Day Horizon)
          {/* Status span ALWAYS mounted post-Slice-21b; writeVarStatusLabel
              sets textContent to '' when updatedAt is null, mimicking
              the pre-Slice-21b conditional render. */}
          <span ref={statusRef} className="var-update-status" />
        </div>
        <div className="var-grid">
          {METHODS.map(m => (
            <div key={m.key} className={`var-card ${m.cls}`}>
              <div className="var-card-title">
                {m.title}{m.sub && <span style={{ fontSize: 8, fontWeight: 400, fontStyle: 'italic' }}> {m.sub}</span>}
              </div>
              <div className="var-row">
                <span className="var-lbl">VaR 95%</span>
                <span ref={setCardRef(m.key, 'v95')} className="var-val ph">—</span>
              </div>
              <div className="var-row var-row-headline">
                <span className="var-lbl">VaR 99%</span>
                <span ref={setCardRef(m.key, 'v99')} className="var-val ph">—</span>
              </div>
              <div className="var-row">
                <span className="var-lbl">ES 99%</span>
                <span ref={setCardRef(m.key, 'es99')} className="var-val ph">—</span>
              </div>
              <div className={`var-more-section ${expanded[m.key] ? 'open' : ''}`}>
                <div className="var-row">
                  <span className="var-lbl">VaR 99.5%</span>
                  <span ref={setCardRef(m.key, 'v995')} className="var-val ph">—</span>
                </div>
                <div className="var-row">
                  <span className="var-lbl">VaR 99% (%)</span>
                  <span ref={setCardRef(m.key, 'v99p')} className="var-val ph">—</span>
                </div>
              </div>
              <button
                className="var-more-toggle"
                type="button"
                onClick={() => setExpanded(e => ({ ...e, [m.key]: !e[m.key] }))}
              >
                {expanded[m.key] ? '▲ Less' : '▼ More'}
              </button>
            </div>
          ))}
        </div>
        <p className="info-note" style={{ marginTop: '.5rem' }}>
          Parametric: variance-covariance with pairwise historical correlations
          (ρ slider used for tickers without fetched data). MC &amp; Hist update ~1×/second
          (speed-adaptive). MC uses simple-return aggregation (Jensen-corrected). Hist uses
          embedded t(4) fat-tail distribution; upgraded per-ticker when CSV provided.
        </p>
      </div>
    </div>
    </ProfilerWrap>
  );
}
