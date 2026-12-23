// PipelineHealth — per-portfolio diagnostics + activity/error feed (08-11,
// D-13/D-14). dev/ops-only; cardholders never reach this (RoleGate + server
// @Roles boundary).
//
// Per-portfolio diagnostics (D-13) for the selected account: Plaid connection
// status, ingestion (holdings count), engine compute status, eligibility
// outcome INCLUDING the Phase 5.1 reason codes (D-14 — surfaced HERE, hidden
// from cardholders), assessment staleness, and NOTIFY/push delivery (inferred
// from the live `/risk/stream` events). Plus a live activity/error feed driven
// by GET /risk/stream (devops sees ALL users' events — 08-06). If Massive was
// wired (08-09) its feed health would surface here too.
//
// The stream is opened by the parent (one shared connection) and drives both
// this feed and the overview refresh; the parent passes the rolling activity
// log + stream status down. ADDITIVE; read-only; zero regression (Req 8).

function staleness(verdict) {
  if (!verdict?.computedAt) return '—';
  const d = new Date(verdict.computedAt);
  if (Number.isNaN(d.getTime())) return '—';
  const secs = Math.round((Date.now() - d.getTime()) / 1000);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  return `${Math.round(secs / 3600)}h ago`;
}

function HealthCell({ label, value, state }) {
  const cls =
    state === 'error' ? ' is-error' : state === 'ok' ? ' is-ok' : '';
  return (
    <div className={`health-cell${cls}`}>
      <div className="health-cell-label">{label}</div>
      <div className="health-cell-value">{value}</div>
    </div>
  );
}

export default function PipelineHealth({
  selected,
  streamStatus = 'connecting',
  activity = [],
}) {
  const row = selected;
  const verdict = row?.verdict ?? null;
  const reasonCodes = Array.isArray(verdict?.reasonCodes) ? verdict.reasonCodes : [];
  const connected = row?.connectionStatus === 'connected';
  // WR-05 (08 REVIEW): the snapshot `inputs` shape is
  // `{ totalPortfolioValue, activeItemCount, lastPortfolioRefresh }` — there is
  // NO `inputs.holdings` array (risk-engine.service.ts writes/reads only those
  // three fields). The old `inputs.holdings.length` was always `undefined`, so
  // "Holdings ingested" never showed a real count. Use `activeItemCount` — the
  // count the contract actually carries — as the ingestion proxy.
  const holdingsCount = verdict?.inputs?.activeItemCount;

  // WR-06 (08 REVIEW): denial is NOT "any reason code present". The engine
  // ALWAYS attaches reason codes to a clean run (e.g. 'engine_v1_blended_ltv',
  // 'plaid_connected', 'portfolio_present'), so `reasonCodes.length > 0` marked
  // every eligible connected portfolio as "hard reject". Detect denial by the
  // SPECIFIC code the controller emits for a hard reject.
  const isHardReject = reasonCodes.includes('eligibility_hard_reject');
  const eligibilityOutcome = !verdict
    ? 'no verdict'
    : isHardReject
      ? 'hard reject'
      : 'eligible';

  return (
    <div className="monitor-panel">
      <div className="monitor-panel-head">
        <h2 className="monitor-panel-title">Pipeline health</h2>
        <span className="monitor-panel-sub">
          {row ? row.label || row.userId : 'select a portfolio'}
        </span>
      </div>

      {row && (
        <>
          <div className="pipeline-health">
            <HealthCell
              label="Plaid connection"
              value={connected ? 'connected' : 'unconnected'}
              state={connected ? 'ok' : undefined}
            />
            <HealthCell
              label="Holdings ingested"
              value={holdingsCount != null ? holdingsCount : connected ? '—' : '0'}
            />
            <HealthCell
              label="Engine compute"
              value={verdict ? 'computed' : 'no snapshot'}
              state={verdict ? 'ok' : undefined}
            />
            <HealthCell
              label="Eligibility"
              value={eligibilityOutcome}
              state={eligibilityOutcome === 'hard reject' ? 'error' : verdict ? 'ok' : undefined}
            />
            <HealthCell label="Assessment staleness" value={staleness(verdict)} />
            <HealthCell
              label="NOTIFY / push"
              value={streamStatus === 'open' ? 'live' : streamStatus}
              state={streamStatus === 'open' ? 'ok' : streamStatus === 'error' ? 'error' : undefined}
            />
          </div>

          {/* D-14: Phase 5.1 reason codes — devops-only, NEVER in cardholder app */}
          {reasonCodes.length > 0 && (
            <div className="reason-codes">
              <div className="reason-codes-title">
                Eligibility reason codes (dev/ops only)
              </div>
              {reasonCodes.map((code) => (
                <span key={code} className="reason-code-chip">
                  {code}
                </span>
              ))}
            </div>
          )}
        </>
      )}

      {/* Live activity / error feed (all users — devops scope) */}
      <div className="monitor-panel-head" style={{ marginTop: 16 }}>
        <h3 className="monitor-panel-title" style={{ fontSize: '0.9rem' }}>
          Activity feed
        </h3>
        <span className="monitor-panel-sub">
          /risk/stream · {streamStatus}
        </span>
      </div>
      <div className="activity-feed">
        {activity.length === 0 && (
          <div className="activity-row">
            <span className="msg" style={{ color: 'var(--muted)' }}>
              {streamStatus === 'error'
                ? 'stream unavailable — verify devops token + API'
                : 'waiting for risk events…'}
            </span>
          </div>
        )}
        {activity.map((evt) => (
          <div key={evt.id} className={`activity-row${evt.isError ? ' is-error' : ''}`}>
            <span className="ts">{evt.ts}</span>
            <span className="msg">{evt.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
