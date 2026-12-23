'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { DEMO_CODE_INACTIVE_MESSAGE } from '@/lib/demo';
import AccessCodeForm from './AccessCodeForm';
import Wordmark from '@/components/Wordmark';

/**
 * /login client form. Extracted from page.tsx so the page can be a server
 * component that auto-redirects authenticated users (#30).
 *
 * Error banner mapped from query params:
 *   - ?error=denied         — org-gate rejection fallback (usually 302s straight to /login/denied)
 *   - ?error=no_email       — D-NEW-4 fallback (usually 302s straight to /login/no-email)
 *   - ?error=session_expired — existing pattern; widened in #29 to also fire from proxy.ts catch
 *   - ?error=token_exchange  — D-NEW-3 OAuth token-exchange failure fallback
 *   - ?error=suspended       — existing pattern (status gating)
 *   - ?error=access_denied   — a host denied this account (callback/route.ts, proxy.ts)
 *   - ?error=code_inactive   — the demo copy: the session's access code was suspended or swapped
 *
 * The banner is dismissible (E-03): clearing it is local state only, so the
 * notice re-surfaces on any fresh bounce back to /login?error=… (a session
 * that just expired should always be told, not silently suppressed by a prior
 * dismissal). Unknown/absent `error` → errorMessageFor('') → no banner.
 *
 * Retired in v2.1:
 *   - ?error=claim_failed — emitted by the now-deleted /confirm-claim handler
 *     (v1-claim flow). See
 *     .planning/todos/pending/2026-05-24-v21-deprecate-v1-claim-flow.md.
 */
function errorMessageFor(error: string | null): string {
  if (error === 'denied') {
    return "Sign-in requires membership in the team's GitHub organization. Contact your team admin.";
  }
  if (error === 'no_email') {
    return 'Your GitHub account has no primary verified email. Verify one at github.com/settings/emails and try again.';
  }
  if (error === 'session_expired') {
    return 'Your session has expired. Please sign in again.';
  }
  // Approved by David (2026-12-20, N4): the OAuth callback refused
  // the state (not signed by this server, older than 10 minutes, or not this
  // browser's), e.g. a sign-in left open too long or finished in another tab.
  if (error === 'invalid_state') {
    return 'This sign-in expired or was started in another tab. Sign in again.';
  }
  if (error === 'token_exchange') {
    return 'GitHub token exchange failed. Please try signing in again.';
  }
  if (error === 'suspended') {
    return 'Your account has been suspended. Contact the team admin for assistance.';
  }
  if (error === 'code_inactive') return DEMO_CODE_INACTIVE_MESSAGE;
  if (error === 'access_denied') {
    return 'A team admin declined this account, so it cannot sign in. If you think this is a mistake, contact your team admin.';
  }
  return '';
}

/**
 * Which ways in the form offers: GitHub sign-in only (the team app), GitHub
 * plus "Sign in with access code" (the team app with the demo behind it), or
 * the access code only (the demo copy, where GitHub sign-in is off).
 */
export type LoginAccess = 'github' | 'github+code' | 'code';

export default function LoginContents({ access = 'github' }: { access?: LoginAccess }) {
  const searchParams = useSearchParams();
  const [codeOpen, setCodeOpen] = useState(access === 'code');
  const errorMessage = errorMessageFor(searchParams.get('error'));

  // E-03: dismiss is local state only (no reload, no persistence). See the
  // module doc comment for why dismissal is intentionally not remembered.
  const [dismissed, setDismissed] = useState(false);

  // #28: thread `return_to` through to the GitHub OAuth start route so the
  // callback redirects back to the originating page (e.g. /projects/[id])
  // after re-auth. The start route encodes return_to into the OAuth state
  // payload, the callback decodes + 302s to it on success.
  const returnTo = searchParams.get('return_to');
  const startUrl = returnTo
    ? `/api/auth/github/start?return_to=${encodeURIComponent(returnTo)}`
    : '/api/auth/github/start';
  const forceLogoutUrl = returnTo
    ? `/api/auth/github/start?force_logout=1&return_to=${encodeURIComponent(returnTo)}`
    : '/api/auth/github/start?force_logout=1';

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-start"
      style={{ backgroundColor: '#121212' }}
    >
      <div className="w-full max-w-sm mx-auto mt-24 px-6">
        {/* Heading */}
        <h1
          className="font-[family-name:var(--font-display)] tracking-widest uppercase text-center mb-1"
          style={{ color: '#EFECE7', fontSize: '1.5rem', lineHeight: '32px' }}
        >
          {/* The demo copy's own sign-in (access codes only) carries the DEMO pill; the team app's is unchanged. */}
          <Wordmark demo={access === 'code'} />
        </h1>
        {/* The team app's access-code steps (the code, the confirmation and
            the wait) say DEMO SIGN IN (David, 2026-12-20); its GitHub view and
            the demo copy's own sign-in (which has the DEMO pill) say SIGN IN. */}
        <p
          data-testid="sign-in-subtitle"
          className="text-xs uppercase tracking-widest text-center mb-8"
          style={{ color: '#A39C8F' }}
        >
          {codeOpen && access === 'github+code' ? 'Demo sign in' : 'Sign in'}
        </p>

        {/* Error banner — dismissible (E-03). Styled to match the app's
            existing warning banners (cf. components/repo/RateLimitBanner.tsx):
            amber surface, ×-button dismiss, role="alert" so it's announced. */}
        {errorMessage && !dismissed && (
          <div
            role="alert"
            style={{
              backgroundColor: '#3D2A1E',
              border: '1px solid #5A3F2E',
              padding: '8px 12px',
              marginBottom: 16,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 12,
            }}
          >
            <span style={{ color: '#EFECE7', fontSize: 13, lineHeight: '18px', flex: 1 }}>
              {errorMessage}
            </span>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss notification"
              style={{
                color: '#A39C8F',
                cursor: 'pointer',
                background: 'none',
                border: 'none',
                fontSize: 16,
                lineHeight: 1,
                padding: 0,
              }}
            >
              ×
            </button>
          </div>
        )}

        {codeOpen ? (
          <AccessCodeForm
            onBack={access === 'code' ? undefined : () => setCodeOpen(false)}
            onSubmit={() => setDismissed(true)}
          />
        ) : (
          <>
            {/* Single GitHub-OAuth CTA. Plain anchor doing a full-page navigation to
                the OAuth start route, styled as a button — a <button> nested inside an
                <a> is invalid HTML and browsers handle the click-through inconsistently. */}
            <a
              href={startUrl}
              className="block text-center btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest w-full"
              style={{
                backgroundColor: '#EFECE7',
                color: '#121212',
              }}
            >
              Sign in with GitHub
            </a>

            {/* Account-switch escape hatch. GitHub OAuth has no native account picker,
                so this routes through github.com/logout?return_to=<authorize URL> first
                and lets the user choose a different GitHub identity. */}
            <p className="text-xs text-center mt-3" style={{ color: '#A39C8F' }}>
              <a
                href={forceLogoutUrl}
                className="underline hover:text-[#EFECE7]"
              >
                Sign in with a different GitHub account →
              </a>
            </p>

            {access === 'github+code' && (
              <button
                type="button"
                onClick={() => setCodeOpen(true)}
                className="block text-center btn-trim btn-pad-2 mt-6 text-xs font-medium uppercase tracking-widest w-full cursor-pointer"
                style={{ color: '#EFECE7', border: '1px solid #383838', background: 'none' }}
              >
                Sign in with access code
              </button>
            )}

            {/* Explanatory copy */}
            <p
              className="text-xs text-center mt-6"
              style={{ color: '#A39C8F' }}
            >
              {access === 'github+code'
                ? 'Team members sign in with GitHub. If you were given an access code, choose Sign in with access code.'
                : "team-sync uses GitHub OAuth for sign-in. Only members of the team's GitHub organization can access this app."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
