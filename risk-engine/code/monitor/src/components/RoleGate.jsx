// RoleGate — devops bearer gate on the ENTIRE monitor (08-11, D-11 / T-08-31).
//
// The dev/ops monitor exposes cross-portfolio data + Phase 5.1 reason codes that
// cardholders must NEVER reach (T-08-32). This component gates the whole app: it
// reads/prompts for a devops bearer token, PROBES a devops-only endpoint
// (`GET /api/portfolios`, see lib/api/devopsProbe.js) to confirm the token
// actually resolves to role `devops`, and renders the wrapped <App /> only on
// success.
//
// The client-side gate is convenience; the REAL boundary is server-side: every
// `/api/*` route enforces `@Roles('devops')`, and `/risk/:userId` and
// `/risk/stream` scope a non-devops token to its own data. A non-devops or
// absent token gets 401/403 from the probe and never sees the monitor. (The
// local-only `/dev/*` routes the monitor also calls need no token at all; see
// the card API's Security model.)
//
// The token the user types is kept in localStorage so a reload stays signed in.
// That is a local-demo convenience for a dev/ops tool on localhost, as is the
// demo devops token the local Docker build bakes in (VITE_DEVOPS_BEARER_TOKEN).
//
// ZERO-REGRESSION (Req 8 / D-10): this is purely additive — it WRAPS the existing
// App without removing any route, card, or component. When authorized it renders
// `children` unchanged.

import { useCallback, useEffect, useState } from 'react';
import { getBearerToken, setBearerToken } from '../lib/api/client.js';
import { probeDevops } from '../lib/api/devopsProbe.js';

const STORAGE_KEY = 'risk-monitor:devops-token';

export default function RoleGate({ children }) {
  // 'checking' | 'authorized' | 'denied' | 'unreachable' | 'prompt'
  const [status, setStatus] = useState('checking');
  const [tokenInput, setTokenInput] = useState('');

  const runProbe = useCallback(async () => {
    setStatus('checking');
    const result = await probeDevops();
    if (result === 'devops') {
      setStatus('authorized');
    } else if (result === 'unreachable') {
      setStatus('unreachable');
    } else {
      setStatus('prompt');
    }
  }, []);

  // On mount: hydrate a previously-entered token (or the env seed) and probe.
  useEffect(() => {
    let stored = '';
    try {
      stored = window.localStorage?.getItem(STORAGE_KEY) ?? '';
    } catch {
      stored = '';
    }
    if (stored) setBearerToken(stored);
    if (getBearerToken()) {
      runProbe();
    } else {
      setStatus('prompt');
    }
  }, [runProbe]);

  const handleSubmit = useCallback(
    (e) => {
      e.preventDefault();
      const t = tokenInput.trim();
      if (!t) return;
      setBearerToken(t);
      try {
        window.localStorage?.setItem(STORAGE_KEY, t);
      } catch {
        /* private mode — token still set in-memory */
      }
      runProbe();
    },
    [tokenInput, runProbe],
  );

  if (status === 'authorized') {
    return children;
  }

  // Denial / prompt / checking / unreachable — a minimal, brand-neutral shell
  // (no monitor content rendered, so cardholders see nothing privileged).
  return (
    <div className="role-gate-shell">
      <div className="role-gate-card">
        <h1 className="role-gate-title">Risk Monitor — dev/ops access</h1>

        {status === 'checking' && (
          <p className="role-gate-msg">Verifying devops credential…</p>
        )}

        {status === 'unreachable' && (
          <p className="role-gate-msg role-gate-error">
            Could not reach the API. Confirm the NestJS service is running and
            <code> VITE_API_ORIGIN</code> points at it, then retry.
          </p>
        )}

        {status === 'denied' && (
          <p className="role-gate-msg role-gate-error">
            Access denied. This monitor requires a <strong>devops</strong> bearer
            token. The token you provided does not have devops scope.
          </p>
        )}

        {(status === 'prompt' ||
          status === 'denied' ||
          status === 'unreachable') && (
          <form className="role-gate-form" onSubmit={handleSubmit}>
            <label className="role-gate-label" htmlFor="devops-token">
              devops bearer token
            </label>
            <input
              id="devops-token"
              className="role-gate-input"
              type="password"
              autoComplete="off"
              value={tokenInput}
              placeholder="paste devops token"
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <button className="role-gate-submit" type="submit">
              Unlock monitor
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
