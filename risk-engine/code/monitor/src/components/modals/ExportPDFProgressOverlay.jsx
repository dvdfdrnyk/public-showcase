// Blocking progress overlay for the Export PDF pipeline. Renders when
// ui.pdfExportPhase is non-null. Substates:
//   'pausing'    — sim being paused before capture
//   'loading'    — registry-poll mount-wait
//   'capturing'  — Promise.allSettled toImage in flight (with N of M counter)
//   'retrying'   — capturing again on user request after partial failure
//   'failure'    — partial-failure popup with Retry / Save w/ placeholders / Cancel
//   'opening'    — brief flash before window.print() takes over
//
// All substates block page interaction (position:fixed inset:0 z-index 9999
// + pointer-events:all). The Cancel button on every substate sets a
// closure-scoped flag in pdfReport.js that the pipeline checks at every
// await boundary (decision 3 + 10).

import { useStore } from '../../store/index.js';
import {
  cancelExport,
  retryFailedCharts,
  saveWithPlaceholders,
} from '../../lib/export/pdfReport.js';

const PHASE_LABELS = {
  pausing:   'Pausing simulation…',
  loading:   'Loading charts…',
  capturing: 'Capturing charts',
  retrying:  'Retrying failed charts',
  opening:   'Opening print dialog…',
};

export default function ExportPDFProgressOverlay() {
  const phase    = useStore(s => s.ui.pdfExportPhase);
  const progress = useStore(s => s.ui.pdfExportProgress);
  const failures = useStore(s => s.ui.pdfExportFailures);

  if (!phase) return null;

  return (
    <div className="pdf-overlay">
      <div className="pdf-overlay-box">
        <div className="pdf-overlay-title">Export PDF</div>

        {phase === 'failure' ? (
          <FailureBody failures={failures} />
        ) : (
          <ProgressBody phase={phase} progress={progress} />
        )}
      </div>
    </div>
  );
}

function ProgressBody({ phase, progress }) {
  const showCounter = (phase === 'capturing' || phase === 'retrying') && progress.total > 0;
  const label = PHASE_LABELS[phase] || 'Working…';
  return (
    <>
      <div className="pdf-overlay-spinner">
        <div className="pdf-spinner" />
      </div>
      <div className="pdf-overlay-msg">
        {label}
        {showCounter && (
          <span className="pdf-overlay-counter">
            {' '}({progress.done} of {progress.total})
          </span>
        )}
      </div>
      <div className="pdf-overlay-footer">
        <button type="button" className="btn-pdf-cancel" onClick={cancelExport}>
          Cancel
        </button>
      </div>
    </>
  );
}

function FailureBody({ failures }) {
  const total = useStore(s => s.ui.pdfExportTotalCharts);
  const tickerList = failures.slice(0, 6).map(f => f.ticker).join(', ')
    + (failures.length > 6 ? `, +${failures.length - 6} more` : '');

  return (
    <>
      <div className="pdf-overlay-msg" style={{ color: '#fbbf24' }}>
        {failures.length} of {total} chart{failures.length === 1 ? '' : 's'} failed to capture.
      </div>
      <div className="pdf-overlay-sub" style={{ color: 'var(--muted)' }}>
        {tickerList}
      </div>
      <div className="pdf-overlay-msg" style={{ marginTop: '.7rem' }}>
        Retry the failed charts, save the PDF with placeholders, or cancel.
      </div>
      <div className="pdf-overlay-footer pdf-overlay-failure-footer">
        <button type="button" className="btn-pdf-cancel" onClick={cancelExport}>
          Cancel
        </button>
        <button type="button" className="btn-pdf-secondary" onClick={saveWithPlaceholders}>
          Save with placeholders
        </button>
        <button type="button" className="btn-pdf-primary" onClick={retryFailedCharts}>
          Retry
        </button>
      </div>
    </>
  );
}
