// Beta 6 lines 1134-1166 (markup) + updateClock (line 2868).
//
// Idle: shows wall date + wall time, refreshed once per second.
// Sim running: shows the sim's calendar date + "Day N of <total>" with a
// green/amber dot and Live/BT label.
//
// Export PDF wires to lib/export/pdfReport.triggerExportPDF (Beta 6 line
// 8652 — `exportPDF`). Export Sim CSV → lib/export/csv.exportDailySimCsv.

import { useEffect, useState } from 'react';
import { useStore } from '../../store/index.js';
import { calDateStr } from '../../lib/time/calendar.js';
import { exportDailySimCsv } from '../../lib/export/csv.js';
import { triggerExportPDF }   from '../../lib/export/pdfReport.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';
import ExportSimModal from '../modals/ExportSimModal.jsx';
import LifecycleControls from './LifecycleControls.jsx';

function useWallClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function PortfolioPill() {
  const name   = useStore(s => s.params.portfolioName);
  const locked = useStore(s => s.params.loadedSavedPortfolioId != null);
  // Lock SVG (Beta 6 line 1148) appears when a saved portfolio is loaded;
  // PortfolioNameCard's input is read-only in that state.
  return (
    <div
      className="header-port-pill"
      title={locked ? 'Saved portfolio loaded — locked' : undefined}
    >
      <span>{name || 'My Portfolio'}</span>
      {locked && (
        <svg
          width="12" height="12" viewBox="0 0 12 12" fill="none"
          style={{ opacity: 0.7, marginLeft: 6 }}
          aria-label="Saved portfolio locked"
        >
          <rect x="2.5" y="5.5" width="7" height="5" rx="1" stroke="#60a5fa" strokeWidth="1.2" />
          <path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" stroke="#60a5fa" strokeWidth="1.2" />
        </svg>
      )}
    </div>
  );
}

function HeaderMeta() {
  const now      = useWallClock();
  const running  = useStore(s => s.sim.running);
  const week     = useStore(s => s.sim.week);
  const dayInWeek = useStore(s => s.sim.dayInWeek);
  const day      = useStore(s => s.sim.day);
  const simMode  = useStore(s => s.params.simMode);
  const btMaxDays = useStore(s => s.sim.btMaxDays);
  const btDates  = useStore(s => s.sim.btDates);
  const wasActive = useStore(s => s.cache.mv != null);
  const [zipOpen, setZipOpen] = useState(false);

  let dateText, clockNode;
  if (running) {
    const isBT  = simMode === 'backtest';
    const total = isBT ? (btMaxDays || '?') : 252;
    const dotColor = isBT ? '#f59e0b' : '#4ade80';
    const lbl = isBT ? 'BT' : 'Live';
    dateText = calDateStr(week || 1, dayInWeek || 1, { simMode, btDates });
    clockNode = (
      <>
        Day {day || 1} of {total}{' '}
        <span style={{ color: dotColor, fontSize: 9, letterSpacing: '.05em' }}>● {lbl}</span>
      </>
    );
  } else {
    dateText = now.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    });
    clockNode = now.toLocaleTimeString('en-US', { hour12: true });
  }

  return (
    <div className="header-meta" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '.55rem' }}>
        <button
          className="btn-export"
          type="button"
          disabled={!wasActive}
          onClick={triggerExportPDF}
          title={wasActive ? 'Export portfolio risk report as PDF' : 'Run simulation to enable export'}
        >Export PDF</button>
        <button
          className="btn-export"
          type="button"
          disabled={!wasActive}
          onClick={exportDailySimCsv}
          title={wasActive ? 'Download daily sim run as CSV' : 'Run simulation to enable data export'}
          style={{ marginLeft: '.3rem' }}
        >Export Sim CSV</button>
        <button
          className="btn-export"
          type="button"
          disabled={!wasActive}
          onClick={() => setZipOpen(true)}
          title={wasActive ? 'Three-CSV ZIP — price paths, event logs, risk metrics' : 'Run simulation to enable data export'}
          style={{ marginLeft: '.3rem' }}
        >Export Sim ZIP</button>
        <span className="header-date">{dateText}</span>
      </div>
      <ExportSimModal open={zipOpen} onClose={() => setZipOpen(false)} />
      <div style={{ display: 'flex', alignItems: 'center', gap: '.35rem' }}>
        {running && <span className="sim-dot running" />}
        <span className="header-clock">{clockNode}</span>
      </div>
    </div>
  );
}

export default function AppHeader() {
  return (
    <ProfilerWrap id="AppHeader">
    <header className="app-header">
      <div className="header-inner">
        <div className="header-brand">
          <img
            src="/23_Standalone_Logo.png"
            alt="23 STREET"
            className="brand-logo"
          />
          <div className="brand-divider" />
          <div className="brand-text">
            <span className="brand-name">23 STREET Sample Co.</span>
            <span className="brand-product">SBLOC Portfolio Risk Engine</span>
          </div>
        </div>
        <PortfolioPill />
        <LifecycleControls />
        <HeaderMeta />
      </div>
    </header>
    </ProfilerWrap>
  );
}
