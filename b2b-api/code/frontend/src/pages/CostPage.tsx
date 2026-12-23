import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { CostBreakdownView, UsageCallView } from '../api/types';
import { Badge, Button, Card, Mono } from '../ui/primitives';
import { theme } from '../ui/theme';

const DIMENSIONS: { key: keyof CostBreakdownView['breakdown']; label: string }[] = [
  { key: 'perRequest', label: 'Per-request' },
  { key: 'perUnderwriteCompute', label: 'Underwrite compute' },
  { key: 'marketData', label: 'Market data' },
  { key: 'overage', label: 'Overage' },
  { key: 'outputTierPremium', label: 'Output-tier premium' },
];

function usd(n: number): string {
  return `$${n.toFixed(6)}`;
}

/** Selectable history windows (F-8) — 5 min up to 1 month (the meter's retention). */
const WINDOWS: { key: string; label: string; ms: number }[] = [
  { key: '5m', label: '5 min', ms: 5 * 60 * 1000 },
  { key: '1h', label: '1 hour', ms: 60 * 60 * 1000 },
  { key: '1d', label: '1 day', ms: 24 * 60 * 60 * 1000 },
  { key: '1w', label: '1 week', ms: 7 * 24 * 60 * 60 * 1000 },
  { key: '1mo', label: '1 month', ms: 31 * 24 * 60 * 60 * 1000 },
];

/**
 * CostPage (Req 11) — the SIMULATED cost breakdown wired to the shadow
 * meter (GET /subscriber/usage). Clearly labeled SIMULATED: no real billing or
 * charge is made.
 */
export function CostPage() {
  const [usage, setUsage] = useState<CostBreakdownView | null>(null);
  const [history, setHistory] = useState<UsageCallView[]>([]);
  const [windowKey, setWindowKey] = useState<string>('1d');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api
      .getUsage()
      .then(setUsage)
      .catch((e) => setError((e as Error).message));
    api
      .getUsageHistory()
      .then(setHistory)
      .catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const windowMs = WINDOWS.find((w) => w.key === windowKey)?.ms ?? WINDOWS[2].ms;
  const windowed = useMemo(
    () => history.filter((c) => Date.parse(c.at) >= Date.now() - windowMs),
    [history, windowMs],
  );
  const windowTotal = windowed.reduce((s, c) => s + c.simulatedCostUsd, 0);

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 20, letterSpacing: '0.01em', color: theme.color.text }}>Usage &amp; cost</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Button variant="ghost" onClick={() => load()}>
            Refresh
          </Button>
          <Badge tone="warn">Simulated</Badge>
        </div>
      </div>
      <p style={{ color: theme.color.textMuted, marginTop: 6, fontSize: 13 }}>
        This is a SIMULATED cost breakdown from the shadow meter. No real billing or charge is made.
      </p>
      {error && <p style={{ color: theme.color.danger }}>{error}</p>}
      {usage && (
        <>
          <p style={{ color: theme.color.text, fontSize: 14 }}>
            {usage.counts} metered request{usage.counts === 1 ? '' : 's'} · simulated total{' '}
            <strong className="numeric-supporting" style={{ color: theme.color.text }}>{usd(usage.simulatedCostUsd)}</strong>
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: theme.sans }}>
            <tbody>
              {DIMENSIONS.map((d) => (
                <tr key={d.key} data-testid={`cost-dim-${d.key}`} style={{ borderTop: `1px solid ${theme.color.border}` }}>
                  <td style={{ padding: '8px 4px', color: theme.color.textMuted }}>{d.label}</td>
                  <td style={{ padding: '8px 4px', textAlign: 'right', color: theme.color.text }}>
                    {usd(usage.breakdown[d.key])}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {/* Per-call history (F-8) — windowed; each call shows its individual simulated cost. */}
      <div style={{ marginTop: 24 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <h3 style={{ margin: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 16, color: theme.color.text }}>
            Recent calls{' '}
            <span style={{ color: theme.color.textMuted, fontWeight: 400 }}>
              · {windowed.length} call{windowed.length === 1 ? '' : 's'} · {usd(windowTotal)}
            </span>
          </h3>
          <div style={{ display: 'flex', gap: 6 }}>
            {WINDOWS.map((w) => (
              <button
                key={w.key}
                type="button"
                onClick={() => setWindowKey(w.key)}
                style={{
                  fontFamily: theme.ui,
                  fontSize: 11,
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  padding: '4px 2px',
                  background: 'none',
                  border: 0,
                  cursor: 'pointer',
                  color: windowKey === w.key ? theme.color.text : theme.color.textMuted,
                  borderBottom: `1px solid ${windowKey === w.key ? theme.color.text : 'transparent'}`,
                  transition: 'color 150ms ease',
                }}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>
        {windowed.length === 0 ? (
          <p style={{ color: theme.color.textMuted, fontSize: 13, marginTop: 10 }}>
            No calls in this window.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8, fontFamily: theme.sans }}>
            <thead>
              <tr style={{ textAlign: 'left', color: theme.color.textMuted, fontFamily: theme.ui, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
                <th style={{ padding: '6px 4px', fontWeight: 500 }}>When</th>
                <th>Endpoint</th>
                <th>Key</th>
                <th>Tier</th>
                <th style={{ textAlign: 'right' }}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {windowed.map((c, i) => (
                <tr
                  key={`${c.at}-${i}`}
                  style={{ borderTop: `1px solid ${theme.color.border}`, color: theme.color.text }}
                >
                  <td style={{ padding: '8px 4px', color: theme.color.textMuted, whiteSpace: 'nowrap' }}>
                    {new Date(c.at).toLocaleString()}
                  </td>
                  <td>
                    <Mono>{c.endpoint}</Mono>
                  </td>
                  <td style={{ color: c.keyPrefix ? theme.color.text : theme.color.textMuted }}>
                    <Mono>{c.keyPrefix ? `${c.keyPrefix}…` : '(deleted)'}</Mono>
                  </td>
                  <td>{c.tier}</td>
                  <td style={{ textAlign: 'right' }}>{usd(c.simulatedCostUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
