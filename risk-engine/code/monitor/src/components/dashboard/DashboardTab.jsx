// Tab 2 — Live Dashboard. Beta 6 source: lines 1518-1934.
//
// Layout:
//   Metric cards row (top)
//   VaR sticky bar (only when alerts active)
//   Limit-order queue (only when non-empty)
//   Two-col: portfolio chart + position-paths grid | position monitor
//   Risk signal log (collapsed when empty)
//   Closed-positions log (collapsed when empty)
//   Annual performance chart
//   Two-col bottom: VaR summary | Credit dashboard
//   Capital Account (collapsible)
//   Historical port log

import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';
import { TickProvider } from './TickContext.jsx';
import MetricCards from './MetricCards.jsx';
import VarStickyBar from './VarStickyBar.jsx';
import LmtQueue from './LmtQueue.jsx';
import PortfolioChart from './PortfolioChart.jsx';
import PositionPathsGrid from './PositionPathsGrid.jsx';
import PositionMonitor from './PositionMonitor.jsx';
import RiskSignalLog from './RiskSignalLog.jsx';
import ClosedLog from './ClosedLog.jsx';
import AnnualPerfChart from './AnnualPerfChart.jsx';
import VaRSummary from './VaRSummary.jsx';
import CreditDashboard from './CreditDashboard.jsx';
import CapitalAccount from './CapitalAccount.jsx';
import PortLog from './PortLog.jsx';

// <TickProvider> holds the single useSyncExternalStore subscription that
// feeds the per-tick payload to MetricCards / PositionMonitor / VaRSummary /
// CreditDashboard (Slice 18 (a), 2026-05-26). Pre-Slice-18 those four cards
// each registered an independent subscribeTickHzCapped wrapper, producing
// N=4 commit channels per notify (Slice 17 mechanism). The provider
// collapses them into one — React 18 auto-batches the sibling re-renders
// triggered by the single Context value change into one commit phase.
// See TickContext.jsx for full background + Q2-B Reverse-if note on App-
// root mount.
export default function DashboardTab() {
  return (
    <ProfilerWrap id="DashboardTab">
    <TickProvider>
      <MetricCards />
      <VarStickyBar />
      <LmtQueue />

      <div className="dash-two-col">
        <div>
          <PortfolioChart />
          <PositionPathsGrid />
        </div>
        <PositionMonitor />
      </div>

      <RiskSignalLog />
      <ClosedLog />
      <AnnualPerfChart />

      <div className="dash-bottom-row">
        <VaRSummary />
        <CreditDashboard />
      </div>

      <CapitalAccount />
      <PortLog />
    </TickProvider>
    </ProfilerWrap>
  );
}
