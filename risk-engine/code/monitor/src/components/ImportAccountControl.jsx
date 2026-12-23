// ImportAccountControl — Chart Stage 3 (S3-3). Replaces the old per-account
// "Day advancement" toggle (TimeAdvanceControl).
//
// For the account selected in the portfolio switcher, this is a ONE-CLICK import
// of that account's REAL portfolio into the engine's setup form: it pulls the
// real positions + cash (GET /dev/sim-live/:userId/portfolio, S3-2), loads them
// into the position table, names the portfolio after the account, marks the
// account as the live-sim SOURCE in the store, and flips to the Setup tab. From
// there the EXISTING engine controls (RUN / PAUSE / RESET / EXPORT + the
// per-ticker / model / jump-diffusion params) take over — and because RUN
// attaches the session to this account (S3-4), every change the operator makes
// streams live to that cardholder's app.

import { useState } from 'react';
import { useStore } from '../store/index.js';
import { apiGetRoot } from '../lib/api/client.js';

// Mirrors the backend DENIAL_REASON_CODES (live-sim.service.ts): a denied
// account has no eligible portfolio to simulate, so both the import endpoint
// and the live-sim attach gate refuse it (400).
const DENIAL_REASON_CODES = ['eligibility_hard_reject', 'eligibility_classifier_error'];

export default function ImportAccountControl({ userId, label, connectionStatus, reasonCodes = [] }) {
  const replaceAllPositions  = useStore((s) => s.replaceAllPositions);
  const setCash              = useStore((s) => s.setCash);
  const setParam             = useStore((s) => s.setParam);
  const setSelectedAccount   = useStore((s) => s.setSelectedAccount);
  const setActiveTab         = useStore((s) => s.setActiveTab);
  const selectedAccountUserId = useStore((s) => s.ui.selectedAccountUserId);
  const simRunning = useStore((s) => s.sim.running);
  const simPaused  = useStore((s) => s.sim.paused);

  const [status, setStatus] = useState('idle'); // 'idle' | 'loading' | 'error'
  const [error, setError] = useState(null);

  // Only a connected, non-denied account has an eligible portfolio to simulate.
  // A denied account (e.g. the naked-short-call ineligible state) is refused by
  // the backend gate, so disable it here rather than letting the click 400.
  const denied = Array.isArray(reasonCodes) && reasonCodes.some((c) => DENIAL_REASON_CODES.includes(c));
  const importable = connectionStatus === 'connected' && !denied;
  const isImported = selectedAccountUserId === userId;
  const name = label || userId;

  async function onImport() {
    if (!userId) return;
    setStatus('loading');
    setError(null);
    try {
      const data = await apiGetRoot(`/dev/sim-live/${encodeURIComponent(userId)}/portfolio`);
      // Load the real holdings into the engine setup form. replaceAllPositions
      // fills _id + defaults; the backend shape (ticker/shares/entryPrice/
      // drift/vol) maps straight through.
      replaceAllPositions(data.positions ?? []);
      setCash(data.cash ?? 0);
      setParam('portfolioName', name);          // → AppHeader + PortfolioNameCard
      setParam('loadedSavedPortfolioId', null);  // editable name (not a locked saved load)
      setSelectedAccount({ userId, label: name });
      setActiveTab('setup');
      setStatus('idle');
    } catch (err) {
      setError(err?.message || 'Import failed');
      setStatus('error');
    }
  }

  return (
    <div className="import-account">
      <span className="import-account-label">
        Simulation source · {name}
      </span>

      <button
        type="button"
        className="import-account-btn"
        disabled={!importable || status === 'loading'}
        onClick={onImport}
      >
        {status === 'loading'
          ? 'Importing…'
          : isImported
            ? 'Re-import portfolio'
            : 'Import portfolio → Simulation'}
      </button>

      {!importable && (
        <span className="import-account-hint">
          {denied
            ? 'This account is denied — no eligible portfolio to simulate.'
            : 'Connect an eligible account to import its portfolio.'}
        </span>
      )}
      {importable && isImported && status === 'idle' && (
        simRunning ? (
          <span className="import-account-stream is-live">
            <span className="import-account-dot" /> Streaming live to {name}
          </span>
        ) : simPaused ? (
          <span className="import-account-stream is-paused">
            ❚❚ Paused — {name}
          </span>
        ) : (
          <span className="import-account-hint is-ok">
            Loaded into the engine — use the Run / Reset / Export controls to drive it.
          </span>
        )
      )}
      {status === 'error' && (
        <span className="import-account-hint is-error">{error}</span>
      )}
    </div>
  );
}
