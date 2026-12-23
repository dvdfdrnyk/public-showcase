'use client';

/**
 * UpdatedToast — top-right toast shown when useRepoRefresh's `onUpdated`
 * callback fires (CONTEXT D-13).
 *
 * v2.0 (#31): made persistent by removing setTimeout (operator could not
 * react within the 8s window). v2.1 (this file): parameterized via
 * `autoDismiss` prop + visual polish (padding, contrast, slide-in motion).
 *
 * `autoDismiss` semantics:
 *   - `undefined` / `false` (default): persistent until × click
 *   - `true`: auto-dismiss after 8000ms
 *   - `number`: auto-dismiss after N milliseconds
 *
 * Includes a Reload button (drives `window.location.reload()` via the
 * `onReload` callback) and a dismiss × button.
 *
 * Styling: inline `style={{}}` per D-07 (PATTERNS Convention #8) plus a
 * lightweight slide-in keyframe scoped via inline <style>. The Claude
 * Design audit wave (future `/gsd:ui-phase 11`) may refine further.
 */

import { useEffect, useState } from 'react';
import { repoToastAnimation, repoToastExitMs } from './toast-motion';

interface UpdatedToastProps {
  /** SHA of the upstream commit that triggered the update — kept as a prop for
   *  future telemetry / "What changed?" link work even though the v2.0 toast
   *  doesn't surface it visually. */
  new_sha: string;
  /** Fired when the user clicks × OR the auto-dismiss timer fires. Parent
   *  can clear its `updatedSha` state. */
  onDismiss: () => void;
  /** Fired when the user clicks the Reload button. Parent triggers
   *  `window.location.reload()`. */
  onReload: () => void;
  /** Auto-dismiss behavior. Default = persistent until × click. */
  autoDismiss?: boolean | number;
}

const DEFAULT_AUTO_DISMISS_MS = 8000;
const SLIDE_IN_KEYFRAMES_ID = '__updatedtoast_slide_keyframes__';

function ensureKeyframes() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(SLIDE_IN_KEYFRAMES_ID)) return;
  const style = document.createElement('style');
  style.id = SLIDE_IN_KEYFRAMES_ID;
  style.textContent = `
    @keyframes __updatedtoast_slidein__ {
      from { transform: translateX(16px); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
    @keyframes __updatedtoast_slideout__ {
      from { transform: translateX(0); opacity: 1; }
      to { transform: translateX(16px); opacity: 0; }
    }
  `;
  document.head.appendChild(style);
}

export function UpdatedToast({
  new_sha,
  onDismiss,
  onReload,
  autoDismiss = false,
}: UpdatedToastProps) {
  void new_sha;
  const [visible, setVisible] = useState(true);
  const [exiting, setExiting] = useState(false);

  // Inject slide keyframes once on mount.
  useEffect(() => {
    ensureKeyframes();
  }, []);

  // Auto-dismiss timer if enabled.
  useEffect(() => {
    if (!autoDismiss) return;
    const delay = typeof autoDismiss === 'number' ? autoDismiss : DEFAULT_AUTO_DISMISS_MS;
    const t = setTimeout(() => {
      // Trigger slide-out + dismiss after exit animation.
      setExiting(true);
      setTimeout(() => {
        setVisible(false);
        onDismiss();
      }, repoToastExitMs());
    }, delay);
    return () => clearTimeout(t);
  }, [autoDismiss, onDismiss]);

  function handleDismissClick() {
    setExiting(true);
    setTimeout(() => {
      setVisible(false);
      onDismiss();
    }, repoToastExitMs());
  }

  if (!visible) return null;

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
        animation: repoToastAnimation('__updatedtoast_slidein__', '__updatedtoast_slideout__', exiting),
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
        New version available
      </span>
      <button
        type="button"
        onClick={onReload}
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
        }}
      >
        Reload
      </button>
      <button
        type="button"
        onClick={handleDismissClick}
        aria-label="Dismiss updated toast"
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
