import { useEffect } from 'react';
import AppHeader from './components/layout/AppHeader.jsx';
import TabNav from './components/layout/TabNav.jsx';
import SetupTab from './components/setup/SetupTab.jsx';
import DashboardTab from './components/dashboard/DashboardTab.jsx';
import AnalyticsTab from './components/analytics/AnalyticsTab.jsx';
import AddCapitalModal from './components/modals/AddCapitalModal.jsx';
import InsufficientCashPopup from './components/modals/InsufficientCashPopup.jsx';
import OrderEntryPanel from './components/modals/OrderEntryPanel.jsx';
import AlterRiskyModal from './components/modals/AlterRiskyModal.jsx';
import VarAlertPopup from './components/modals/VarAlertPopup.jsx';
import ExportPDFPrecheckPopup from './components/modals/ExportPDFPrecheckPopup.jsx';
import ExportPDFProgressOverlay from './components/modals/ExportPDFProgressOverlay.jsx';
import ConfirmRemovePositionPopup from './components/modals/ConfirmRemovePositionPopup.jsx';
import ConfirmNewSessionModal from './components/modals/ConfirmNewSessionModal.jsx';
import ConfirmResetSessionModal from './components/modals/ConfirmResetSessionModal.jsx';
import { useSimulation } from './hooks/useSimulation.js';
import { useStore } from './store/index.js';
import RoleGate from './components/RoleGate.jsx';
import MonitorPanel from './components/MonitorPanel.jsx';

export default function App() {
  // 08-11: gate the ENTIRE monitor on a devops bearer (D-11). Additive wrap —
  // the existing simulator app renders unchanged once authorized.
  return (
    <RoleGate>
      <MonitorApp />
    </RoleGate>
  );
}

function MonitorApp() {
  // Drives the engine + listeners. Mounted at the root so listeners outlive
  // tab switches and the interval keeps running while the user navigates.
  useSimulation();

  // activeTab moved to ui slice so the Export PDF pipeline can flip tabs
  // from outside React.
  const activeTab    = useStore(s => s.ui.activeTab);
  const setActiveTab = useStore(s => s.setActiveTab);

  // Beta 6 line 5312: unlock Dashboard + Analytics when sim starts (or has
  // ever started — we use cache.mv as the unlock signal). Auto-switch to
  // Dashboard on first sim start.
  const isActive  = useStore(s => s.sim.running || s.sim.paused);
  const wasActive = useStore(s => s.cache.mv != null);
  useEffect(() => {
    if (isActive && activeTab === 'setup') setActiveTab('dashboard');
    // Run once when sim transitions to active.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive]);

  const tabs = [
    { id: 'setup',     label: 'Portfolio Setup', locked: false },
    { id: 'dashboard', label: 'Live Dashboard',  locked: !wasActive && !isActive },
    { id: 'analytics', label: 'Analytics',       locked: !wasActive && !isActive },
  ];

  return (
    <>
      {/* 08-11: dev/ops monitor surfaces — cross-portfolio overview + switcher +
          per-account time-advance + pipeline-health + activity feed + reason
          codes. Mounted ABOVE the existing simulator; everything below is the
          UNCHANGED reused sim dashboard (zero regression, Req 8/D-10). */}
      <MonitorPanel />
      <AppHeader />
      <TabNav tabs={tabs} active={activeTab} onSelect={setActiveTab} />
      <main>
        <div className="tab-content-area">
          {activeTab === 'setup'     && <SetupTab />}
          {activeTab === 'dashboard' && <DashboardTab />}
          {activeTab === 'analytics' && <AnalyticsTab />}
        </div>
      </main>

      {/* Modals — rendered at the root so they sit above all tabs */}
      <AddCapitalModal />
      <InsufficientCashPopup />
      <OrderEntryPanel />
      <AlterRiskyModal />
      <VarAlertPopup />
      <ExportPDFPrecheckPopup />
      <ExportPDFProgressOverlay />
      <ConfirmRemovePositionPopup />
      <ConfirmNewSessionModal />
      <ConfirmResetSessionModal />
    </>
  );
}
