'use client';

/**
 * ConventionDeviationBanner — one-time info banner shown when a project's
 * repo deviates from the canonical profile structure (CONTEXT D-19;
 * PATTERNS §17; RESEARCH Q13).
 *
 * Dismissal is FOREVER per-project via localStorage (NOT sessionStorage —
 * D-19 + Q13 are explicit about this). Once dismissed, the banner never
 * re-appears for the same project on the same browser profile.
 *
 * Link target is /projects/{id}/structure — Phase 11 ships a "Coming soon"
 * placeholder page (Task 11-04-T8); the full structure-audit page is a
 * v2.x triggered todo.
 */

import { useEffect, useState } from 'react';

interface ConventionDeviationBannerProps {
  project_id: string;
  profile: 'coding' | 'outreach';
  deviation_count: number;
}

export function ConventionDeviationBanner({
  project_id,
  profile,
  deviation_count,
}: ConventionDeviationBannerProps) {
  const key = `teamsync.deviation_banner_dismissed.${project_id}`;
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof localStorage === 'undefined') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- un-dismiss when the storage key changes and no prior dismissal is stored (client-only localStorage read); genuine effect
    if (!localStorage.getItem(key)) setDismissed(false);
  }, [key]);

  if (dismissed) return null;

  const onDismiss = () => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('teamsync.deviation_banner_dismissed.' + project_id, '1');
    }
    setDismissed(true);
  };

  const placeCopy = deviation_count === 1 ? 'place' : 'places';

  return (
    <div
      role="status"
      style={{
        backgroundColor: '#1E2A3D',
        borderBottom: '1px solid #2E3F5A',
        padding: '8px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <span style={{ color: '#EFECE7', fontSize: 13, lineHeight: '18px' }}>
        This project deviates from the canonical {profile} structure in{' '}
        {deviation_count} {placeCopy}.{' '}
        <a
          href={`/projects/${project_id}/structure`}
          style={{
            color: '#5B9BD5',
            textDecoration: 'underline',
          }}
        >
          View structure analysis →
        </a>
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss convention deviation banner"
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
