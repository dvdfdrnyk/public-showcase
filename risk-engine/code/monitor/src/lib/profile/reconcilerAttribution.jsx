// Per-component reconciler attribution via React's built-in <Profiler> API.
// Sibling of the rafThrottledSubscribe / hzCappedSubscribe helpers — this one
// is a measurement spike helper, not a render-path optimization. Wraps suspect
// components so a 50pos/speed=10 chrome-devtools-mcp trace can attribute the
// reconciler floor (296-313 ms/sec observed across all baselines on the
// risk-engine-rewire branch) to specific fibers — input to the next slice's
// migration scope.
//
// Why this exists: 2026-05-25 Hz cap on tick-registry subscribe for
// MetricCards + CreditDashboard delivered a predicted ~40% reconciler
// reduction → ACTUAL ~5% (within the 296-313 ms/sec noise band). The
// prediction was folk-knowledge: MetricCards + CreditDashboard are LIGHT
// contributors (6 metric spans + 1 SVG arc + a small breakdown table). The
// reconciler floor is held by heavier components — PositionMonitor's 50-row
// list with per-row delta/color, ConcentrationCard, RiskLog, sticky-bar
// alerts, OrderEntryPanel. Per-component reconciler attribution before
// Hz-cap or migration scoping is the missing pre-step. See memory
// `feedback_per_component_reconciler_attribution`.
//
// Discuss-phase 2026-05-25 (STATE.md):
//   Q1 = A  React's built-in <Profiler> API     (over DevTools extension / Performance API / hybrid)
//   Q2 = C  Suspects + reference + App outer    (8 components + outer wrap)
//   Q3 = A  Same as prior baselines             (50pos/speed=10/line-mode/grid-closed, ~20-22s)
//   Q4 = B  Behind a Vite env flag              (VITE_PROFILE_RECONCILER; default off; re-measurable)
//   Q5 = A  In-memory aggregator + JSON dump    (window.__getReconcilerAttribution())
//   Q6 = A  Standalone helper module            (this file)
//
// Usage:
//   // env: VITE_PROFILE_RECONCILER=1   (in .env.local, or set on the vite/preview command)
//   import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';
//   export default function PositionMonitor() {
//     return (
//       <ProfilerWrap id="PositionMonitor">
//         { /* existing return tree */ }
//       </ProfilerWrap>
//     );
//   }
//
// Read attribution at end of measurement window (chrome-devtools-mcp
// evaluate_script returns the structured object):
//   window.__getReconcilerAttribution()
//   //   { PositionMonitor: { totalActualDuration, totalBaseDuration,
//   //                         commitCount, mountCount, updateCount,
//   //                         firstCommitTime, lastCommitTime,
//   //                         avgActualMs, avgBaseMs,
//   //                         actualMsPerSec, baseMsPerSec },
//   //     LmtQueue: { ... }, ... }
//
// Reset between measurement windows:
//   window.__resetReconcilerAttribution()
//
// When VITE_PROFILE_RECONCILER is unset (default), ProfilerWrap is a
// passthrough — no React <Profiler> fiber added, no onRender overhead, no
// aggregator side effects. Zero cost in production builds.

import { Profiler } from 'react';

// Aggregator keyed by Profiler id. Each entry tracks cumulative
// actualDuration / baseDuration / commit count + first/last commit
// time. `actualMsPerSec` (computed on read) is the per-second cost
// proxy comparable across the prior chrome-devtools-mcp baselines.
const aggregator = {};

// Exported under an underscore name to mark it as the internal callback
// passed to <Profiler onRender>. Exported for direct unit testing without
// rendering a React tree.
export function _onRender(id, phase, actualDuration, baseDuration, _startTime, commitTime) {
  let entry = aggregator[id];
  if (entry == null) {
    entry = aggregator[id] = {
      totalActualDuration: 0,
      totalBaseDuration: 0,
      commitCount: 0,
      mountCount: 0,
      updateCount: 0,
      nestedUpdateCount: 0,
      firstCommitTime: commitTime,
      lastCommitTime: commitTime,
    };
  }
  entry.totalActualDuration += actualDuration;
  entry.totalBaseDuration += baseDuration;
  entry.commitCount += 1;
  if (phase === 'mount') entry.mountCount += 1;
  else if (phase === 'update') entry.updateCount += 1;
  else if (phase === 'nested-update') entry.nestedUpdateCount += 1;
  entry.lastCommitTime = commitTime;
}

// Snapshot of the current aggregator state with derived per-id metrics:
//   avgActualMs / avgBaseMs    — mean actual/base duration per commit (ms)
//   actualMsPerSec             — total actual duration / window seconds
//   baseMsPerSec               — total base duration / window seconds
// Returns a defensive copy so callers can't mutate the live aggregator.
export function getReconcilerAttribution() {
  const out = {};
  for (const [id, entry] of Object.entries(aggregator)) {
    const row = { ...entry };
    if (entry.commitCount > 0) {
      row.avgActualMs = entry.totalActualDuration / entry.commitCount;
      row.avgBaseMs = entry.totalBaseDuration / entry.commitCount;
    }
    const windowMs = entry.lastCommitTime - entry.firstCommitTime;
    if (windowMs > 0) {
      row.windowMs = windowMs;
      row.actualMsPerSec = (entry.totalActualDuration / windowMs) * 1000;
      row.baseMsPerSec = (entry.totalBaseDuration / windowMs) * 1000;
    }
    out[id] = row;
  }
  return out;
}

export function resetReconcilerAttribution() {
  for (const k of Object.keys(aggregator)) delete aggregator[k];
}

// Evaluated at call time (not module load) so tests can flip the flag via
// vi.stubEnv between cases. Per-render cost is one property read — negligible
// even at 10Hz tick rate × 9 wrapped components.
function isProfilingEnabled() {
  return !!import.meta.env.VITE_PROFILE_RECONCILER;
}

// When the env flag is off, returns children directly — no <Profiler> fiber,
// no onRender overhead. When on, wraps in React's <Profiler> with the
// aggregator-updating onRender callback.
export function ProfilerWrap({ id, children }) {
  if (!isProfilingEnabled()) return children;
  return (
    <Profiler id={id} onRender={_onRender}>
      {children}
    </Profiler>
  );
}

// Attach to window so chrome-devtools-mcp evaluate_script can read the
// aggregator at the end of a measurement window without needing to import
// anything. Guarded for SSR / node-env test runs where `window` is absent.
if (typeof window !== 'undefined') {
  window.__getReconcilerAttribution = getReconcilerAttribution;
  window.__resetReconcilerAttribution = resetReconcilerAttribution;
}
