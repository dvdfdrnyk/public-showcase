import { useEffect, useState } from 'react';
import { api, setSession } from '../api/client';
import type { RosterRow } from '../api/types';
import { Button } from '../ui/primitives';
import { theme, tierLabel } from '../ui/theme';
import Wordmark from '../design-system/Wordmark';

/**
 * Demo subscriber sign-in. Pre-seeded accounts ONLY — no self-registration.
 *
 * Mirrors the Phase-8 account picker: the subscriber chooses one of the seeded
 * accounts (GET /dev/roster), and the account's SIGNED session TOKEN (CR-04, not
 * the bare accountId) becomes the demo session (carried in the
 * X-Subscriber-Session header by the api client). This is the human-subscriber
 * auth, SEPARATE from the B2B sk_* keys.
 */
export function SubscriberAuth({ onSignedIn }: { onSignedIn: (accountId: string) => void }) {
  const [roster, setRoster] = useState<RosterRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .roster()
      .then(setRoster)
      .catch((e) => setError(e?.message ?? 'failed to load the demo subscriber roster'));
  }, []);

  function signIn(row: RosterRow) {
    // Carry the SIGNED session token (CR-04), never the bare accountId.
    setSession(row.sessionToken);
    onSignedIn(row.accountId);
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: theme.color.bg,
        color: theme.color.text,
        fontFamily: theme.sans,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: '12vh',
      }}
    >
      <div style={{ width: '100%', maxWidth: 480, padding: '0 20px' }}>
        {/* Brand lockup — wordmark, never typeset. */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <Wordmark height={22} className="text-ivory" />
          <p
            className="standard-label"
            style={{ color: theme.color.textMuted, marginTop: 16, marginBottom: 0 }}
          >
            Developer Dashboard
          </p>
        </div>

        <h1
          style={{
            fontFamily: theme.display,
            fontWeight: 400,
            fontSize: 26,
            letterSpacing: '0.01em',
            textAlign: 'center',
            margin: '0 0 8px',
          }}
        >
          Sign in
        </h1>
        <p
          style={{
            color: theme.color.textMuted,
            textAlign: 'center',
            fontSize: 13,
            lineHeight: 1.6,
            margin: '0 auto 24px',
            maxWidth: 360,
          }}
        >
          Choose a pre-seeded subscriber. No self-registration — this is a demo roster.
        </p>

        {error && <p style={{ color: theme.color.error, textAlign: 'center' }}>{error}</p>}
        {!roster && !error && (
          <p style={{ color: theme.color.textMuted, textAlign: 'center' }}>Loading roster…</p>
        )}
        {roster && roster.length === 0 && (
          <p style={{ color: theme.color.textMuted, textAlign: 'center' }}>
            No seeded accounts. Run <code style={{ fontFamily: theme.mono }}>POST /dev/seed-roster</code> first.
          </p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {roster?.map((r) => (
            <div
              key={r.accountId}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                border: `1px solid ${theme.color.border}`,
                borderRadius: theme.radius,
                padding: '12px 16px',
                background: theme.color.surface,
              }}
            >
              <div>
                <div style={{ fontWeight: 500 }}>{tierLabel[r.subscriptionTier] ?? r.subscriptionTier}</div>
                <div
                  style={{
                    fontSize: 12,
                    color: theme.color.textMuted,
                    marginTop: 2,
                    fontFamily: theme.mono,
                  }}
                >
                  {r.accountId.slice(0, 8)}… · {r.keyCount} active key{r.keyCount === 1 ? '' : 's'} ·{' '}
                  {r.envs.join(', ') || 'no keys'}
                </div>
              </div>
              <Button onClick={() => signIn(r)}>Sign in</Button>
            </div>
          ))}
        </div>

        <p
          className="standard-label-sm"
          style={{ color: theme.color.textMuted, textAlign: 'center', marginTop: 28 }}
        >
          © 2026 23 STREET Sample Co.
        </p>
      </div>
    </div>
  );
}
