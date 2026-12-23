// Beta 6 lines 2193-2207 (markup) + 7580-7627 (handlers).
//
// Modal alert that fires the first time a per-tick alert crossing happens
// (backend risk listener writes sim.alertFlags + sim.currentTriggers;
// frontend derives popup open-state locally via setAlertPopupOpen — see
// D.2 Q2 α: dismissAlertPopup affordance stays UI-only). Two actions:
//
//   Close                       — setAlertPopupOpen(false). Sticky bar
//                                 (VarStickyBar) renders independently
//                                 from sim.alertFlags so it stays visible
//                                 after dismiss (keepSticky semantics).
//   Alter Risky Positions       — snapshot currentTriggers + close popup
//                                 + open AlterRiskyModal. Beta 6 line 7616.
//
// Beta 6 had this function defined but never invoked (dead code path).
// The refactor wires it for the first time per the TODO note.

import { useStore } from '../../store/index.js';

export default function VarAlertPopup() {
  const open               = useStore(s => s.sim.alertPopupOpen);
  const triggers           = useStore(s => s.sim.currentTriggers);
  const openAlterModal     = useStore(s => s.openAlterModal);
  const setAlertPopupOpen  = useStore(s => s.setAlertPopupOpen);

  if (!open) return null;

  const safeTriggers = triggers || [];
  const level       = safeTriggers.some(t => t.level === 'red') ? 'red' : 'yellow';
  const posTriggers = safeTriggers.filter(t => t.type === 'position');
  const portTrigger = safeTriggers.find(t => t.type === 'portfolio');

  const title = level === 'red' ? 'Risk Alert' : 'Elevated Risk Signal';

  const messages = [];
  if (posTriggers.length > 0) {
    const tickers = posTriggers.map(t => t.ticker).join(', ');
    const verb    = posTriggers.length > 1 ? 'are' : 'is';
    messages.push(level === 'red'
      ? `VaR(95%) movement detected — ${tickers} ${verb} showing a tail-risk move.`
      : `Elevated risk signal — ${tickers} ${verb} moving in a way that may increase portfolio risk.`);
  }
  if (portTrigger) {
    messages.push('Portfolio-level risk alert — one or multiple positions are causing the entire portfolio to be at elevated risk.');
  }
  // Defensive — popup with no triggers shouldn't really happen but render
  // a sensible message rather than an empty box.
  if (messages.length === 0) messages.push('Risk alert active.');

  const onClose = () => {
    // keepSticky semantics — close the popup but leave sim.currentTriggers
    // intact so VarStickyBar can keep rendering (Beta 6 line 7624 —
    // _closeAlertPopup(true) calls _showStickyAlert). Pure UI state toggle.
    setAlertPopupOpen(false);
  };

  const onAlter = () => {
    // Snapshot triggers BEFORE closing — alter modal needs them. Close the
    // popup but preserve currentTriggers (sticky-bar UX).
    const snapshot = safeTriggers.slice();
    setAlertPopupOpen(false);
    openAlterModal(snapshot);
  };

  return (
    <div
      className="var-alert-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={`var-alert-box level-${level}`}>
        <div className={`var-alert-header level-${level}`}>
          <div className="var-alert-title-dot" />
          <span className={`var-alert-title level-${level}`}>{title}</span>
        </div>

        <div className="var-alert-body">
          <div className="var-alert-msg">
            {messages.map((m, i) => (
              <span key={i}>
                {i > 0 && <br />}
                {m}
              </span>
            ))}
          </div>
          {level === 'yellow' && (
            <div className="var-alert-disclaimer">
              Disclaimer: Internal risk systems have detected this signal. This is
              not investment advice or a suggestion to take any action.
            </div>
          )}
        </div>

        <div className="var-alert-footer">
          <button
            type="button"
            className={`btn-alter btn-alter-action level-${level}`}
            onClick={onAlter}
          >Alter Risky Positions</button>
          <button
            type="button"
            className="btn-alter btn-alter-close"
            onClick={onClose}
          >Close</button>
        </div>
      </div>
    </div>
  );
}
