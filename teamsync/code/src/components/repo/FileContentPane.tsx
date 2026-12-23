'use client';

/**
 * FileContentPane — the workbench content-pane renderer for a single open
 * file (the viewer half formerly embedded in CodeFileTree).
 *
 * Fetches the file body from `/api/projects/[id]/repo/file?path=…` (the same
 * route CodeFileTree used) and renders it:
 *   - `.md` / `.markdown` → MarkdownRenderer (with the wikilink resolver).
 *   - anything else       → read-only CodeMirror 6, dark theme, via the
 *     shared `@/lib/codemirror/extensions` module.
 *
 * When the file is editable (canPush + a known git-blob sha, i.e. it came
 * from a `file_tree` section), an Edit affordance swaps the viewer for the
 * existing `CodeFileEditor` write-path surface — preserving the Phase-12
 * Save / RemoteDiverged / Rename flows verbatim.
 *
 * Scroll containment (stated goal): the CodeMirror surface caps its own
 * height (`maxHeight`) so long code scrolls WITHIN the editor; long markdown
 * scrolls within the workbench's bounded, overflow:auto content region. In
 * neither case does a long file grow the page.
 */

import { useEffect, useState } from 'react';
import { logRefusal } from '@/components/error-text';
import CodeMirror from '@uiw/react-codemirror';
import {
  getLangExtension,
  READ_ONLY_BASIC_SETUP,
  EDITOR_BASE_EXTENSIONS,
} from '@/lib/codemirror/extensions';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { CodeFileEditor } from './CodeFileEditor';
import type { WikilinkResolution } from '@/lib/wikilink/resolve';

interface FileContentPaneProps {
  projectId: string;
  owner: string;
  name: string;
  /** Repo default branch — required for the edit (write) path. */
  branch?: string;
  /** Repo-relative file path to display. */
  path: string;
  /**
   * Git-blob sha (TreeEntry.sha). Present only for editable files (those
   * from a `file_tree` section); its presence + canPush gates the Edit
   * affordance. Absent for README / docs (view-only, as before).
   */
  sha?: string;
  canPush: boolean;
  /** Open directly in edit mode (Edit button in the tree). */
  initialEdit?: boolean;
  resolveWikilink: (target: string) => WikilinkResolution;
  onWikilinkNavigate: (path: string, heading?: string | null) => void;
  /** Fires after a save / editor close so the parent can prompt a refresh. */
  onFileChanged?: () => void;
}

function isMarkdown(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

export function FileContentPane({
  projectId,
  owner,
  name,
  branch,
  path,
  sha,
  canPush,
  initialEdit = false,
  resolveWikilink,
  onWikilinkNavigate,
  onFileChanged,
}: FileContentPaneProps) {
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canEdit = canPush && Boolean(sha) && Boolean(branch);
  const [editMode, setEditMode] = useState(initialEdit && canEdit);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- enter loading state before an async file fetch on mount/path change; genuine effect
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(
          `/api/projects/${projectId}/repo/file?path=${encodeURIComponent(path)}`,
        );
        if (cancelled) return;
        if (!res.ok) {
          // The status is for the console, never the screen (David, 2026-12-20).
          if (res.status !== 415) logRefusal('repo file load', res.status);
          const message =
            res.status === 415 ? 'File type not supported for inline preview.' : 'Could not load this file.';
          setError(message);
          setContent(null);
          setLoading(false);
          return;
        }
        const data = (await res.json()) as { content?: string };
        if (cancelled) return;
        setContent(typeof data.content === 'string' ? data.content : '');
        setLoading(false);
      } catch {
        if (cancelled) return;
        setError('Could not load this file.');
        setContent(null);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, path]);

  // Reset edit intent when the active file changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset edit mode when the active file path changes (prop sync); genuine effect
    setEditMode(initialEdit && canEdit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  if (loading) {
    return (
      <div style={{ color: '#A39C8F', fontSize: 13, lineHeight: '18px' }}>Loading {path}…</div>
    );
  }

  if (error) {
    return <div style={{ color: '#A39C8F', fontSize: 13, lineHeight: '18px' }}>{error}</div>;
  }

  if (content === null) return null;

  // Edit mode — mount the existing write-path editor surface.
  if (editMode && canEdit && branch) {
    return (
      <CodeFileEditor
        projectId={projectId}
        repo={{ owner, name }}
        branch={branch}
        filePath={path}
        initialContent={content}
        initialSha={sha ?? ''}
        themeMode="dark"
        onClose={() => {
          setEditMode(false);
          if (onFileChanged) onFileChanged();
        }}
      />
    );
  }

  // View mode.
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <span
          style={{
            fontSize: 12, lineHeight: '16px',
            color: '#A39C8F',
            fontFamily:
              'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {path}
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={() => setEditMode(true)}
            style={{
              flexShrink: 0,
              padding: '4px 10px',
              fontSize: 11, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#EFECE7',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: 'pointer',
            }}
          >
            Edit
          </button>
        )}
      </div>

      {isMarkdown(path) ? (
        <MarkdownRenderer
          body={content}
          resolveWikilink={resolveWikilink}
          onWikilinkNavigate={onWikilinkNavigate}
        />
      ) : (
        <div style={{ border: '1px solid #2E2E2E' }}>
          <CodeMirror
            value={content}
            editable={false}
            readOnly={true}
            theme="dark"
            maxHeight="calc(100vh - 320px)"
            extensions={[...EDITOR_BASE_EXTENSIONS, getLangExtension(path)]}
            basicSetup={READ_ONLY_BASIC_SETUP}
          />
        </div>
      )}
    </div>
  );
}

export default FileContentPane;
