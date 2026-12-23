import { Fragment, useCallback, useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api/client';
import type { ApiKeyView, MintedKey, Tier, TierInfo } from '../api/types';
import { Badge, Button, Card, Mono } from '../ui/primitives';
import { theme, tierLabel } from '../ui/theme';
import { ActiveKeyDnd } from '../components/ActiveKeyDnd';

const TIERS: Tier[] = ['base', 'standard', 'full'];
const CAP_BY_TIER: Record<Tier, number> = { base: 1, standard: 5, full: 23 };

/** Plain tier names (no key-count) for the generate-key modal selector (F-3). */
const TIER_NAME: Record<Tier, string> = { base: 'Base', standard: 'Standard', full: 'Full' };

/** Confirmed key lifecycle actions (F-6) — each prompts before it runs. */
type KeyActionKind = 'regenerate' | 'revoke' | 'delete';
const ACTION_COPY: Record<
  KeyActionKind,
  { title: string; body: string; confirmLabel: string; danger: boolean }
> = {
  regenerate: {
    title: 'Rotate key',
    body: 'A new secret is issued (shown once). The old secret keeps working for a 24-hour grace window, then stops.',
    confirmLabel: 'Rotate',
    danger: false,
  },
  revoke: {
    title: 'Revoke key',
    body: 'This key stops working immediately and cannot be reactivated.',
    confirmLabel: 'Revoke',
    danger: true,
  },
  delete: {
    title: 'Delete key',
    body: 'Permanently removes this revoked key from the list. This cannot be undone.',
    confirmLabel: 'Delete',
    danger: true,
  },
};

/**
 * The report response shape per tier — CUMULATIVE, mirrors the server FIELD_TIERS
 * map shown on the Tiers page. Rendered in the generate modal as a sample JSON
 * body (the API-docs framing) so the tier choice is framed by the DATA it returns,
 * not the key count (F-3).
 */
// Mirrors the real report shape + FIELD_TIERS (kept in sync with the backend
// underwrite.controller REPORT_EXAMPLE_APPROVED). portfolio_value is base (F1);
// var + concentration are full (P1/P2 Phase-9 expansion). Used for both the
// generate-key sample body and the promote-confirm "fields lost on downgrade".
const REPORT_FIELDS: { name: string; minTier: Tier; sample: unknown }[] = [
  { name: 'report_id', minTier: 'base', sample: '3fa85f64-5717-4562-b3fc-2c963f66afa6' },
  { name: 'subject_ref', minTier: 'base', sample: 'demo-subject-001' },
  { name: 'env', minTier: 'base', sample: 'sandbox' },
  { name: 'schema_version', minTier: 'base', sample: '1.0.0' },
  { name: 'credit_limit', minTier: 'base', sample: 17302 },
  { name: 'decision_status', minTier: 'base', sample: 'approved' },
  { name: 'apr_tier', minTier: 'base', sample: 'unconnected_30pct' },
  { name: 'portfolio_value', minTier: 'base', sample: 66000 },
  { name: 'ltv', minTier: 'standard', sample: 0.3 },
  { name: 'apr_bps', minTier: 'standard', sample: 3000 },
  { name: 'computedAt', minTier: 'standard', sample: '2026-06-06T12:00:00.000Z' },
  { name: 'reason_codes', minTier: 'full', sample: [] },
  { name: 'inputs', minTier: 'full', sample: { totalValue: 66000, positionCount: 2 } },
  {
    name: 'var',
    minTier: 'full',
    sample: {
      parametric: { v90: 612, v95: 792, v99: 1124, v995: 1287, v999: 1618, es99: 1304, v99_pct: 0.017, port_vol_ann: 0.213 },
      monte_carlo: { v90: 598, v95: 781, v99: 1109, v995: 1271, v999: 1655, es99: 1298 },
      historical: { v90: 574, v95: 760, v99: 1183, v995: 1402, v999: 1791, es99: 1377 },
    },
  },
  {
    name: 'concentration',
    minTier: 'full',
    sample: {
      hhi: 0.516,
      effective_n: 1.94,
      max_weight: 0.59,
      max_ticker: 'AAPL',
      max_component_var: { ticker: 'AAPL', value: 712, pct_of_var: 63.4 },
    },
  },
];

/** Build a sample report body for a tier (cumulative); env reflects the choice. */
function sampleReportJson(tier: Tier, env: 'sandbox' | 'live'): string {
  const rank = TIERS.indexOf(tier);
  const body: Record<string, unknown> = {};
  for (const f of REPORT_FIELDS) {
    if (TIERS.indexOf(f.minTier) <= rank) {
      body[f.name] = f.name === 'env' ? env : f.sample;
    }
  }
  return JSON.stringify(body, null, 2);
}

/**
 * The fields LOST when a key drops from `from` tier to `to` tier — those whose
 * minTier sits above the target but at/below the source. Rendered as JSON in the
 * promote-confirm so the data-loss is concrete (F-7).
 */
function lostFieldsJson(from: Tier, to: Tier): string {
  const fromRank = TIERS.indexOf(from);
  const toRank = TIERS.indexOf(to);
  const body: Record<string, unknown> = {};
  for (const f of REPORT_FIELDS) {
    const r = TIERS.indexOf(f.minTier);
    if (r > toRank && r <= fromRank) body[f.name] = f.sample;
  }
  return JSON.stringify(body, null, 2);
}

/**
 * Rotation staleness band (F-18/F-19) from a key's "freshness" date — its last
 * rotation, or its creation if never rotated. >31d red, >21d yellow, else none.
 * Drives both the Last-Rotated cell color and the green "rotate me" button.
 */
function rotationStaleness(dateStr: string): 'red' | 'yellow' | 'none' {
  const days = (Date.now() - Date.parse(dateStr)) / 86400000;
  return days > 31 ? 'red' : days > 21 ? 'yellow' : 'none';
}

/**
 * "Last Rotated" cell (F-18/F-19): the key's last rotation date, or — if it has
 * never been rotated — its CREATION date (a real, consistent date rather than a
 * "Never" that reads as negative; rotations then just update it). Colored by
 * staleness: red >31d, yellow >21d, default otherwise.
 */
function renderLastRotated(lastRotatedAt: string | null | undefined, createdAt: string) {
  const effective = lastRotatedAt ?? createdAt;
  const band = rotationStaleness(effective);
  const color =
    band === 'red' ? theme.color.danger : band === 'yellow' ? theme.color.warn : theme.color.text;
  return <span style={{ color }}>{new Date(effective).toLocaleDateString()}</span>;
}

/**
 * KeysPage (Req 12) — key lifecycle + tier + drag-to-activate.
 *
 *   - generate → mint with a chosen env + tier (F-3; tier capped at the account
 *     tier); the full secret is shown ONCE (copyable reveal) then never again;
 *     the list shows only the masked prefix (hash-at-rest).
 *   - rotate → mints a replacement (old value stops working → 401 on probe).
 *   - revoke → flips the key to REVOKED (terminal; stops resolving → 401).
 *   - delete → hard-removes a REVOKED key from the list (F-2 cleanup).
 *   - tier change → immediate; a DOWNGRADE below the active count prompts a
 *     confirm and grays the excess (newest N stay active).
 *   - drag-to-activate → promote a grayed key, bumping the oldest active out.
 */
export function KeysPage() {
  const [keys, setKeys] = useState<ApiKeyView[]>([]);
  const [tier, setTier] = useState<TierInfo | null>(null);
  const [reveal, setReveal] = useState<MintedKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [genEnv, setGenEnv] = useState<'sandbox' | 'live'>('sandbox');
  const [genTier, setGenTier] = useState<Tier | null>(null);
  const [genOpen, setGenOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    { kind: KeyActionKind; id: string; prefix: string } | null
  >(null);
  const [pendingPromote, setPendingPromote] = useState<
    { id: string; prefix: string; from: Tier; to: Tier } | null
  >(null);
  const [confirmDowngrade, setConfirmDowngrade] = useState<Tier | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const [k, t] = await Promise.all([api.listKeys(), api.getTier()]);
      setKeys(k);
      setTier(t);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onGenerate() {
    setError(null);
    setCopied(false);
    // Mint with the chosen env + tier (F-3). The tier sets BOTH the output and
    // rate tier; the backend caps it at the account subscription tier (409 if
    // above), and a stale higher selection falls back to the account tier.
    const accountTier: Tier = tier?.tier ?? 'base';
    const chosen: Tier =
      genTier && TIERS.indexOf(genTier) <= TIERS.indexOf(accountTier) ? genTier : accountTier;
    try {
      const minted = await api.generateKey({ env: genEnv, outputTier: chosen, rateTier: chosen });
      setReveal(minted); // shown ONCE
      setGenOpen(false);
      await refresh();
    } catch (e) {
      setGenOpen(false); // surface the error banner (rendered above the table)
      setError((e as Error).message);
    }
  }

  async function onRotate(id: string) {
    setError(null);
    setCopied(false);
    try {
      const minted = await api.rotateKey(id);
      setReveal(minted);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function onRevoke(id: string) {
    setError(null);
    try {
      await api.revokeKey(id);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function onDelete(id: string) {
    setError(null);
    try {
      await api.deleteKey(id); // hard-remove a revoked key from the list (F-2)
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Run the confirmed key action (F-6), then dismiss the dialog.
  async function runPendingAction() {
    if (!pendingAction) return;
    const { kind, id } = pendingAction;
    setPendingAction(null);
    if (kind === 'regenerate') await onRotate(id);
    else if (kind === 'revoke') await onRevoke(id);
    else await onDelete(id);
  }

  function onTierClick(next: Tier) {
    if (!tier) return;
    const isDowngrade = TIERS.indexOf(next) < TIERS.indexOf(tier.tier);
    if (!isDowngrade) {
      void applyTier(next);
      return;
    }
    // A downgrade is consequential if it GRAYS excess keys OR CLAMPS any surviving
    // key's output tier down to the new tier (F-5). Confirm in either case — the
    // dialog spells out exactly what changes before anything is overwritten.
    const activeKeys = keys.filter((k) => k.status === 'active');
    const newCap = CAP_BY_TIER[next];
    const nextRank = TIERS.indexOf(next);
    const grayCount = Math.max(0, activeKeys.length - newCap);
    const clampCount = activeKeys
      .slice(0, newCap)
      .filter((k) => TIERS.indexOf(k.outputTier) > nextRank).length;
    if (grayCount > 0 || clampCount > 0) {
      setConfirmDowngrade(next);
      return;
    }
    void applyTier(next); // downgrade with no key consequences (cap/rate only)
  }

  async function applyTier(next: Tier) {
    setConfirmDowngrade(null);
    setError(null);
    try {
      await api.setTier(next);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function onPromote(apiKeyId: string) {
    setError(null);
    const key = keys.find((k) => k.apiKeyId === apiKeyId);
    const acct: Tier = tier?.tier ?? 'base';
    // F-7: promoting clamps the key's output tier down to the account tier
    // (F-4). If that's a real reduction (e.g. full → base) confirm first so the
    // data-loss is explicit; a no-op (base → base) promotes straight through.
    if (key && TIERS.indexOf(key.outputTier) > TIERS.indexOf(acct)) {
      setPendingPromote({ id: apiKeyId, prefix: key.displayPrefix, from: key.outputTier, to: acct });
      return;
    }
    void doPromote(apiKeyId);
  }

  async function doPromote(apiKeyId: string) {
    setError(null);
    try {
      const next = await api.setActiveSet(apiKeyId);
      setKeys(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function copySecret() {
    if (!reveal) return;
    void navigator.clipboard?.writeText(reveal.full).then(() => setCopied(true));
  }

  // Generate-key env/tier controls (F-3). Tier options are capped at the account
  // subscription tier; a stale higher selection falls back to the account tier.
  const accountTier: Tier = tier?.tier ?? 'base';
  const availableTiers = TIERS.filter((t) => TIERS.indexOf(t) <= TIERS.indexOf(accountTier));
  const selectedGenTier: Tier =
    genTier && availableTiers.includes(genTier) ? genTier : accountTier;
  const selectStyle: CSSProperties = {
    background: theme.color.surfaceAlt,
    color: theme.color.text,
    border: `1px solid ${theme.color.border}`,
    borderRadius: theme.radius,
    padding: '6px 8px',
    fontSize: 13,
    fontFamily: theme.sans,
  };

  // Downgrade effects for the confirm dialog (F-5): how many active keys get
  // grayed (over cap) and how many get their output tier clamped to the target.
  const dgTarget = confirmDowngrade;
  const dgActive = keys.filter((k) => k.status === 'active');
  const dgCap = dgTarget ? CAP_BY_TIER[dgTarget] : 0;
  const dgRank = dgTarget ? TIERS.indexOf(dgTarget) : -1;
  const dgGray = dgTarget ? Math.max(0, dgActive.length - dgCap) : 0;
  const dgClamp = dgTarget
    ? dgActive.slice(0, dgCap).filter((k) => TIERS.indexOf(k.outputTier) > dgRank).length
    : 0;

  // F-15: present a rotation as ONE lineage. While the rotated-out key's grace is
  // open it stays the primary row and its replacement is NESTED beneath it (the
  // replacement's own top-level row is suppressed). Once grace ends the spent old
  // key is dropped and the replacement is the only row left in that slot. Single
  // rotation level (chains within a grace window are not specially handled).
  const nowMs = Date.now();
  const keyByPrefix = new Map(keys.map((k) => [k.displayPrefix, k]));
  const hiddenKeyIds = new Set<string>();
  const nestedNewKey = new Map<string, ApiKeyView>();
  for (const o of keys) {
    if (!o.rotatingToPrefix) continue;
    const replacement = keyByPrefix.get(o.rotatingToPrefix);
    const graceActive = !!o.graceUntil && Date.parse(o.graceUntil) > nowMs;
    if (graceActive) {
      if (replacement) {
        nestedNewKey.set(o.apiKeyId, replacement);
        hiddenKeyIds.add(replacement.apiKeyId); // shown nested, not as its own row
      }
    } else {
      hiddenKeyIds.add(o.apiKeyId); // spent rotated-out key — the replacement takes the slot
    }
  }
  const topLevelKeys = keys.filter((k) => !hiddenKeyIds.has(k.apiKeyId));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {error && (
        <div role="alert" style={{ color: theme.color.danger, fontFamily: theme.sans }}>
          {error}
        </div>
      )}

      {/* Tier control */}
      <Card>
        <h2 style={{ marginTop: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 20, letterSpacing: '0.01em', color: theme.color.text }}>Subscription tier</h2>
        <p style={{ color: theme.color.textMuted, marginTop: 0, fontSize: 13 }}>
          Current: <strong>{tier ? tierLabel[tier.tier] : '…'}</strong> · active-key cap{' '}
          <strong>{tier?.cap ?? '…'}</strong>
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          {TIERS.map((t) => (
            <Button
              key={t}
              variant={tier?.tier === t ? 'primary' : 'ghost'}
              onClick={() => onTierClick(t)}
            >
              {tierLabel[t]}
            </Button>
          ))}
        </div>
      </Card>

      {/* Generate + show-once reveal */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 20, letterSpacing: '0.01em', color: theme.color.text }}>API keys</h2>
          <Button onClick={() => setGenOpen(true)}>Generate key</Button>
        </div>

        {reveal && (
          <div
            data-testid="secret-reveal"
            style={{
              marginTop: 14,
              border: `1px solid ${theme.color.warn}`,
              borderRadius: theme.radius,
              padding: 14,
              background: theme.color.surfaceAlt,
            }}
          >
            <Badge tone="warn">Shown once</Badge>
            <p style={{ fontSize: 13, color: theme.color.textMuted, marginBottom: 8 }}>
              Copy this secret now — it is never recoverable. Only a masked prefix is stored.
            </p>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <Mono>{reveal.full}</Mono>
              <Button variant="ghost" onClick={copySecret}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button variant="ghost" onClick={() => setReveal(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 14, fontFamily: theme.sans }}>
          <thead>
            <tr style={{ textAlign: 'left', color: theme.color.textMuted, fontFamily: theme.ui, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
              <th style={{ padding: '6px 4px', fontWeight: 500 }}>Key</th>
              <th>Env</th>
              <th>Tier</th>
              <th>Status</th>
              <th>Last Rotated</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {topLevelKeys.map((k) => {
              const child = nestedNewKey.get(k.apiKeyId);
              return (
              <Fragment key={k.apiKeyId}>
              <tr
                data-testid={`key-row-${k.apiKeyId}`}
                style={{
                  borderTop: `1px solid ${theme.color.border}`,
                  color: k.status === 'active' ? theme.color.text : theme.color.grayedText,
                }}
              >
                <td style={{ padding: '8px 4px' }}>
                  <Mono>{k.displayPrefix}…</Mono>
                </td>
                <td>{k.env}</td>
                <td>{k.outputTier}</td>
                <td>
                  <Badge
                    tone={k.status === 'active' ? 'success' : k.status === 'disabled' ? 'muted' : 'danger'}
                  >
                    {k.status}
                  </Badge>
                </td>
                {/* "Last Rotated" — last rotation, or creation date if never rotated
                    (F-19); colored by staleness (>31d red, >21d yellow, else default). */}
                <td>{renderLastRotated(k.lastRotatedAt, k.createdAt)}</td>
                <td style={{ textAlign: 'right' }}>
                  {k.status !== 'revoked' ? (
                    <>
                      {/* Green "rotate me" when the key is stale (red/yellow band, F-19).
                          Only an active key that hasn't been rotated yet can be rotated:
                          the API refuses a disabled key or one already in its grace window. */}
                      {k.status === 'active' && !k.graceUntil && (
                        <>
                          <Button
                            variant={
                              rotationStaleness(k.lastRotatedAt ?? k.createdAt) !== 'none' ? 'success' : 'ghost'
                            }
                            onClick={() =>
                              setPendingAction({ kind: 'regenerate', id: k.apiKeyId, prefix: k.displayPrefix })
                            }
                          >
                            Rotate
                          </Button>{' '}
                        </>
                      )}
                      <Button
                        variant="danger"
                        onClick={() =>
                          setPendingAction({ kind: 'revoke', id: k.apiKeyId, prefix: k.displayPrefix })
                        }
                      >
                        Revoke
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="danger"
                      onClick={() =>
                        setPendingAction({ kind: 'delete', id: k.apiKeyId, prefix: k.displayPrefix })
                      }
                    >
                      Delete
                    </Button>
                  )}
                </td>
              </tr>
              {/* F-15: the replacement key is NESTED under the rotated-out key during
                  its grace window (its own top-level row is suppressed); once grace
                  ends the old key is dropped and only the new key remains. The nested
                  row carries the NEW key's own actions + when the old key expires. */}
              {child && (
                <tr
                  data-testid={`key-rotating-${k.apiKeyId}`}
                  style={{ color: theme.color.textMuted }}
                >
                  {/* env/tier are inherited from the original key (immutable) — not restated (F-16c).
                      colSpan={5}: spans Key+Env+Tier+Status+Last Rotated (F-18 added a column),
                      leaving the nested Actions cell aligned under the Actions column. */}
                  <td colSpan={5} style={{ padding: '4px 4px 10px 22px' }}>
                    <span style={{ fontFamily: theme.sans, fontSize: 12, color: theme.color.textMuted }}>
                      ↳ rotating to{' '}
                    </span>
                    <Mono>{child.displayPrefix}…</Mono>
                    {k.graceUntil && (
                      <span style={{ fontFamily: theme.sans, fontSize: 12, color: theme.color.textMuted }}>
                        {' '}· old key expires {new Date(k.graceUntil).toLocaleString()}
                      </span>
                    )}
                  </td>
                  {/* The incoming (rotated-into) key offers Revoke/Delete only — no
                      nested re-Rotate while it's still in the old key's grace window. */}
                  <td style={{ textAlign: 'right' }}>
                    {child.status !== 'revoked' ? (
                      <Button
                        variant="danger"
                        onClick={() =>
                          setPendingAction({ kind: 'revoke', id: child.apiKeyId, prefix: child.displayPrefix })
                        }
                      >
                        Revoke
                      </Button>
                    ) : (
                      <Button
                        variant="danger"
                        onClick={() =>
                          setPendingAction({ kind: 'delete', id: child.apiKeyId, prefix: child.displayPrefix })
                        }
                      >
                        Delete
                      </Button>
                    )}
                  </td>
                </tr>
              )}
              </Fragment>
              );
            })}
          </tbody>
        </table>
      </Card>

      {/* Drag-to-activate active set */}
      <Card>
        <h2 style={{ marginTop: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 20, letterSpacing: '0.01em', color: theme.color.text }}>Active set</h2>
        <p style={{ color: theme.color.textMuted, marginTop: 0, fontSize: 13 }}>
          Drag a grayed key into the active set to promote it — the oldest active key is bumped out
          (within the cap).
        </p>
        <ActiveKeyDnd keys={keys} cap={tier?.cap ?? 1} onPromote={onPromote} />
      </Card>

      {/* Promote confirm (F-7): only when the drag would clamp the key's tier DOWN. */}
      {pendingPromote && (
        <div
          role="dialog"
          data-testid="promote-confirm"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Card style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 17, color: theme.color.text }}>Promote key — tier will be reduced</h3>
            <p style={{ color: theme.color.textMuted, fontSize: 14 }}>
              This key&apos;s output tier (<strong>{TIER_NAME[pendingPromote.from]}</strong>) is above
              the account tier. Promoting it into the active set will reduce its output tier to{' '}
              <strong>{TIER_NAME[pendingPromote.to]}</strong> — it will return less report data.
            </p>
            <p style={{ color: theme.color.textMuted, fontSize: 13 }}>
              Key: <Mono>{pendingPromote.prefix}…</Mono>
            </p>

            {/* The fields this key will no longer return at the lower tier (F-7). */}
            <div
              style={{
                marginBottom: 12,
                border: `1px solid ${theme.color.border}`,
                borderRadius: theme.radius,
                padding: 12,
                background: theme.color.bg,
              }}
            >
              <div style={{ fontSize: 12, color: theme.color.textMuted, marginBottom: 8 }}>
                No longer returned at <strong>{TIER_NAME[pendingPromote.to]}</strong>:
              </div>
              <pre
                style={{
                  margin: 0,
                  fontFamily: theme.mono,
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: theme.color.danger,
                  whiteSpace: 'pre',
                  overflowX: 'auto',
                  maxHeight: 200,
                }}
              >
                {lostFieldsJson(pendingPromote.from, pendingPromote.to)}
              </pre>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" onClick={() => setPendingPromote(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const id = pendingPromote.id;
                  setPendingPromote(null);
                  void doPromote(id);
                }}
              >
                Promote
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Key action confirm (F-6): regenerate / revoke / delete all prompt first. */}
      {pendingAction && (
        <div
          role="dialog"
          data-testid="key-action-confirm"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Card style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 17, color: theme.color.text }}>
              {ACTION_COPY[pendingAction.kind].title}
            </h3>
            <p style={{ color: theme.color.textMuted, fontSize: 14 }}>
              {ACTION_COPY[pendingAction.kind].body}
            </p>
            <p style={{ color: theme.color.textMuted, fontSize: 13 }}>
              Key: <Mono>{pendingAction.prefix}…</Mono>
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" onClick={() => setPendingAction(null)}>
                Cancel
              </Button>
              <Button
                variant={ACTION_COPY[pendingAction.kind].danger ? 'danger' : 'primary'}
                onClick={() => void runPendingAction()}
              >
                {ACTION_COPY[pendingAction.kind].confirmLabel}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Generate-key modal (F-3): pick env + tier; the tier is framed by the
          report DATA it unlocks, not the active-key count. */}
      {genOpen && (
        <div
          role="dialog"
          data-testid="generate-key-modal"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Card style={{ maxWidth: 460, width: '90%' }}>
            <h3 style={{ marginTop: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 17, color: theme.color.text }}>Generate API key</h3>

            <label
              style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: theme.color.textMuted }}
            >
              Environment
              <select
                aria-label="Key environment"
                value={genEnv}
                onChange={(e) => setGenEnv(e.target.value as 'sandbox' | 'live')}
                style={selectStyle}
              >
                <option value="sandbox">sandbox</option>
                <option value="live">live</option>
              </select>
            </label>

            <label
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 13,
                color: theme.color.textMuted,
                marginTop: 14,
              }}
            >
              Tier
              <select
                aria-label="Key tier"
                value={selectedGenTier}
                onChange={(e) => setGenTier(e.target.value as Tier)}
                style={selectStyle}
              >
                {availableTiers.map((t) => (
                  <option key={t} value={t}>
                    {TIER_NAME[t]}
                  </option>
                ))}
              </select>
            </label>

            {/* Sample report body at this tier (cumulative) — API-docs framing (F-3). */}
            <div
              style={{
                marginTop: 12,
                border: `1px solid ${theme.color.border}`,
                borderRadius: theme.radius,
                padding: 12,
                background: theme.color.bg,
              }}
            >
              <div style={{ fontSize: 12, color: theme.color.textMuted, marginBottom: 8 }}>
                Sample report at <strong>{TIER_NAME[selectedGenTier]}</strong> tier (cumulative)
              </div>
              <pre
                style={{
                  margin: 0,
                  fontFamily: theme.mono,
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: theme.color.text,
                  whiteSpace: 'pre',
                  overflowX: 'auto',
                  maxHeight: 220,
                }}
              >
                {sampleReportJson(selectedGenTier, genEnv)}
              </pre>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <Button variant="ghost" onClick={() => setGenOpen(false)}>
                Cancel
              </Button>
              <Button onClick={onGenerate}>Generate</Button>
            </div>
          </Card>
        </div>
      )}

      {/* Downgrade confirm */}
      {confirmDowngrade && (
        <div
          role="dialog"
          data-testid="downgrade-confirm"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Card style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 17, color: theme.color.text }}>Confirm downgrade</h3>
            <p style={{ color: theme.color.textMuted, fontSize: 14, marginBottom: 6 }}>
              Downgrading to <strong>{TIER_NAME[confirmDowngrade]}</strong> will:
            </p>
            <ul style={{ color: theme.color.textMuted, fontSize: 14, marginTop: 0, paddingLeft: 18 }}>
              {dgGray > 0 && (
                <li>
                  <strong>
                    gray (disable) {dgGray} key{dgGray > 1 ? 's' : ''}
                  </strong>{' '}
                  — the newest {CAP_BY_TIER[confirmDowngrade]} stay active (no keys are deleted; you
                  can reactivate within the cap).
                </li>
              )}
              {dgClamp > 0 && (
                <li>
                  <strong>
                    reduce the output tier of {dgClamp} active key{dgClamp > 1 ? 's' : ''}
                  </strong>{' '}
                  to {TIER_NAME[confirmDowngrade]} — {dgClamp > 1 ? 'they' : 'it'} will return less
                  report data.
                </li>
              )}
              {dgGray === 0 && dgClamp === 0 && (
                <li>lower the active-key cap and rate limits for this account.</li>
              )}
            </ul>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" onClick={() => setConfirmDowngrade(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => applyTier(confirmDowngrade)}>
                Downgrade
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
