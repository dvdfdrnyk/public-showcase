import type { CSSProperties } from 'react';
import { Badge, Card, Mono } from '../ui/primitives';
import { theme } from '../ui/theme';

/**
 * TiersPage — explains what each subscription tier grants: the active-key cap
 * (CAP_BY_TIER), the rate limits (throttler.config), and the per-tier report
 * field visibility. The field matrix mirrors the server FIELD_TIERS map (the
 * single source of truth) — also served live at /docs as the
 * UnderwriteReport_base/standard/full schemas. Tiers are cumulative:
 * each tier returns everything the lower tiers do, plus its own fields.
 */

type TierId = 'base' | 'standard' | 'full';
const RANK: Record<TierId, number> = { base: 0, standard: 1, full: 2 };

const TIERS: { id: TierId; label: string; cap: number; perMin: number; perDay: number }[] = [
  { id: 'base', label: 'Base', cap: 1, perMin: 6, perDay: 60 },
  { id: 'standard', label: 'Standard', cap: 5, perMin: 30, perDay: 300 },
  { id: 'full', label: 'Full', cap: 23, perMin: 60, perDay: 600 },
];

// Mirrors backend FIELD_TIERS + the always-present identity envelope. `minTier`
// is the lowest tier at which the field appears (cumulative upward).
const FIELDS: { name: string; minTier: TierId; note?: string }[] = [
  { name: 'report_id', minTier: 'base', note: 'identity' },
  { name: 'subject_ref', minTier: 'base', note: 'identity' },
  { name: 'env', minTier: 'base', note: 'identity' },
  { name: 'schema_version', minTier: 'base', note: 'identity' },
  { name: 'credit_limit', minTier: 'base' },
  { name: 'decision_status', minTier: 'base' },
  { name: 'apr_tier', minTier: 'base' },
  { name: 'portfolio_value', minTier: 'base' },
  { name: 'ltv', minTier: 'standard' },
  { name: 'apr_bps', minTier: 'standard' },
  { name: 'computedAt', minTier: 'standard' },
  { name: 'reason_codes', minTier: 'full', note: 'ECOA adverse-action reasons' },
  { name: 'inputs', minTier: 'full' },
  { name: 'var', minTier: 'full', note: 'VaR/CVaR — parametric/MC/historical' },
  { name: 'concentration', minTier: 'full', note: 'HHI / Effective-N / component VaR' },
];

const included = (field: TierId, col: TierId) => RANK[col] >= RANK[field];

const cell: CSSProperties = { padding: '8px 10px', textAlign: 'center', fontFamily: theme.sans };
const head: CSSProperties = { ...cell, fontFamily: theme.ui, fontSize: 11, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.12em', color: theme.color.textMuted, borderBottom: `1px solid ${theme.color.border}` };
const rowLabel: CSSProperties = { padding: '8px 10px', textAlign: 'left', color: theme.color.textMuted };

export function TiersPage() {
  return (
    <Card>
      <h2 style={{ margin: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 20, letterSpacing: '0.01em', color: theme.color.text }}>Subscription tiers</h2>
      <p style={{ color: theme.color.textMuted, marginTop: 6, fontSize: 13 }}>
        What each tier grants. Tiers are <strong>cumulative</strong> — every tier returns what the lower
        tiers do, plus its own. The response is minimized to the presenting key&apos;s output tier
        server-side (you never request fields). Live schemas: <Mono>/docs</Mono>.
      </p>

      {/* Plan limits */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: 'left' }}>Plan</th>
            {TIERS.map((t) => (
              <th key={t.id} style={head}>{t.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr style={{ borderTop: `1px solid ${theme.color.border}` }}>
            <td style={rowLabel}>Active-key cap</td>
            {TIERS.map((t) => (
              <td key={t.id} style={{ ...cell, color: theme.color.text }}>{t.cap}{t.id === 'full' ? ' ✦' : ''}</td>
            ))}
          </tr>
          <tr style={{ borderTop: `1px solid ${theme.color.border}` }}>
            <td style={rowLabel}>Requests / minute</td>
            {TIERS.map((t) => (
              <td key={t.id} style={{ ...cell, color: theme.color.text }}>{t.perMin}</td>
            ))}
          </tr>
          <tr style={{ borderTop: `1px solid ${theme.color.border}` }}>
            <td style={rowLabel}>Requests / day</td>
            {TIERS.map((t) => (
              <td key={t.id} style={{ ...cell, color: theme.color.text }}>{t.perDay}</td>
            ))}
          </tr>
        </tbody>
      </table>

      {/* Report field visibility */}
      <h3 className="standard-label" style={{ margin: '24px 0 8px', color: theme.color.textMuted }}>Report fields by tier</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: 'left' }}>Field</th>
            {TIERS.map((t) => (
              <th key={t.id} style={head}>{t.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {FIELDS.map((f) => (
            <tr key={f.name} style={{ borderTop: `1px solid ${theme.color.border}` }}>
              <td style={{ padding: '8px 10px' }}>
                <Mono>{f.name}</Mono>
                {f.note && <span style={{ color: theme.color.textMuted, fontSize: 11, marginLeft: 8 }}>{f.note}</span>}
              </td>
              {TIERS.map((t) => (
                <td key={t.id} style={{ ...cell, color: included(f.minTier, t.id) ? theme.color.success : theme.color.textMuted }}>
                  {included(f.minTier, t.id) ? '✓' : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <p style={{ color: theme.color.textMuted, marginTop: 14, fontSize: 12 }}>
        <Badge tone="muted">note</Badge>{' '}
        Lower tiers <strong>omit</strong> higher-tier fields (absent, not null). <Mono>reason_codes</Mono> is
        full-tier only (the ECOA adverse-action reasons). Caps/limits are the demo defaults
        (env-configurable). <Mono>full = 23</Mono> ✦ is the 23&nbsp;Street nod.
      </p>
    </Card>
  );
}
