// Pre-flight popup for the Export PDF pipeline. Renders when
// ui.pdfPrecheckOpen is true. Body text adapts to which preconditions
// triggered the popup (decision 3 + 7):
//   - charts not mounted → "Switch to Dashboard…"
//   - sim running        → "…simulation will pause and resume…"
//   - both               → both messages combined
// One primary button (Continue / Switch to Dashboard) and one Cancel.
//
// See DEVIATIONS.md "Export PDF — pre-flight popup + auto-pause + blocking
// progress overlay" for the full deviation rationale.

import { useEffect } from 'react';
import { useStore } from '../../store/index.js';
import {
  confirmPrecheckAndExport,
  dismissPrecheck,
} from '../../lib/export/pdfReport.js';

export default function ExportPDFPrecheckPopup() {
  const open = useStore(s => s.ui.pdfPrecheckOpen);
  const ctx  = useStore(s => s.ui.pdfPrecheckContext);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') dismissPrecheck();
      if (e.key === 'Enter')  confirmPrecheckAndExport();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || !ctx) return null;

  const { needsTabSwitch, needsExpand, needsPause } = ctx;

  // Body text adapts to which preconditions triggered the popup. Three
  // independent dimensions: tab switch needed, grid needs expanding, sim
  // needs pausing. The tab-switch text supersedes the grid-expand text
  // because tab switch implies grid expand.
  const sentences = [];
  if (needsTabSwitch) {
    sentences.push('Switch to the Dashboard tab so the position chart grid can render in the PDF?');
  } else if (needsExpand) {
    sentences.push('The position chart grid will be expanded so per-position charts render in the PDF.');
  }
  if (needsPause) {
    sentences.push('The simulation will pause during export and resume automatically when finished.');
  }
  // Fallback (shouldn't normally happen — pdfReport.js skips the popup when
  // every precondition is satisfied).
  if (sentences.length === 0) sentences.push('Generate PDF report?');
  const bodyText = sentences.join(' ');

  // Primary button label only mentions a tab switch when one is actually
  // happening — on the Dashboard already (with grid collapsed and/or sim
  // running) the label is "Confirm" so the user isn't told their tab is
  // changing when it isn't.
  const primaryLabel = needsTabSwitch ? 'Switch to Dashboard' : 'Confirm';

  return (
    <div
      className="pdf-precheck-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && dismissPrecheck()}
    >
      <div className="pdf-precheck-box">
        <div className="pdf-precheck-title">Export PDF</div>
        <div className="pdf-precheck-msg">{bodyText}</div>
        <div className="pdf-precheck-footer">
          <button type="button" className="btn-pdf-cancel" onClick={dismissPrecheck}>
            Cancel
          </button>
          <button type="button" className="btn-pdf-primary" onClick={confirmPrecheckAndExport}>
            {primaryLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
