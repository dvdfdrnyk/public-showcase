'use client';

/**
 * RemoteDivergedModal — 3-action explicit-consent modal that fires when
 * /api/projects/[id]/repo/file/write returns 409 conflict (CONTEXT D-06).
 *
 * Actions:
 *   - [Merge and save] (primary) — POSTs to /repo/merge with the user's
 *     local content + the ancestor content + the ancestor sha; server runs
 *     a three-way diff and either (a) commits two commits (user CONTENT
 *     + bot MERGE per D-07) returning {status:'merged'}, or (b) returns
 *     {status:'conflicts_present', merged_content, conflict_count} with
 *     marker-annotated content for the editor to render.
 *   - [Save as new file...] — defers to the parent (opens RenameFileModal
 *     with prefillSuffix='-copy' per RESEARCH Q17).
 *   - [Cancel] — closes the modal; the editor keeps the user's unsaved
 *     work so they can decide what to do next.
 *
 * Contract reconciliation (vs. plan-doc): the real /repo/merge route
 * requires `ancestor_content` in addition to `local_content` + `base_sha`.
 * The plan's prop list omitted `ancestor_content` — we add it here because
 * the route's three-way merge has no way to reconstruct the operator's
 * original starting content without it (the server can't re-fetch the
 * blob at base_sha cheaply through the lib gate). The parent
 * (CodeFileEditor) tracks the content matching its working blob sha
 * (`initialContent` at mount, then each save / merge) and supplies it as
 * `ancestorContent` when opening this modal.
 */

import { useEffect, useState } from 'react';
import Overlay from '@/components/ui/Overlay';
import { bodyErrorText, logRefusal } from '@/components/error-text';
import { REPO_TEXT } from './repo-text';

interface RemoteDivergedModalProps {
  isOpen: boolean;
  filePath: string;
  /** Short-form (first 8 chars) of the remote sha for display. */
  remoteSha: string;
  /** User's edited (head) content. Sent as local_content. */
  localContent: string;
  /** Content the user started editing from (the ancestor for the 3-way
   *  merge). Sent as ancestor_content. The parent (editor) supplies the
   *  content of its last mount / save / merge. */
  ancestorContent: string;
  /** Blob sha of ancestorContent. Sent as base_sha. */
  baseSha: string;
  projectId: string;
  branch: string;
  /** Clean merge succeeded — server committed two commits (D-07). `sha` is
   *  the merge commit; `contentSha` (the merged file's blob sha) and
   *  `mergedContent` are passed when the server returns them. */
  onMerged: (result: {
    sha: string;
    htmlUrl: string;
    contentSha?: string;
    mergedContent?: string;
  }) => void;
  /** Text conflicts present — server returned marker-annotated content WITHOUT
   *  committing. Editor should replace its buffer with mergedContent and
   *  mount ConflictMarkerHighlight. */
  onConflictsPresent: (mergedContent: string, conflictCount: number) => void;
  /** Operator chose Save-as-new-file. Parent opens RenameFileModal with
   *  prefillSuffix='-copy' (RESEARCH Q17). */
  onSaveAsNewFile: () => void;
  /** Operator clicked Cancel — close modal and keep unsaved work. */
  onCancel: () => void;
}

export function RemoteDivergedModal({
  isOpen,
  filePath,
  remoteSha,
  localContent,
  ancestorContent,
  baseSha,
  projectId,
  branch: _branch,
  onMerged,
  onConflictsPresent,
  onSaveAsNewFile,
  onCancel,
}: RemoteDivergedModalProps) {
  // _branch reserved for future per-branch merge ops; currently the route
  // derives branch from the project doc on the server. Accepting the prop
  // future-proofs the API surface for Plan 12-06 wiring.
  void _branch;

  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset state every time the modal re-opens.
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset modal state when it (re)opens (isOpen prop sync); genuine effect
      setMerging(false);
      setError(null);
    }
  }, [isOpen]);

  // Esc and a click outside cancel, only when not in-flight (the shared
  // overlay's busy guard).

  async function handleMerge() {
    setMerging(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/repo/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: filePath,
          local_content: localContent,
          ancestor_content: ancestorContent,
          base_sha: baseSha,
        }),
      });
      // Server-side conflict-marker pre-flight (D-09) returns 422 BEFORE
      // calling pullAndMerge. Surface it explicitly so the operator knows
      // they need to clean up unresolved markers in the buffer.
      if (res.status === 422) {
        setError(
          'Your local content has unresolved conflict markers; resolve them before merging.',
        );
        setMerging(false);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        setError(bodyErrorText(body, res.status, REPO_TEXT.notMerged, 'repo merge'));
        setMerging(false);
        return;
      }
      const data = (await res.json()) as {
        status: 'merged' | 'conflicts_present';
        sha?: string | null;
        content_sha?: string | null;
        htmlUrl?: string;
        merged_content?: string | null;
        conflict_count?: number;
      };
      if (data.status === 'merged') {
        // Clean three-way merge — two commits landed (D-07).
        onMerged({
          sha: data.sha ?? '',
          htmlUrl: data.htmlUrl ?? '',
          ...(data.content_sha ? { contentSha: data.content_sha } : {}),
          ...(typeof data.merged_content === 'string'
            ? { mergedContent: data.merged_content }
            : {}),
        });
        return;
      }
      // conflicts_present — server returned marker-annotated content WITHOUT
      // committing; editor renders it and the operator resolves manually.
      onConflictsPresent(
        data.merged_content ?? localContent,
        data.conflict_count ?? 0,
      );
    } catch (err) {
      logRefusal('repo merge', 'network', err instanceof Error ? err.message : String(err));
      setError(REPO_TEXT.notMerged);
      setMerging(false);
    }
  }

  return (
    <Overlay
      open={isOpen}
      onClose={onCancel}
      dismissible={!merging}
      ariaLabel="Remote has new changes"
      style={{
        backgroundColor: '#1C1C1C',
        border: '1px solid #3A3A3A',
        borderRadius: 4,
        width: 520,
        maxWidth: '92vw',
        color: '#EFECE7',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
      }}
      bodyClassName="p-6"
    >
        <h3 style={{ fontSize: 16, lineHeight: '24px', fontWeight: 600, marginTop: 0, marginBottom: 12 }}>
          Remote has new changes
        </h3>
        <p style={{ fontSize: 13, lineHeight: '20px', color: '#D6D2CB', marginTop: 0 }}>
          The <code>{filePath}</code> file has been updated since you started editing
          (remote sha <code>{remoteSha}</code>). Pull and merge before pushing your
          changes? Your edits will be preserved; if there are conflicts, you&apos;ll see
          them in the editor.
        </p>

        {error && (
          <p
            role="alert"
            style={{ fontSize: 12, lineHeight: '16px', color: '#E08B7E', marginTop: 12, marginBottom: 0 }}
          >
            {error}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            gap: 8,
            justifyContent: 'flex-end',
            marginTop: 24,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={onCancel}
            disabled={merging}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#EFECE7',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: merging ? 'not-allowed' : 'pointer',
              opacity: merging ? 0.5 : 1,
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSaveAsNewFile}
            disabled={merging}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#EFECE7',
              backgroundColor: '#2E2E2E',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: merging ? 'not-allowed' : 'pointer',
              opacity: merging ? 0.5 : 1,
            }}
          >
            Save as new file...
          </button>
          <button
            type="button"
            onClick={handleMerge}
            disabled={merging}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#121212',
              backgroundColor: '#EFECE7',
              border: 'none',
              borderRadius: 3,
              cursor: merging ? 'not-allowed' : 'pointer',
              opacity: merging ? 0.7 : 1,
            }}
          >
            {merging ? 'Merging…' : 'Merge and save'}
          </button>
        </div>
    </Overlay>
  );
}

export default RemoteDivergedModal;
