'use client';

/**
 * CodeFileEditor — the writable editor surface for v2's repo write-path
 * (Phase 12 Plan 12-04 T6). Extends Phase 11's read-only CodeFileTree
 * mount pattern with editing extensions + Save flow + permissions gating
 * + remote-divergence reconciliation.
 *
 * Composition stack (CONTEXT D-01..D-15):
 *   - @uiw/react-codemirror with theme="dark" (matches CodeFileTree).
 *   - extensions: [...markdownEager(), historyExtension(), saveKeymap(handleSave),
 *                   conflictMarkerDecorations, teamSyncTheme(themeMode),
 *                   EditorView.editable.of(canPush), maxDocLength(BYTES.repoFile)]
 *   - basicSetup: EDITABLE_BASIC_SETUP from extensions.ts.
 *   - lazy language load: non-markdown files reconfigure via
 *     StateEffect.appendConfig.of(languageExtension) after mount (RESEARCH Q3).
 *
 * Permission states (D-15 + useFilePermissions discriminated union):
 *   - loading                                  → skeleton
 *   - error                                    → error fallback + Retry
 *   - ready & canPush=false                    → read-only + "ask owner" banner
 *   - ready & canPush=true & branchProtected   → editor + Submit via PR → link
 *   - ready & canPush=true & !branchProtected  → normal Save & push flow
 *
 * Save flow (D-04 + D-14):
 *   1. Pre-flight conflict-marker regex (mirrors server-side D-09 guard);
 *      inline error if markers present — no network.
 *   2. PUT /api/projects/[id]/repo/file/write with {path, content, sha, message}.
 *   3. 200 → SavedToast + BroadcastChannel self_pushed post (RESEARCH Q13:
 *      close channel right after the post) + isDirty=false + the working
 *      sha becomes the response's `content_sha` (new blob sha).
 *   4. 409 → RemoteDivergedModal with localContent + ancestorContent +
 *      baseSha (the content + blob sha of the last mount / save / merge).
 *   5. 422 conflict_markers_present → inline error (server-side fallback).
 *   6. Other → toast error.
 *
 * RemoteDivergedModal's three actions wire as:
 *   - onMerged   → SavedToast + close modal + load the merged content and
 *                  continue from the merged blob sha.
 *   - onConflictsPresent(mergedContent, n) → replace editor content +
 *     keep modal closed; the conflictMarkerDecorations extension
 *     auto-highlights the markers in the editor.
 *   - onSaveAsNewFile → open RenameFileModal with prefillSuffix='-copy'.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { EditorView } from '@codemirror/view';
import { StateEffect } from '@codemirror/state';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import {
  EDITABLE_BASIC_SETUP,
  EDITOR_BASE_EXTENSIONS,
  conflictMarkerDecorations,
  historyExtension,
  loadLanguageForFile,
  markdownEager,
  saveKeymap,
  teamSyncTheme,
} from '@/lib/codemirror/extensions';
import { useFilePermissions } from '@/hooks/useFilePermissions';
import GithubOnlyLink from '@/components/links/GithubOnlyLink';
import { maxDocLength } from '@/components/codemirror-max-length';
import { BYTES, TEXT } from '@/lib/limits';
import { logRefusal } from '@/components/error-text';
import { REPO_TEXT, repoSaveErrorText } from './repo-text';
import { SavedToast } from './SavedToast';
import { RemoteDivergedModal } from './RemoteDivergedModal';
import { RenameFileModal } from './RenameFileModal';
import { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { usePresence, useLinger } from '@/hooks/usePresence';

interface CodeFileEditorProps {
  projectId: string;
  repo: { owner: string; name: string };
  branch: string;
  filePath: string;
  initialContent: string;
  /**
   * Phase 12 D-16 — sha of the existing blob being edited; empty string OR
   * undefined signals a CREATE flow (e.g. NewFileModal → editor mount).
   * In create mode, handleSave POSTs (no sha) instead of PUTting; the
   * server returns the freshly-created blob's sha which we keep so
   * subsequent saves switch back to PUT semantics.
   */
  initialSha?: string;
  themeMode: 'light' | 'dark';
  /** Closed via Cancel or after a successful save's toast dismisses. */
  onClose: () => void;
}

/**
 * Mirrors the server-side regex in code/src/lib/codemirror/extensions.ts
 * (CONFLICT_MARKER_LINE_REGEX) and code/src/app/api/projects/[id]/repo/merge/route.ts
 * (CONFLICT_MARKER_RE). Pre-flight here to avoid a wasted network round-trip.
 */
const CONFLICT_MARKER_PREFLIGHT_RE = /^(<{7}|={7}|>{7})(\s|$)/m;

/**
 * Build the D-02 auto-generated commit message. CodeFileEditor renders this
 * as the initial value of the Advanced textarea — editing replaces it (D-03).
 */
function defaultCommitMessage(filePath: string): string {
  return `docs(${filePath}): update via team-sync`;
}

/**
 * A commit message as sent: at most TEXT.commitMessage characters. The field
 * stops typing there (maxLength), but a default built from a long path is
 * set from code, so it is clipped here too (never mid surrogate pair).
 */
function clipCommitMessage(message: string): string {
  if (message.length <= TEXT.commitMessage) return message;
  const cut = message.slice(0, TEXT.commitMessage);
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * Control characters other than tab and newline (a commit message has a
 * subject line and a body) are invisible and never meant: the field drops
 * them as they are typed or pasted.
 */
const COMMIT_MESSAGE_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

export function CodeFileEditor({
  projectId,
  repo,
  branch,
  filePath,
  initialContent,
  initialSha,
  themeMode,
  onClose,
}: CodeFileEditorProps) {
  const perm = useFilePermissions(projectId, branch);

  // Editor state.
  const [content, setContent] = useState(initialContent);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [commitMessage, setCommitMessage] = useState(() => clipCommitMessage(defaultCommitMessage(filePath)));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // SavedToast state.
  const [savedToastSha, setSavedToastSha] = useState<string | null>(null);

  // Working sha — the file's BLOB sha on the branch as this editor last saw
  // it. Initialized from initialSha and updated after each successful save
  // (or clean merge) to the blob sha the server returns (`content_sha`), so
  // subsequent saves PUT against the right blob. Never the COMMIT sha: the
  // Contents API rejects that with a 409. Also makes the create-then-edit
  // flow (D-16) switch from POST to PUT.
  const [workingSha, setWorkingSha] = useState<string>(initialSha ?? '');
  // The content that `workingSha` names — the 3-way merge ancestor if a
  // later save hits a remote divergence.
  const [baseContent, setBaseContent] = useState(initialContent);

  // RemoteDivergedModal state — captured separately so the editor can
  // continue to render in the background while the modal is open.
  const [divergedModalRemoteSha, setDivergedModalRemoteSha] = useState<string | null>(null);

  // Save-as-new-file flow (RenameFileModal pre-fill from -copy suffix).
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  // Both modals stay mounted while they fade out (v2.0.10 overlays).
  const shownDivergedSha = useLinger(divergedModalRemoteSha, OVERLAY_EXIT_MS).value;
  const renamePresence = usePresence(renameModalOpen, OVERLAY_EXIT_MS);

  // CM6 ref so we can dispatch StateEffect.appendConfig for lazy language load.
  const cmRef = useRef<ReactCodeMirrorRef>(null);

  // ───────────────────────────────────────────────────────────────────────
  // Lazy language reconfiguration on mount (RESEARCH Q3).
  // Markdown is eager via markdownEager() — non-markdown extensions get
  // dynamically loaded and appended via StateEffect.appendConfig.of.
  // ───────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    // Markdown handled eagerly in the extensions stack — skip the lazy path
    // entirely so we don't double-mount it.
    if (/\.md$/i.test(filePath)) return;
    (async () => {
      const langExt = await loadLanguageForFile(filePath);
      if (cancelled || !langExt) return;
      const view = cmRef.current?.view;
      if (!view) return;
      view.dispatch({
        effects: StateEffect.appendConfig.of(langExt),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [filePath]);

  // ───────────────────────────────────────────────────────────────────────
  // Save handler — invoked by Save button and by saveKeymap (Mod-s, D-14).
  // ───────────────────────────────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    if (!isDirty || isSaving) return;
    if (perm.state !== 'ready' || !perm.canPush || perm.branchProtected) return;

    // Pre-flight conflict-marker check (D-09, mirror of server-side guard).
    if (CONFLICT_MARKER_PREFLIGHT_RE.test(content)) {
      setInlineError('Conflict markers detected — resolve before saving.');
      return;
    }

    setIsSaving(true);
    setInlineError(null);
    // D-16 — empty workingSha means we're creating a new file (NewFileModal
    // → editor flow). POST has no sha; subsequent saves on the same editor
    // mount will use PUT against the sha we receive back from the server.
    const isCreate = workingSha.length === 0;
    const method = isCreate ? 'POST' : 'PUT';
    const defaultMessage = isCreate
      ? `docs(${filePath}): create via team-sync`
      : defaultCommitMessage(filePath);
    try {
      const res = await fetch(`/api/projects/${projectId}/repo/file/write`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: filePath,
          content,
          // Omit `sha` for POST so the route's create-handler doesn't bail
          // on a stale-sha conflict — undefined survives JSON.stringify as
          // a missing key, which is what the server expects.
          ...(isCreate ? {} : { sha: workingSha }),
          message: clipCommitMessage(commitMessage.trim() || defaultMessage),
        }),
      });

      if (res.status === 409) {
        // Remote diverged — surface the explicit-consent modal (D-06).
        const body = (await res.json().catch(() => ({}))) as { remote_sha?: string };
        setDivergedModalRemoteSha(body.remote_sha ?? 'unknown');
        setIsSaving(false);
        return;
      }
      if (res.status === 422) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          line?: number;
        };
        if (body.error === 'conflict_markers_present') {
          setInlineError(
            body.line
              ? `Conflict markers detected on line ${body.line}. Resolve before saving.`
              : 'Conflict markers detected — resolve before saving.',
          );
        } else {
          // Never the code itself (David, 2026-12-20): its approved sentence.
          setInlineError(repoSaveErrorText(body, res.status, 'repo editor save'));
        }
        setIsSaving(false);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        setInlineError(repoSaveErrorText(body, res.status, 'repo editor save'));
        setIsSaving(false);
        return;
      }

      // 200 happy path. `sha` is the commit (for the toast's View commit
      // link); `content_sha` is the file's new blob sha.
      const data = (await res.json()) as {
        sha: string;
        content_sha?: string;
        htmlUrl?: string;
      };
      setSavedToastSha(data.sha);
      setIsDirty(false);
      // Update workingSha so subsequent saves PUT against the new BLOB
      // (D-16 create → edit → save again chain).
      if (data.content_sha) {
        setWorkingSha(data.content_sha);
        setBaseContent(content);
      }

      // BroadcastChannel self_pushed (D-04). Close immediately after post
      // per RESEARCH Q13 — we just need fire-and-forget delivery.
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(
          `project_repo:${repo.owner}/${repo.name}`,
        );
        channel.postMessage({
          kind: 'self_pushed',
          repo,
          path: filePath,
          new_sha: data.sha,
        });
        channel.close();
      }
    } catch (err) {
      logRefusal('repo editor save', 'network', err instanceof Error ? err.message : String(err));
      setInlineError(REPO_TEXT.notSaved);
    } finally {
      setIsSaving(false);
    }
  }, [
    isDirty,
    isSaving,
    perm,
    content,
    projectId,
    filePath,
    workingSha,
    commitMessage,
    repo,
  ]);

  // ───────────────────────────────────────────────────────────────────────
  // RemoteDivergedModal action handlers.
  // ───────────────────────────────────────────────────────────────────────
  function handleMerged(result: {
    sha: string;
    htmlUrl: string;
    contentSha?: string;
    mergedContent?: string;
  }) {
    setDivergedModalRemoteSha(null);
    setSavedToastSha(result.sha);
    setIsDirty(false);
    // The branch now holds the MERGED file (D-06: editor reloads with the
    // merge result). Continue from the merged blob only together with the
    // merged text — saving the pre-merge buffer against the merged blob
    // would overwrite the remote edits. Without both, keep the old base: the
    // next save then 409s and offers the merge again.
    if (result.contentSha && typeof result.mergedContent === 'string') {
      setContent(result.mergedContent);
      setBaseContent(result.mergedContent);
      setWorkingSha(result.contentSha);
    }
    // Best-effort BroadcastChannel post for the merge result too.
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(
        `project_repo:${repo.owner}/${repo.name}`,
      );
      channel.postMessage({
        kind: 'self_pushed',
        repo,
        path: filePath,
        new_sha: result.sha,
      });
      channel.close();
    }
  }

  function handleConflictsPresent(mergedContent: string, _conflictCount: number) {
    // Replace editor buffer with marker-annotated content. The
    // conflictMarkerDecorations extension (already in the stack) will
    // visually highlight the markers automatically on the next doc update.
    setContent(mergedContent);
    setIsDirty(true);
    setDivergedModalRemoteSha(null);
    setInlineError(
      'Auto-merge produced text conflicts — resolve the markers, then save again.',
    );
    void _conflictCount; // reserved for telemetry / future inline counter UI
  }

  function handleSaveAsNewFile() {
    setDivergedModalRemoteSha(null);
    setRenameModalOpen(true);
  }

  async function handleRenameConfirm(newFullPath: string) {
    // The Save-as-new-file flow CREATES a new file at newFullPath with the
    // operator's current local content. Use POST (create semantics; no sha).
    setRenameModalOpen(false);
    setIsSaving(true);
    setInlineError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/repo/file/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: newFullPath,
          content,
          message: clipCommitMessage(
            commitMessage.trim() || `docs(${newFullPath}): create via team-sync`,
          ),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        setInlineError(repoSaveErrorText(body, res.status, 'repo editor save as new'));
        setIsSaving(false);
        return;
      }
      const data = (await res.json()) as { sha: string; htmlUrl?: string };
      setSavedToastSha(data.sha);
      setIsDirty(false);
    } catch (err) {
      logRefusal('repo editor save as new', 'network', err instanceof Error ? err.message : String(err));
      setInlineError(REPO_TEXT.notSaved);
    } finally {
      setIsSaving(false);
    }
  }

  // Section path prefix for the RenameFileModal — derive from filePath's
  // dirname so the new copy lives in the same section as the original.
  const sectionPathPrefix = useMemo(() => {
    const lastSlash = filePath.lastIndexOf('/');
    return lastSlash >= 0 ? filePath.slice(0, lastSlash + 1) : '';
  }, [filePath]);

  // ───────────────────────────────────────────────────────────────────────
  // Extension stack — recomputed when canPush / themeMode flips.
  // ───────────────────────────────────────────────────────────────────────
  const canPush = perm.state === 'ready' ? perm.canPush : false;
  const branchProtected = perm.state === 'ready' ? perm.branchProtected : false;

  const extensions = useMemo(
    () => [
      ...EDITOR_BASE_EXTENSIONS,
      ...markdownEager(),
      historyExtension(),
      saveKeymap(() => {
        void handleSave();
      }),
      conflictMarkerDecorations,
      teamSyncTheme(themeMode),
      EditorView.editable.of(canPush && !branchProtected),
      // The file's maxLength: an edit that would take it past the size the
      // app reads and writes is refused (measured in characters).
      maxDocLength(BYTES.repoFile),
    ],
    [handleSave, themeMode, canPush, branchProtected],
  );

  // ───────────────────────────────────────────────────────────────────────
  // Render branches by permission state.
  // ───────────────────────────────────────────────────────────────────────

  if (perm.state === 'loading') {
    return (
      <div style={editorShellStyle}>
        <div style={{ padding: 24, color: '#A39C8F', fontSize: 13 }}>
          Loading editor permissions…
        </div>
      </div>
    );
  }

  if (perm.state === 'error') {
    return (
      <div style={editorShellStyle}>
        <div style={{ padding: 24, color: '#E08B7E', fontSize: 13 }}>
          {/* The reason (`HTTP 500`) is for the console, never the screen. */}
          {REPO_TEXT.accessUnknown}
          <button
            type="button"
            onClick={() => perm.refetch()}
            style={{
              marginLeft: 12,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 600,
              color: '#EFECE7',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // perm.state === 'ready' from here.

  return (
    <div style={editorShellStyle}>
      {/* Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          borderBottom: '1px solid #2E2E2E',
          backgroundColor: '#161616',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <span
          style={{
            fontSize: 12,
            color: '#A39C8F',
            fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
          }}
        >
          {filePath}
        </span>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {!canPush && (
            <button
              type="button"
              onClick={onClose}
              style={secondaryButtonStyle}
            >
              Close
            </button>
          )}

          {canPush && branchProtected && (
            <>
              <GithubOnlyLink
                href={perm.requiredPrUrl ?? `https://github.com/${repo.owner}/${repo.name}`}
                style={{
                  ...primaryButtonStyle,
                  display: 'inline-block',
                  textDecoration: 'none',
                }}
              >
                Submit via PR →
              </GithubOnlyLink>
              <button
                type="button"
                onClick={onClose}
                style={secondaryButtonStyle}
              >
                Cancel
              </button>
            </>
          )}

          {canPush && !branchProtected && (
            <>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                style={secondaryButtonStyle}
              >
                Advanced {showAdvanced ? '▴' : '▾'}
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleSave();
                }}
                disabled={!isDirty || isSaving}
                style={{
                  ...primaryButtonStyle,
                  opacity: !isDirty || isSaving ? 0.5 : 1,
                  cursor: !isDirty || isSaving ? 'not-allowed' : 'pointer',
                }}
              >
                {isSaving ? 'Saving…' : 'Save & push'}
              </button>
              <button
                type="button"
                onClick={onClose}
                style={secondaryButtonStyle}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {/* read-only banner (D-15) */}
      {!canPush && (
        <div
          style={{
            padding: '8px 12px',
            fontSize: 12,
            color: '#A39C8F',
            backgroundColor: '#1E1E1E',
            borderBottom: '1px solid #2E2E2E',
          }}
        >
          You have read-only access to this repo.{' '}
          <GithubOnlyLink
            href={`https://github.com/${repo.owner}/${repo.name}`}
            style={{ color: '#EFECE7', textDecoration: 'underline' }}
          >
            Ask the project owner to add you on GitHub →
          </GithubOnlyLink>
        </div>
      )}

      {/* Advanced expansion (D-03) — 2-line commit-message textarea */}
      {canPush && !branchProtected && showAdvanced && (
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid #2E2E2E',
            backgroundColor: '#1A1A1A',
          }}
        >
          <label
            htmlFor="commit-message"
            style={{ display: 'block', fontSize: 11, color: '#A39C8F', marginBottom: 4 }}
          >
            Commit message
          </label>
          <textarea
            id="commit-message"
            value={commitMessage}
            onChange={(ev) => setCommitMessage(ev.target.value.replace(COMMIT_MESSAGE_CONTROL, ''))}
            maxLength={TEXT.commitMessage}
            rows={2}
            style={{
              width: '100%',
              fontSize: 12,
              fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
              color: '#EFECE7',
              backgroundColor: '#121212',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              padding: '6px 8px',
              resize: 'vertical',
            }}
          />
        </div>
      )}

      {/* inline error */}
      {inlineError && (
        <div
          role="alert"
          style={{
            padding: '8px 12px',
            fontSize: 12,
            color: '#E08B7E',
            backgroundColor: '#2A1A1A',
            borderBottom: '1px solid #3A3A3A',
          }}
        >
          {inlineError}
        </div>
      )}

      {/* CodeMirror surface */}
      <CodeMirror
        ref={cmRef}
        value={content}
        editable={canPush && !branchProtected}
        readOnly={!canPush || branchProtected}
        theme="dark"
        extensions={extensions}
        basicSetup={EDITABLE_BASIC_SETUP}
        onChange={(newValue) => {
          setContent(newValue);
          setIsDirty(true);
          if (inlineError) setInlineError(null);
        }}
      />

      {/* SavedToast (8s auto-dismiss) */}
      {savedToastSha && (
        <SavedToast
          repo={repo}
          sha={savedToastSha}
          onDismiss={() => {
            setSavedToastSha(null);
            // Per plan T6 spec — onClose fires after the toast dismisses on
            // a successful save. The operator returns to the parent view.
            // We don't call onClose here unconditionally because the editor
            // may stay mounted (e.g. user saved, then continued editing).
          }}
        />
      )}

      {/* RemoteDivergedModal (409) */}
      {shownDivergedSha !== null && (
        <RemoteDivergedModal
          isOpen={divergedModalRemoteSha !== null}
          filePath={filePath}
          remoteSha={shownDivergedSha.slice(0, 8)}
          localContent={content}
          ancestorContent={baseContent}
          baseSha={workingSha}
          projectId={projectId}
          branch={branch}
          onMerged={handleMerged}
          onConflictsPresent={handleConflictsPresent}
          onSaveAsNewFile={handleSaveAsNewFile}
          onCancel={() => setDivergedModalRemoteSha(null)}
        />
      )}

      {/* RenameFileModal (Save-as-new-file flow, RESEARCH Q17) */}
      {renamePresence.mounted && (
        <RenameFileModal
          isOpen={renameModalOpen}
          currentFullPath={filePath}
          sectionPathPrefix={sectionPathPrefix}
          existingFilenames={[]}
          prefillSuffix="-copy"
          onConfirm={(newFullPath) => {
            void handleRenameConfirm(newFullPath);
          }}
          onCancel={() => setRenameModalOpen(false)}
        />
      )}
    </div>
  );
}

const editorShellStyle: React.CSSProperties = {
  border: '1px solid #2E2E2E',
  backgroundColor: '#1C1C1C',
  minHeight: 240,
};

const primaryButtonStyle: React.CSSProperties = {
  padding: '5px 12px',
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: 0.5,
  textTransform: 'uppercase',
  color: '#121212',
  backgroundColor: '#EFECE7',
  border: 'none',
  borderRadius: 3,
  cursor: 'pointer',
};

const secondaryButtonStyle: React.CSSProperties = {
  padding: '5px 12px',
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: 0.5,
  textTransform: 'uppercase',
  color: '#EFECE7',
  backgroundColor: 'transparent',
  border: '1px solid #3A3A3A',
  borderRadius: 3,
  cursor: 'pointer',
};

export default CodeFileEditor;
