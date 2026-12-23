'use client';

/**
 * SavedToast — top-right toast shown after a successful save commits to
 * GitHub (CONTEXT D-04). Auto-dismisses after 8 seconds.
 *
 * Mirrors `UpdatedToast.tsx` (Phase 11 D-13) for visual + lifecycle parity:
 * fixed top-right, slide-in motion, × dismiss + auto-timer. The two differ
 * only in copy / actions:
 *   - UpdatedToast: "New version available" + Reload button
 *   - SavedToast:   "Saved to {owner}/{name}" + View commit → link
 *
 * D-04 specifies an 8-second auto-dismiss; matches the legacy v2.0 toast
 * window (which UpdatedToast later made parametric per #31). We hardcode
 * 8000ms here because the spec is explicit.
 *
 * Esc-to-dismiss is supported per CONTEXT D-04. The link opens in a new
 * tab with `noopener noreferrer` so the GitHub page can't see / control the
 * team-sync window.
 */

import { useEffect, useState } from 'react';
import { repoToastAnimation, repoToastExitMs } from './toast-motion';
import GithubOnlyLink from '@/components/links/GithubOnlyLink';

interface SavedToastProps {
  /** Repo identity for the success message + commit link. */
  repo: { owner: string; name: string };
  /** Full commit sha; used to construct the GitHub deep-link. */
  sha: string;
  /** Fired when the 8s timer elapses, when the user clicks ×, or when
   *  the user presses Esc while the toast is mounted. */
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 8000;
const SLIDE_IN_KEYFRAMES_ID = '__savedtoast_slide_keyframes__';

function ensureKeyframes() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(SLIDE_IN_KEYFRAMES_ID)) return;
  const style = document.createElement('style');
  style.id = SLIDE_IN_KEYFRAMES_ID;
  style.textContent = `
    @keyframes __savedtoast_slidein__ {
      from { transform: translateX(16px); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
    @keyframes __savedtoast_slideout__ {
      from { transform: translateX(0); opacity: 1; }
      to { transform: translateX(16px); opacity: 0; }
    }
  `;
  document.head.appendChild(style);
}

export function SavedToast({ repo, sha, onDismiss }: SavedToastProps) {
  const [visible, setVisible] = useState(true);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    ensureKeyframes();
  }, []);

  // Auto-dismiss after 8000ms (D-04).
  useEffect(() => {
    const t = setTimeout(() => {
      setExiting(true);
      setTimeout(() => {
        setVisible(false);
        onDismiss();
      }, repoToastExitMs());
    }, AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [onDismiss]);

  // Esc-to-dismiss.
  useEffect(() => {
    function handleKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        setExiting(true);
        setTimeout(() => {
          setVisible(false);
          onDismiss();
        }, repoToastExitMs());
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onDismiss]);

  function handleDismissClick() {
    setExiting(true);
    setTimeout(() => {
      setVisible(false);
      onDismiss();
    }, repoToastExitMs());
  }

  if (!visible) return null;

  const commitUrl = `https://github.com/${repo.owner}/${repo.name}/commit/${sha}`;

  return (
    <div
      role="status"
      data-testid="repo-toast"
      style={{
        position: 'fixed',
        top: 20,
        right: 20,
        zIndex: 9999,
        backgroundColor: '#1E1E1E',
        border: '1px solid #3A3A3A',
        borderRadius: 4,
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)',
        // B7 (v2.0.10): 200 ms both ways, CSS ease-in-out, from the right.
        animation: repoToastAnimation('__savedtoast_slidein__', '__savedtoast_slideout__', exiting),
      }}
    >
      <span
        style={{
          color: '#EFECE7',
          fontSize: 13, lineHeight: '18px',
          fontWeight: 500,
          letterSpacing: 0.2,
        }}
      >
        Saved to {repo.owner}/{repo.name}
      </span>
      <GithubOnlyLink
        href={commitUrl}
        style={{
          color: '#121212',
          backgroundColor: '#EFECE7',
          border: 'none',
          borderRadius: 3,
          padding: '5px 12px',
          fontSize: 12, lineHeight: '16px',
          fontWeight: 600,
          letterSpacing: 0.5,
          textTransform: 'uppercase',
          cursor: 'pointer',
          textDecoration: 'none',
        }}
      >
        View commit →
      </GithubOnlyLink>
      <button
        type="button"
        onClick={handleDismissClick}
        aria-label="Dismiss saved toast"
        style={{
          color: '#EFECE7',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          fontSize: 18,
          lineHeight: 1,
          padding: '0 2px',
          opacity: 0.7,
        }}
        onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
        onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.7')}
      >
        ×
      </button>
    </div>
  );
}

export default SavedToast;
