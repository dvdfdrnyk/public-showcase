// Slice 18 (a) — single shared useSyncExternalStore for the per-tick payload.
//
// Background: per Slice 17's structural multiplier diagnostic, each
// useSyncExternalStore subscriber on the tick registry produces an
// independent React commit phase per emission (no cross-subscriber batching,
// by useSyncExternalStore's tear-prevention design). Before Slice 18, four
// dashboard cards (MetricCards / CreditDashboard / PositionMonitor /
// VaRSummary) each registered their own subscribeTickHzCapped wrapper at
// module scope, producing N=4 independent commit channels per notify.
//
// Slice 18 collapses those into one: a single useSyncExternalStore call
// lives in <TickProvider>, the payload is distributed via React Context,
// and consumer re-renders ride React 18's automatic sibling-batching (one
// commit phase covers all consumers since the trigger is one parent state
// change). Predicted App-commits/tick at 50pos/speed=10/line/grid-closed:
// 2.92 -> ~1.5-2.0 (-40 to -50%) per Slice 17's mechanism analysis.
//
// Hz cap default 250ms (4 Hz) preserves the per-component cap semantics
// the four cards apply today. POSITION_MONITOR_HZ_CAP_MS +
// VAR_SUMMARY_HZ_CAP_MS (both 250ms pre-Slice-18) fold into the single
// provider cap; if per-consumer caps ever diverge, the provider's cap arg
// can be lifted as a prop.
//
// Q2-B Reverse-if (logged at slice ship): provider mounts at DashboardTab.
// Reverse-if trigger: future tabs (Setup, Analytics) gain per-tick
// consumers. At that point, lift the provider to <App> root so a single
// subscription covers cross-tab consumers.

import { createContext, useContext, useSyncExternalStore } from 'react';
import { subscribeTick, getTickSnapshot } from '../../store/index.js';
import { hzCappedSubscribe } from '../../lib/utils/hzCappedSubscribe.js';

export const DEFAULT_TICK_HZ_CAP_MS = 250;

// Module-scope wrapper for a stable subscribe reference per React's
// useSyncExternalStore contract. Each <TickProvider> mount creates its own
// hzCappedSubscribe instance with its own Hz-cap state; unmount cleans up
// via the unsubscribe returned from the closure.
const subscribeTickHzCapped = (cb) =>
  hzCappedSubscribe(subscribeTick, cb, DEFAULT_TICK_HZ_CAP_MS).unsubscribe;

// Sentinel distinguishes "no provider" from a payload that happens to be
// falsy. useTickPayload throws on the sentinel for fail-loud diagnostics
// (mounting a tick consumer outside <TickProvider> is a bug, not a recoverable
// runtime condition).
const NO_PROVIDER = Symbol('TickContext.NO_PROVIDER');

const TickContext = createContext(NO_PROVIDER);

export function TickProvider({ children }) {
  const payload = useSyncExternalStore(subscribeTickHzCapped, getTickSnapshot);
  return <TickContext.Provider value={payload}>{children}</TickContext.Provider>;
}

export function useTickPayload() {
  const payload = useContext(TickContext);
  if (payload === NO_PROVIDER) {
    throw new Error('[risk-engine] useTickPayload must be called inside <TickProvider>');
  }
  return payload;
}
