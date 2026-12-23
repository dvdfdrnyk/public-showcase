// MonitorPanel — the 08-11 dev/ops monitor surface, mounted ABOVE the existing
// simulator dashboard (additive; zero regression, Req 8/D-10).
//
// Composes:
//   - PortfolioOverview   : cross-portfolio list + in-dashboard switcher (D-12)
//   - ImportAccountControl: one-click "import account → simulation" (Stage 3 —
//                           replaced the old per-account day-advancement toggle)
//   - PipelineHealth      : per-portfolio diagnostics + reason codes + feed (D-13/D-14)
//
// It owns the SHARED `/risk/stream` connection (08-06, devops sees all users):
// each event bumps a refresh tick (the overview re-reads the changed user's
// verdict — push-then-read, Req 7) AND appends an activity-feed row. The
// selected portfolio is the switcher state — drilling into a row scopes the
// time-advance control + pipeline-health to it AND sets it as the sim source
// context for the reused dashboard below (Req 10: synthetic default, select a
// connected real portfolio to run the sim on its real holdings).

import { useCallback, useEffect, useState } from 'react';
import PortfolioOverview from './PortfolioOverview.jsx';
import ImportAccountControl from './ImportAccountControl.jsx';
import PipelineHealth from './PipelineHealth.jsx';
import { openRiskStream } from '../lib/api/risk-portfolios.js';

let _evtSeq = 0;

export default function MonitorPanel() {
  const [selected, setSelected] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [streamStatus, setStreamStatus] = useState('connecting');
  const [activity, setActivity] = useState([]);

  const pushActivity = useCallback((msg, isError = false) => {
    setActivity((prev) =>
      [
        { id: ++_evtSeq, ts: new Date().toLocaleTimeString(), msg, isError },
        ...prev,
      ].slice(0, 100),
    );
  }, []);

  // Single shared devops risk-event stream. Each {userId} push → refresh + feed.
  useEffect(() => {
    const handle = openRiskStream({
      onOpen: () => {
        setStreamStatus('open');
        pushActivity('risk stream connected');
      },
      onMessage: (data) => {
        const uid = data?.userId ?? 'unknown';
        pushActivity(`risk_updated · ${uid}`);
        // Push-then-read: re-read verdicts after a change.
        setRefreshTick((t) => t + 1);
      },
      onError: () => {
        setStreamStatus('error');
        pushActivity('risk stream unavailable', true);
      },
    });
    return () => handle.close();
  }, [pushActivity]);

  const handleSelect = useCallback((row) => {
    setSelected(row);
  }, []);

  const selUserId = selected?.userId;

  return (
    <section className="monitor-root">
      <PortfolioOverview
        refreshTick={refreshTick}
        selectedUserId={selUserId}
        onSelect={handleSelect}
      />

      {selected && (
        <ImportAccountControl
          userId={selUserId}
          label={selected.label}
          connectionStatus={selected.connectionStatus}
          reasonCodes={selected.verdict?.reasonCodes}
        />
      )}

      <PipelineHealth
        selected={selected}
        streamStatus={streamStatus}
        activity={activity}
      />
    </section>
  );
}
