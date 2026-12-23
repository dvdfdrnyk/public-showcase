'use client';

/**
 * RateLimitBanner — top-of-page persistent banner shown while a project's
 * GitHub repo is rate-limited (CONTEXT D-03; PATTERNS §15).
 *
 * Countdown updates every 1 second; auto-hides when remaining time reaches 0.
 * Dismissible per-session via sessionStorage so the banner stays away for the
 * rest of the tab session but re-appears on a fresh tab.
 *
 * Inline `style={{}}` per PATTERNS Convention #8 (Tailwind v4 runtime CSS for
 * dynamic banner values).
 */

import { useEffect, useState } from 'react';

interface RateLimitBannerProps {
  /** When the rate-limit lifts. */
  resets_at: Date;
  /** Per-repo dismissal key scoping. */
  owner: string;
  name: string;
}

export function RateLimitBanner({ resets_at, owner, name }: RateLimitBannerProps) {
  const key = `teamsync.rate_limit_banner_dismissed.${owner}/${name}`;
  // Default to dismissed=true during SSR; on mount we read sessionStorage to
  // decide whether to show. Prevents a flash-of-banner on the server pass.
  const [dismissed, setDismissed] = useState(true);
  const [remainingMs, setRemainingMs] = useState(
    () => resets_at.getTime() - Date.now(),
  );

  useEffect(() => {
    if (typeof sessionStorage === 'undefined') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- un-dismiss when the storage key changes and no prior dismissal is stored (client-only sessionStorage read); genuine effect
    if (!sessionStorage.getItem(key)) setDismissed(false);
  }, [key]);

  useEffect(() => {
    const tick = setInterval(
      () => setRemainingMs(resets_at.getTime() - Date.now()),
      1000,
    );
    return () => clearInterval(tick);
  }, [resets_at]);

  if (dismissed || remainingMs <= 0) return null;

  const totalSeconds = Math.floor(remainingMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;

  const onDismiss = () => {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(key, '1');
    }
    setDismissed(true);
  };

  return (
    <div
      role="status"
      style={{
        backgroundColor: '#3D2A1E',
        borderBottom: '1px solid #5A3F2E',
        padding: '8px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <span style={{ color: '#EFECE7', fontSize: 13, lineHeight: '18px' }}>
        GitHub rate limit reached. Showing cached content. Resets in {mins}m{' '}
        {secs.toString().padStart(2, '0')}s.
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss rate limit banner"
        style={{
          marginLeft: 'auto',
          color: '#A39C8F',
          cursor: 'pointer',
          background: 'none',
          border: 'none',
          fontSize: 16, lineHeight: '24px',
        }}
      >
        ×
      </button>
    </div>
  );
}
