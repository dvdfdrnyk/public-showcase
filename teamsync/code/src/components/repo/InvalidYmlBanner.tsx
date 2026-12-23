'use client';

/**
 * InvalidYmlBanner — top-of-page persistent banner shown when a project's
 * `.team-sync.yml` failed parse or schema validation (CONTEXT D-11; PATTERNS §16).
 *
 * Dismissible per-session via sessionStorage so the user can hide it for the
 * rest of the tab session while they fix the file on GitHub.
 */

import { useEffect, useState } from 'react';
import type { YmlProblem } from '@/lib/yml-problem-text';
import { YmlProblemList } from './YmlProblemList';

interface InvalidYmlBannerProps {
  project_id: string;
  /** The project's chosen profile — drives the "default {profile} rendering" copy. */
  profile: 'coding' | 'outreach';
  /**
   * What is wrong in the file: each problem's code, variant and values, shown
   * as one approved sentence each (lib/yml-problem-text.ts), never the
   * validator's message.
   */
  problems?: readonly YmlProblem[];
}

export function InvalidYmlBanner({
  project_id,
  profile,
  problems = [],
}: InvalidYmlBannerProps) {
  const key = `teamsync.invalid_yml_banner_dismissed.${project_id}`;
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof sessionStorage === 'undefined') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- un-dismiss when the storage key changes and no prior dismissal is stored (client-only sessionStorage read); genuine effect
    if (!sessionStorage.getItem(key)) setDismissed(false);
  }, [key]);

  if (dismissed) return null;

  const onDismiss = () => {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(key, '1');
    }
    setDismissed(true);
  };

  return (
    <div
      role="alert"
      style={{
        backgroundColor: '#3D1E1E',
        borderBottom: '1px solid #5A2E2E',
        padding: '8px 16px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
      }}
    >
      <div style={{ color: '#EFECE7', fontSize: 13, lineHeight: '18px', flex: 1 }}>
        <p style={{ margin: 0 }}>
          Project&rsquo;s .team-sync.yml has errors. Showing default{' '}
          {profile} rendering. Fix the file in your repo to apply overrides.
        </p>
        {/* The one exception to the no-detail rule (David, 2026-12-21): what
            is wrong in the user's own file, so they can fix it. */}
        <div style={{ marginTop: 6 }}>
          <YmlProblemList problems={problems} />
        </div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss invalid yml banner"
        style={{
          color: '#A39C8F',
          cursor: 'pointer',
          background: 'none',
          border: 'none',
          fontSize: 16,
          lineHeight: 1,
        }}
      >
        ×
      </button>
    </div>
  );
}
