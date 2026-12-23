// Tab 3 — Analytics. Beta 6 source: lines 1940-2148.
//
// Section ordering follows Beta 6 markup:
//   4.1 Concentration  → 4.2 VaR Term Structure  → 4.3 Credit Sensitivity
//   → 4.4 SBLOC Utilization  → 13 Drawdown Chart  → 13 Rolling Analytics
//   → 13 Performance & Risk metric grid

import ConcentrationCard from './ConcentrationCard.jsx';
import VarTermStructureCard from './VarTermStructureCard.jsx';
import SensTableCard from './SensTableCard.jsx';
import SBLOCUtilCard from './SBLOCUtilCard.jsx';
import DrawdownChartCard from './DrawdownChartCard.jsx';
import RollingAnalyticsCard from './RollingAnalyticsCard.jsx';
import PerfDashboardCard from './PerfDashboardCard.jsx';

export default function AnalyticsTab() {
  return (
    <>
      <ConcentrationCard />
      <VarTermStructureCard />
      <SensTableCard />
      <SBLOCUtilCard />
      <DrawdownChartCard />
      <RollingAnalyticsCard />
      <PerfDashboardCard />
    </>
  );
}
