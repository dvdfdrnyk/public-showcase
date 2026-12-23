// UI slice — navigation + modal flags that aren't tightly coupled to sim or
// portfolio data. Beta 6 kept these in DOM (active tab via classList toggles,
// gear-popup open/close as `style.display`); the refactor centralises them so
// non-React modules (the Export PDF pipeline in particular) can drive UI from
// outside the component tree.
//
// activeTab and posPathsExpanded historically lived in component-local React
// state. They were lifted here when the Export PDF pipeline needed to switch
// tabs and force-expand the per-position grid before capturing chart images.
// Components that previously owned this state now read it from the store.

const initialUi = Object.freeze({
  // Tab navigation. Used to live as `useState` inside App.jsx; lifted so the
  // Export PDF pipeline can flip to 'dashboard' before capturing charts.
  activeTab: 'setup',           // 'setup' | 'dashboard' | 'analytics'

  // PositionPathsGrid expanded/collapsed. Used to live inside the component;
  // lifted so the Export PDF pipeline can force the grid open before capture
  // (per-position charts only mount when expanded).
  posPathsExpanded: false,

  // Export PDF pipeline state. All null/false when no export is in progress.
  // pdfPrecheckOpen + pdfPrecheckContext drive ExportPDFPrecheckPopup.
  // pdfExportPhase + pdfExportProgress + pdfExportFailures drive
  // ExportPDFProgressOverlay.
  pdfPrecheckOpen:    false,
  pdfPrecheckContext: null,     // null | { needsTabSwitch, needsExpand, needsPause }
  pdfExportPhase:     null,     // null | 'pausing' | 'loading' | 'capturing' | 'retrying' | 'failure' | 'opening'
  pdfExportProgress:  { done: 0, total: 0 },
  pdfExportFailures:  [],       // array of { key, ticker } for charts that failed
  pdfExportTotalCharts: 0,      // total # of charts the pipeline tried to capture (used by failure popup denominator)

  // Confirm-remove popup. Beta 6 deletes positions silently when the user
  // hits the row × button (line 3367). The refactor adds an explicit
  // confirmation step — see DEVIATIONS.md "Confirm-on-remove for portfolio
  // positions". Set to non-null to open the popup; the popup component
  // reads it to render the right body text + dispatch the right action.
  removeConfirm:      null,     // null | { mode: 'single', posId: number, ticker: string } | { mode: 'all' }

  // Confirm-new-session popup (C.4 refinement, 2026-05-21). The header
  // "New Sim" button gates on this — accidental click would otherwise
  // abandon a live session with no undo. Set true to open the popup;
  // ConfirmNewSessionModal reads this flag and triggers
  // `sessionBootstrap.startNewSession()` on confirm.
  confirmNewSession:  false,

  // Confirm-reset-session popup (C.4 refinement, 2026-05-21). Both Reset
  // call sites (header LifecycleControls + PortfolioChartGearPopup) open
  // this; on confirm, dispatch goes through `POST /api/sim/:id/reset` +
  // applySimSnapshot. Same session id stays, sim state wipes to idle.
  confirmResetSession: false,

  // Chart Stage 3 (S3-3): the cardholder account whose REAL portfolio has been
  // imported into the engine setup form as the live-sim source. When set, RUN
  // attaches the started session to this userId so its per-day verdicts stream
  // to that cardholder (S3-4); RESET / STOP / NEW SIM detach. null = a plain
  // synthetic sim with no cardholder broadcast.
  selectedAccountUserId: null,
  selectedAccountLabel:  null,
});

export const createUiSlice = (set, get) => ({
  ui: { ...initialUi },

  setActiveTab: (tab) => set(state => {
    if (tab === 'setup' || tab === 'dashboard' || tab === 'analytics') {
      state.ui.activeTab = tab;
    }
  }),

  setPosPathsExpanded: (open) => set(state => {
    state.ui.posPathsExpanded = !!open;
  }),

  // ── Export PDF orchestration ─────────────────────────────────────────────
  openPdfPrecheck:  (context) => set(state => {
    state.ui.pdfPrecheckOpen    = true;
    state.ui.pdfPrecheckContext = context ?? null;
  }),
  closePdfPrecheck: () => set(state => {
    state.ui.pdfPrecheckOpen    = false;
    state.ui.pdfPrecheckContext = null;
  }),

  setPdfExportPhase: (phase) => set(state => {
    state.ui.pdfExportPhase = phase;
  }),
  setPdfExportProgress: (done, total) => set(state => {
    state.ui.pdfExportProgress = { done, total };
  }),
  setPdfExportFailures: (failures) => set(state => {
    state.ui.pdfExportFailures = failures ?? [];
  }),
  setPdfExportTotalCharts: (n) => set(state => {
    state.ui.pdfExportTotalCharts = n;
  }),
  resetPdfExport: () => set(state => {
    state.ui.pdfExportPhase       = null;
    state.ui.pdfExportProgress    = { done: 0, total: 0 };
    state.ui.pdfExportFailures    = [];
    state.ui.pdfExportTotalCharts = 0;
  }),

  // ── Confirm-remove popup ─────────────────────────────────────────────────
  openRemoveConfirm:  (cfg) => set(state => { state.ui.removeConfirm = cfg ?? null; }),
  closeRemoveConfirm: ()    => set(state => { state.ui.removeConfirm = null; }),

  // ── Confirm-new-session popup ────────────────────────────────────────────
  openConfirmNewSession:  () => set(state => { state.ui.confirmNewSession = true;  }),
  closeConfirmNewSession: () => set(state => { state.ui.confirmNewSession = false; }),

  // ── Confirm-reset-session popup ──────────────────────────────────────────
  openConfirmResetSession:  () => set(state => { state.ui.confirmResetSession = true;  }),
  closeConfirmResetSession: () => set(state => { state.ui.confirmResetSession = false; }),

  // ── Stage 3 (S3-3): live-sim account source ──────────────────────────────
  // Set when an account's real portfolio is imported into the engine; cleared
  // (NEW SIM / Real-time) when the engine is no longer driving that cardholder.
  setSelectedAccount: ({ userId, label } = {}) => set(state => {
    state.ui.selectedAccountUserId = userId ?? null;
    state.ui.selectedAccountLabel  = label  ?? null;
  }),
  clearSelectedAccount: () => set(state => {
    state.ui.selectedAccountUserId = null;
    state.ui.selectedAccountLabel  = null;
  }),
});

export { initialUi };
