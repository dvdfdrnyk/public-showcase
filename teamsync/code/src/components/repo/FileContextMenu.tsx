'use client';

/**
 * FileContextMenu — right-click context menu for file tree rows (CONTEXT
 * D-17). Two actions: `Rename...` and `Delete`. Portal-mounted to body so
 * the menu can extend outside any clipping ancestor (e.g. an
 * overflow:auto scroll container).
 *
 * Delete is NON-OPTIMISTIC (RESEARCH Q15, explicitly rejected by D-17):
 *   1. Click Delete → secondary confirmation panel inside this same menu.
 *   2. Confirm → DELETE /api/projects/[id]/repo/file/write with
 *      `{path, sha}` body; spinner replaces buttons while in-flight.
 *   3. 200 → onDelete(path) — the PARENT refetches the tree.
 *   4. Error → inline error message, menu stays mounted, operator retries.
 *
 * canPush gate: if `canPush === false` the parent SHOULD NOT mount the
 * menu at all (D-17). This component defensively returns null if mounted
 * with `canPush=false` so the gate is enforced even when the parent
 * forgets.
 *
 * Dismissal: click-outside, Esc, and clicking either menu item (after the
 * action handler runs) all dismiss the menu via onDismiss().
 */

import { useEffect, useRef, useState } from 'react';
import { isDemoRefusal } from '@/lib/demo';
import { bodyErrorText, logRefusal } from '@/components/error-text';
import { REPO_TEXT } from './repo-text';
import { createPortal } from 'react-dom';

interface FileContextMenuProps {
  projectId: string;
  filePath: string;
  fileSha: string;
  /** Branch only used for completeness — the DELETE route uses the project's
   *  default_branch from the project doc on the server side; this prop is
   *  here for future per-branch operations. */
  branch: string;
  /** From useFilePermissions. When false, this component returns null. */
  canPush: boolean;
  /** Viewport coords from the onContextMenu event. */
  position: { x: number; y: number };
  /** Parent opens the RenameFileModal. */
  onRename: () => void;
  /** Called after the server confirms the delete (200 response). */
  onDelete: (deletedPath: string) => void;
  onDismiss: () => void;
}

export function FileContextMenu({
  projectId,
  filePath,
  fileSha,
  branch: _branch,
  canPush,
  position,
  onRename,
  onDelete,
  onDismiss,
}: FileContextMenuProps) {
  // _branch reserved for future per-branch operations; consume to satisfy
  // noUnusedParameters without altering the public surface.
  void _branch;

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Click-outside + Esc dismiss. Skipped while deleting (in-flight) so the
  // operator can't dismiss mid-request.
  useEffect(() => {
    if (deleting) return;
    function handleClick(ev: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        onDismiss();
      }
    }
    function handleKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') onDismiss();
    }
    // setTimeout(0) so the same click that OPENED the menu doesn't
    // immediately close it (the event bubbles up after construction).
    const t = setTimeout(() => {
      document.addEventListener('mousedown', handleClick);
      document.addEventListener('keydown', handleKey);
    }, 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [onDismiss, deleting]);

  // Defensive: parent shouldn't mount us when canPush=false, but guard anyway.
  if (!canPush) return null;

  function handleRenameClick() {
    onRename();
    onDismiss();
  }

  function handleDeleteClick() {
    setConfirmingDelete(true);
  }

  async function handleDeleteConfirm() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/repo/file/write`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, sha: fileSha }),
      });
      if (!res.ok) {
        // The demo copy's refusal (repo files are read-only there): its toast says why.
        if (isDemoRefusal(res)) {
          setDeleting(false);
          onDismiss();
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        setDeleteError(bodyErrorText(body, res.status, REPO_TEXT.notDeleted, 'repo delete'));
        setDeleting(false);
        return;
      }
      // 200 → parent refetches; close menu.
      onDelete(filePath);
      onDismiss();
    } catch (err) {
      logRefusal('repo delete', 'network', err instanceof Error ? err.message : String(err));
      setDeleteError(REPO_TEXT.notDeleted);
      setDeleting(false);
    }
  }

  function handleDeleteCancel() {
    setConfirmingDelete(false);
  }

  const filename = filePath.split('/').pop() ?? filePath;

  const menu = (
    <div
      ref={menuRef}
      role="menu"
      aria-label="File context menu"
      style={{
        position: 'fixed',
        top: position.y,
        left: position.x,
        zIndex: 9500,
        minWidth: 180,
        backgroundColor: '#1E1E1E',
        border: '1px solid #3A3A3A',
        borderRadius: 4,
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)',
        padding: 4,
        color: '#EFECE7',
        fontSize: 12, lineHeight: '16px',
      }}
    >
      {!confirmingDelete && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={handleRenameClick}
            style={contextMenuItemStyle}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#2E2E2E')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            Rename...
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleDeleteClick}
            style={contextMenuItemStyle}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#2E2E2E')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            Delete
          </button>
        </>
      )}

      {confirmingDelete && (
        <div style={{ padding: '8px 10px' }}>
          <p style={{ margin: 0, marginBottom: 8, fontSize: 12, lineHeight: '16px' }}>
            Delete {filename}? This will commit the deletion to the repo.
          </p>
          {deleteError && (
            <p
              role="alert"
              style={{ margin: 0, marginBottom: 8, fontSize: 11, lineHeight: '16px', color: '#E08B7E' }}
            >
              {deleteError}
            </p>
          )}
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={handleDeleteCancel}
              disabled={deleting}
              style={{
                padding: '4px 10px',
                fontSize: 11, lineHeight: '16px',
                fontWeight: 600,
                color: '#EFECE7',
                backgroundColor: 'transparent',
                border: '1px solid #3A3A3A',
                borderRadius: 3,
                cursor: deleting ? 'not-allowed' : 'pointer',
                opacity: deleting ? 0.5 : 1,
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteConfirm}
              disabled={deleting}
              style={{
                padding: '4px 10px',
                fontSize: 11, lineHeight: '16px',
                fontWeight: 600,
                color: '#121212',
                backgroundColor: '#E08B7E',
                border: 'none',
                borderRadius: 3,
                cursor: deleting ? 'not-allowed' : 'pointer',
                opacity: deleting ? 0.7 : 1,
              }}
            >
              {deleting ? 'Deleting…' : 'Confirm delete'}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // Portal to body — only available in browser (the 'use client' boundary
  // protects us here, but Next.js still tries to render initially on the
  // client). document is guaranteed to exist in this code path.
  if (typeof document === 'undefined') return null;
  return createPortal(menu, document.body);
}

const contextMenuItemStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  textAlign: 'left',
  padding: '6px 10px',
  fontSize: 12, lineHeight: '16px',
  color: '#EFECE7',
  backgroundColor: 'transparent',
  border: 'none',
  borderRadius: 2,
  cursor: 'pointer',
};

export default FileContextMenu;
