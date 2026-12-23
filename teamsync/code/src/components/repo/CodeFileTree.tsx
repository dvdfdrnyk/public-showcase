'use client';

/**
 * CodeFileTree — coding profile file EXPLORER (tree-only).
 *
 * Originally (Phase 11/12) this was a self-contained two-pane widget: a
 * folder tree on the left and a CodeMirror viewer/editor on the right. For
 * the VSCode-like repo workbench reorg it was adapted into a TREE-ONLY
 * explorer: it renders the folder tree and EMITS file-open events
 * (`onOpenFile`) to the workbench, which owns the open-files tab strip and
 * the content pane (the viewer/editor now lives in `FileContentPane` +
 * `CodeFileEditor`). The write-path that is intrinsically tree-scoped —
 * right-click context menu → Rename / Delete, permissions gating — REMAINS
 * here (RESEARCH Q9; Phase 12 D-15/D-17), unchanged in behavior.
 *
 * Multiple instances of this component stack inside the workbench's left
 * pane (one per `file_tree` section). Each emits into the shared
 * open-files state via `onOpenFile` / `onFileClosed`.
 *
 * DO NOT inline new language/theme logic here — that belongs in the shared
 * `@/lib/codemirror/extensions` module consumed by `FileContentPane` and
 * `CodeFileEditor`.
 */

import { useEffect, useMemo, useState } from 'react';
import type { TreeEntry } from '@/models/RepoCache';
import { useFilePermissions } from '@/hooks/useFilePermissions';
import { classifyFile } from '@/lib/github/profile-schemas';
import { FileContextMenu } from './FileContextMenu';
import { COULD_NOT_SAVE, bodyErrorText, logRefusal } from '@/components/error-text';
import { REPO_TEXT } from './repo-text';
import { RenameFileModal } from './RenameFileModal';
import { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useLinger } from '@/hooks/usePresence';

interface CodeFileTreeProps {
  project_id: string;
  /** Pre-filtered by Plan 11-02 conventions.buildSectionsFromProfile. */
  files: TreeEntry[];
  /** e.g. 'src' or 'tests'. */
  root_path: string;
  /**
   * v2-mode write-path props (Phase 12 Plan 12-06). When all three are
   * supplied the Edit button + right-click context menu activate, gated
   * additionally on useFilePermissions(...).canPush. Omit to keep the
   * legacy read-only surface.
   */
  owner?: string;
  name?: string;
  branch?: string;
  /**
   * Refetch callback invoked after a successful write-path operation
   * (delete, rename) so the workbench can re-pull /structure.
   */
  onFileChanged?: () => void;
  /**
   * Phase 16 file-visibility feature (2026-05-26). When `false` (default),
   * only `classifyFile(...) === 'renderable'` files are shown. When `true`,
   * 'grayed' files are also shown but rendered non-clickable with reduced
   * opacity.
   */
  showNonRenderable?: boolean;
  /**
   * Workbench file-open callback. Row click opens the file in a content tab;
   * the Edit button opens it directly in edit mode (`{ edit: true }`).
   */
  onOpenFile: (path: string, opts?: { edit?: boolean }) => void;
  /**
   * Per-folder "New file" callback (VSCode-style hover affordance). Receives
   * the folder's full path so the workbench opens NewFileModal prefixed to
   * THAT folder. Gated on the same canPush as Rename/Delete; omit to hide the
   * button. The workbench composes the section's existing filenames.
   */
  onNewFile?: (folderPath: string) => void;
  /** Path of the file currently active in the workbench (drives row highlight). */
  activePath?: string | null;
  /**
   * Ask the workbench to close a file's tab — fired when the file is
   * deleted or renamed out from under an open tab.
   */
  onFileClosed?: (path: string) => void;
  /**
   * Expand/collapse-all signal from the workbench Explorer header. A token
   * bump (> 0) applies `open` to every folder row in this tree; folders'
   * local click state is otherwise preserved between signals.
   */
  foldSignal?: { open: boolean; token: number };
}

/** A node in the file-tree UI — folders may contain children; blobs do not. */
interface TreeNode {
  name: string;
  path: string;
  kind: 'tree' | 'blob';
  children: TreeNode[];
}

/**
 * Build a tree structure from the flat TreeEntry list. Folder rows are
 * synthesized from blob paths even if no explicit `tree` entry exists for
 * the folder (handles cases where Plan 11-02 filters dropped them).
 */
function buildTree(files: TreeEntry[], root_path: string): TreeNode {
  const root: TreeNode = {
    name: root_path || '/',
    path: root_path,
    kind: 'tree',
    children: [],
  };
  // Index nodes by path for fast lookup during insertion.
  const byPath = new Map<string, TreeNode>();
  byPath.set(root_path, root);

  // Sort files alphabetically for stable rendering.
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));

  for (const entry of sorted) {
    // Skip entries not under root_path.
    if (root_path && !entry.path.startsWith(`${root_path}/`) && entry.path !== root_path) {
      continue;
    }
    // Walk path segments, creating intermediate folder nodes as needed.
    const segments = entry.path.split('/');
    let current = root;
    let accum = '';
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      accum = accum ? `${accum}/${seg}` : seg;
      // Skip the root-path segment(s) since `root` already represents them.
      if (accum === root_path) {
        current = root;
        continue;
      }
      const existing = byPath.get(accum);
      if (existing) {
        current = existing;
        continue;
      }
      const isLeaf = i === segments.length - 1;
      const node: TreeNode = {
        name: seg,
        path: accum,
        kind: isLeaf ? entry.type : 'tree',
        children: [],
      };
      current.children.push(node);
      byPath.set(accum, node);
      current = node;
    }
  }

  return root;
}

export function CodeFileTree({
  project_id,
  files,
  root_path,
  owner,
  name,
  branch,
  onFileChanged,
  showNonRenderable = false,
  onOpenFile,
  onNewFile,
  activePath,
  onFileClosed,
  foldSignal,
}: CodeFileTreeProps) {
  // Phase 16 file-visibility feature (2026-05-26).
  const visibleFiles = useMemo(() => {
    if (showNonRenderable) return files;
    return files.filter((e) => {
      if (e.type !== 'blob') return true; // tree entries pass through (folders)
      return classifyFile(e.path, []) === 'renderable';
    });
  }, [files, showNonRenderable]);

  const grayedPaths = useMemo(() => {
    const out = new Set<string>();
    for (const e of files) {
      if (e.type !== 'blob') continue;
      if (classifyFile(e.path, []) === 'grayed') out.add(e.path);
    }
    return out;
  }, [files]);

  const tree = useMemo(
    () => buildTree(visibleFiles, root_path),
    [visibleFiles, root_path],
  );

  // ───────────────────────────────────────────────────────────────────────
  // Write-path state (Phase 12 Plan 12-06 T2). Gated on the v2-mode props
  // (owner/name/branch) being present AND useFilePermissions.canPush.
  // ───────────────────────────────────────────────────────────────────────
  const v2Mode = Boolean(owner && name && branch);
  const perm = useFilePermissions(project_id, branch ?? '');
  const canPush = v2Mode && perm.state === 'ready' && perm.canPush;

  // Selected-file git-blob sha (TreeEntry.sha) — needed for the Contents
  // PUT/DELETE the rename/delete write-path expects (RESEARCH Q9).
  const fileShaByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of files) {
      if (f.type === 'blob') map.set(f.path, f.sha);
    }
    return map;
  }, [files]);

  // Context-menu mount state — viewport coords from the onContextMenu event.
  const [contextMenu, setContextMenu] = useState<{
    path: string;
    sha: string;
    x: number;
    y: number;
  } | null>(null);

  // Rename modal mount state — opened from the context menu's Rename action.
  const [renameTarget, setRenameTarget] = useState<{
    fullPath: string;
    sha: string;
  } | null>(null);
  const [renameInFlight, setRenameInFlight] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  // Kept on screen while the modal fades out (v2.0.10 overlays).
  const shownRename = useLinger(renameTarget, OVERLAY_EXIT_MS).value;

  function handleEditClick(path: string) {
    if (!canPush) return;
    const sha = fileShaByPath.get(path);
    if (!sha) return;
    onOpenFile(path, { edit: true });
  }

  function handleContextMenu(ev: React.MouseEvent, path: string) {
    if (!canPush) return; // fall through to native browser menu in read-only mode
    const sha = fileShaByPath.get(path);
    if (!sha) return;
    ev.preventDefault();
    setContextMenu({ path, sha, x: ev.clientX, y: ev.clientY });
  }

  function handleRenameOpen() {
    if (!contextMenu) return;
    setRenameTarget({ fullPath: contextMenu.path, sha: contextMenu.sha });
    setContextMenu(null);
  }

  function handleFileDeleted(deletedPath: string) {
    if (onFileClosed) onFileClosed(deletedPath);
    if (onFileChanged) onFileChanged();
  }

  async function handleRenameConfirm(newFullPath: string) {
    if (!renameTarget) return;
    setRenameInFlight(true);
    setRenameError(null);
    try {
      const res = await fetch(`/api/projects/${project_id}/repo/file/write`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          old_path: renameTarget.fullPath,
          new_path: newFullPath,
          sha: renameTarget.sha,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        if (body.error === 'invalid_path') {
          // The route refused the new name (its isSafeRepoPath check).
          logRefusal('repo rename', res.status, body.error);
          setRenameError(REPO_TEXT.nameRefused);
        } else {
          setRenameError(bodyErrorText(body, res.status, COULD_NOT_SAVE, 'repo rename'));
        }
        setRenameInFlight(false);
        return;
      }
      // 200 — close the old path's tab (if open) and ask the parent to refetch.
      if (onFileClosed) onFileClosed(renameTarget.fullPath);
      setRenameTarget(null);
      setRenameInFlight(false);
      if (onFileChanged) onFileChanged();
    } catch (err) {
      logRefusal('repo rename', 'network', err instanceof Error ? err.message : String(err));
      setRenameError(COULD_NOT_SAVE);
      setRenameInFlight(false);
    }
  }

  // Section-scoped existing filenames for the rename modal (excludes the
  // file being renamed).
  const sectionExistingFilenames = useMemo(() => {
    if (!renameTarget) return [];
    const lastSlash = renameTarget.fullPath.lastIndexOf('/');
    const prefix = lastSlash >= 0 ? renameTarget.fullPath.slice(0, lastSlash + 1) : '';
    const currentFilename =
      lastSlash >= 0 ? renameTarget.fullPath.slice(lastSlash + 1) : renameTarget.fullPath;
    return files
      .filter((f) => f.type === 'blob' && f.path.startsWith(prefix))
      .map((f) => f.path.slice(prefix.length))
      .filter((n) => !n.includes('/') && n !== currentFilename);
  }, [files, renameTarget]);

  const renameSectionPathPrefix = useMemo(() => {
    if (!renameTarget) return '';
    const lastSlash = renameTarget.fullPath.lastIndexOf('/');
    return lastSlash >= 0 ? renameTarget.fullPath.slice(0, lastSlash + 1) : '';
  }, [renameTarget]);

  if (visibleFiles.length === 0) {
    return (
      <p style={{ padding: '4px 8px', color: '#A39C8F', fontSize: 12, lineHeight: '16px' }}>
        No files yet under {root_path || 'repo root'}.
      </p>
    );
  }

  return (
    <div>
      <TreeNodeRow
        node={tree}
        depth={0}
        selectedPath={activePath ?? null}
        onSelect={(p) => onOpenFile(p)}
        canPush={canPush}
        onEditClick={handleEditClick}
        onContextMenu={handleContextMenu}
        onNewFile={onNewFile}
        grayedPaths={grayedPaths}
        initiallyOpen
        foldSignal={foldSignal}
      />

      {/* Right-click context menu — portal-mounted by the component itself. */}
      {contextMenu && canPush && branch && (
        <FileContextMenu
          projectId={project_id}
          filePath={contextMenu.path}
          fileSha={contextMenu.sha}
          branch={branch}
          canPush={canPush}
          position={{ x: contextMenu.x, y: contextMenu.y }}
          onRename={handleRenameOpen}
          onDelete={handleFileDeleted}
          onDismiss={() => setContextMenu(null)}
        />
      )}

      {/* Rename modal — fired by the context menu's Rename action. */}
      {shownRename && (
        <RenameFileModal
          isOpen={renameTarget !== null}
          currentFullPath={shownRename.fullPath}
          sectionPathPrefix={renameSectionPathPrefix}
          existingFilenames={sectionExistingFilenames}
          submitting={renameInFlight}
          onConfirm={(newFullPath) => {
            void handleRenameConfirm(newFullPath);
          }}
          onCancel={() => {
            setRenameTarget(null);
            setRenameError(null);
          }}
        />
      )}

      {/* Rename failure surface. */}
      {renameError && (
        <div
          role="alert"
          style={{
            padding: '8px 12px',
            fontSize: 12, lineHeight: '16px',
            color: '#E08B7E',
            backgroundColor: '#2A1A1A',
            border: '1px solid #3A3A3A',
            marginTop: 8,
          }}
        >
          {renameError}
        </div>
      )}
    </div>
  );
}

interface TreeNodeRowProps {
  node: TreeNode;
  depth: number;
  selectedPath: string | null;
  onSelect: (path: string) => void;
  canPush: boolean;
  onEditClick: (path: string) => void;
  onContextMenu: (ev: React.MouseEvent, path: string) => void;
  onNewFile?: (folderPath: string) => void;
  grayedPaths: Set<string>;
  initiallyOpen?: boolean;
  foldSignal?: { open: boolean; token: number };
}

function TreeNodeRow({
  node,
  depth,
  selectedPath,
  onSelect,
  canPush,
  onEditClick,
  onContextMenu,
  onNewFile,
  grayedPaths,
  initiallyOpen,
  foldSignal,
}: TreeNodeRowProps) {
  const [open, setOpen] = useState(!!initiallyOpen);
  const [hovered, setHovered] = useState(false);

  // Expand/collapse-all: a token bump from the Explorer header forces this
  // folder open/closed. Runs on mount too, so folders that mount AFTER an
  // expand-all (their parent was just opened) inherit the expanded state.
  useEffect(() => {
    // Bridging a cross-component imperative signal (Explorer header buttons →
    // every folder row) genuinely needs an effect — this is not derivable
    // render state. Same pattern the codebase already uses for localStorage
    // hydration + the markdown collapse-all token.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (foldSignal && foldSignal.token > 0) setOpen(foldSignal.open);
  }, [foldSignal]);

  if (node.kind === 'blob') {
    const isSelected = selectedPath === node.path;
    const isGrayed = grayedPaths.has(node.path);
    return (
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onContextMenu={(ev) => {
          if (isGrayed) return;
          onContextMenu(ev, node.path);
        }}
        title={
          isGrayed ? 'File type not yet supported for inline view' : undefined
        }
        style={{
          display: 'flex',
          alignItems: 'center',
          width: '100%',
          backgroundColor: isSelected ? '#2E2E2E' : 'transparent',
          opacity: isGrayed ? 0.5 : 1,
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (isGrayed) return;
            onSelect(node.path);
          }}
          disabled={isGrayed}
          aria-disabled={isGrayed}
          style={{
            flex: 1,
            display: 'block',
            textAlign: 'left',
            paddingLeft: 8 + depth * 12,
            paddingRight: 8,
            paddingTop: 2,
            paddingBottom: 2,
            fontSize: 12, lineHeight: '16px',
            color: isSelected ? '#EFECE7' : '#A39C8F',
            backgroundColor: 'transparent',
            border: 'none',
            cursor: isGrayed ? 'not-allowed' : 'pointer',
            fontFamily:
              'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
            pointerEvents: isGrayed ? 'none' : undefined,
          }}
        >
          {node.name}
        </button>
        {/* Edit button — canPush + hover/selected, suppressed for grayed files. */}
        {!isGrayed && canPush && (hovered || isSelected) && (
          <button
            type="button"
            aria-label={`Edit ${node.name}`}
            onClick={(ev) => {
              ev.stopPropagation();
              onEditClick(node.path);
            }}
            style={{
              flexShrink: 0,
              marginRight: 4,
              padding: '0 8px',
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#EFECE7',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 2,
              cursor: 'pointer',
              lineHeight: '18px',
            }}
          >
            Edit
          </button>
        )}
      </div>
    );
  }

  // Folder row — expand/collapse + a hover "New file" affordance (VSCode-
  // style), then render children if open. The row is a flex container so the
  // new-file button can sit at the trailing edge without disturbing the
  // toggle's click target.
  return (
    <div>
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{ display: 'flex', alignItems: 'center', width: '100%' }}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          style={{
            flex: 1,
            display: 'block',
            textAlign: 'left',
            paddingLeft: 8 + depth * 12,
            paddingRight: 8,
            paddingTop: 2,
            paddingBottom: 2,
            fontSize: 12, lineHeight: '16px',
            color: '#EFECE7',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {open ? '▾' : '▸'} {node.name}
        </button>
        {canPush && onNewFile && hovered && (
          <button
            type="button"
            aria-label={`New file in ${node.name}`}
            title={`New file in ${node.name}`}
            onClick={(ev) => {
              ev.stopPropagation();
              onNewFile(node.path);
            }}
            style={{
              flexShrink: 0,
              marginRight: 4,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              padding: 0,
              color: '#A39C8F',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: 'pointer',
              lineHeight: 0,
            }}
          >
            <svg width="10" height="10" viewBox="0 0 11 11" fill="none" aria-hidden="true">
              <path d="M5.5 1 V10 M1 5.5 H10" stroke="currentColor" strokeWidth="1.1" />
            </svg>
          </button>
        )}
      </div>
      {open && (
        <div>
          {node.children.map((child) => (
            <TreeNodeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              onSelect={onSelect}
              canPush={canPush}
              onEditClick={onEditClick}
              onContextMenu={onContextMenu}
              onNewFile={onNewFile}
              grayedPaths={grayedPaths}
              foldSignal={foldSignal}
            />
          ))}
        </div>
      )}
    </div>
  );
}
