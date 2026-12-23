'use client';

/**
 * RepoWorkbench — VSCode-like two-pane shell for the REPO tab (a layout
 * reorganization of ProjectRepoView's former vertical section stack).
 *
 * Interpretation of the "MCA Parser tab structure"
 * (a sibling project — `EntityTabs.tsx` + `EntityFrame.tsx`):
 * the parser puts a VSCode-style OPEN-ITEMS tab strip over a content pane —
 * each open item is a tab (status dot, name, close ×) with click-to-switch,
 * horizontal overflow scroll, and active-tab auto-scroll-into-view. This
 * component adapts that pattern to FILES, translated to team-sync's inline-
 * style + hardcoded-hex palette (sibling-project tokens → hex: --ivory #EFECE7,
 * --stone #A39C8F, --charcoal #232323/#1C1C1C, --smoke #2E2E2E, --ash
 * #383838, hover #B8B0A2). It does NOT use react-router or a global store —
 * open-files state is LOCAL React state scoped to this subtree.
 *
 * Included from EntityTabs: open-file tabs, active highlight, close (×),
 * horizontal overflow scroll + scroll-active-into-view, README-open-by-
 * default, drag-to-reorder (native HTML5 DnD), and a right-click tab context
 * menu (Close / Close others / Close to the right / Close all / Copy path).
 * Still omitted (not core to a repo file viewer; can be added later):
 * pin/unpin, "+" open picker, and the overflow chevron dropdown. File-level
 * Rename/Delete stay on the tree (CodeFileTree) where they are contextually
 * anchored.
 *
 * Layout:
 *   - LEFT  = persistent explorer: README + docs leaves, one CodeFileTree
 *             per `file_tree` section, and a leaf per outreach section.
 *   - RIGHT = open-files tab strip over a bounded, independently-scrolling
 *             content region (README shown by default).
 *
 * Scroll containment (stated goal): the content region is height-bounded
 * (WORKBENCH_HEIGHT) with overflow:auto + minHeight:0, and FileContentPane's
 * CodeMirror caps its own height — so a long file scrolls WITHIN the pane
 * and never grows the page.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { RenderedSection } from '@/lib/github/conventions';
import type { TreeEntry } from '@/models/RepoCache';
import type { WikilinkResolution } from '@/lib/wikilink/resolve';
import { CodeFileTree } from './CodeFileTree';
import { CodeFileEditor } from './CodeFileEditor';
import { FileContentPane } from './FileContentPane';
import { NewFileModal } from './NewFileModal';
import { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useLinger } from '@/hooks/usePresence';
import { ContactsGrid } from './ContactsGrid';
import { InteractionsTimeline } from './InteractionsTimeline';
import { NotesList } from './NotesList';

/** An open content tab (VSCode open-items analog). */
type OpenDoc =
  | { key: string; kind: 'file'; path: string; label: string; sha?: string; edit?: boolean }
  | { key: string; kind: 'section'; sectionName: string; label: string }
  | { key: string; kind: 'new-file'; path: string; label: string };

interface RepoWorkbenchProps {
  project_id: string;
  owner: string;
  name: string;
  default_branch?: string;
  sections: RenderedSection[];
  canPush: boolean;
  showNonRenderable: boolean;
  resolveWikilink: (target: string) => WikilinkResolution;
  /** Bubble a "please refresh" prompt after a write-path operation. */
  onStructureChanged: () => void;
  /**
   * v2.0.10 (row 8, C2: "Repo tab at that file"): a file to open as the active
   * tab, from the page URL's `?file=` or an issue's context file. Opened on
   * mount, and again whenever `seq` changes.
   */
  openRequest?: { path: string; seq: number } | null;
}

/**
 * Bounded workbench height. Viewport-relative so the panes fill the REPO
 * tab; the exact offset need not be pixel-perfect — the containment
 * guarantee (bounded height + overflow:auto) holds regardless.
 */
const WORKBENCH_HEIGHT = 'calc(100vh - 220px)';

const WORKBENCH_STYLE = `
.repo-wb { display: flex; flex-direction: row; gap: 16px; }
.repo-wb-nav { width: 264px; flex-shrink: 0; }
@media (max-width: 768px) {
  .repo-wb { flex-direction: column; }
  .repo-wb-nav { width: auto; max-height: 200px; }
}
`;

const README_PATH = 'README.md';

function basename(p: string): string {
  const b = p.slice(p.lastIndexOf('/') + 1);
  return b || p;
}

// ── Pure tab-strip helpers (exported for unit tests) ──────────────────────────

/**
 * Immutably move the item at `from` to index `to` (array-move). Used by the
 * open-files drag-reorder drop handler. Out-of-range / no-op moves return a
 * shallow copy unchanged so callers can `setState` unconditionally.
 */
export function moveItem<T>(arr: readonly T[], from: number, to: number): T[] {
  const next = arr.slice();
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= next.length ||
    to >= next.length
  ) {
    return next;
  }
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Which tabs survive a context-menu close action. */
export type TabCloseMode = 'this' | 'others' | 'all' | 'right';

/**
 * Compute the surviving tabs for a context-menu close action relative to
 * `targetKey`. Pure over any `{ key }`-bearing item so it can be unit-tested
 * without the full OpenDoc shape. An unknown target returns a copy unchanged.
 */
export function keepTabs<T extends { key: string }>(
  docs: readonly T[],
  targetKey: string,
  mode: TabCloseMode,
): T[] {
  const idx = docs.findIndex((d) => d.key === targetKey);
  if (idx === -1) return docs.slice();
  switch (mode) {
    case 'this':
      return docs.filter((d) => d.key !== targetKey);
    case 'others':
      return docs.filter((d) => d.key === targetKey);
    case 'all':
      return [];
    case 'right':
      return docs.slice(0, idx + 1);
  }
}

/**
 * Resolve the active tab key AFTER a close: keep the previously-active tab if
 * it survived, otherwise fall back to the last surviving tab (or null when
 * none remain). Keeping active-by-key means a reorder never needs this — only
 * a removal can invalidate the active key.
 */
export function resolveActiveAfterClose<T extends { key: string }>(
  survivors: readonly T[],
  prevActiveKey: string | null,
): string | null {
  if (prevActiveKey && survivors.some((d) => d.key === prevActiveKey)) {
    return prevActiveKey;
  }
  return survivors.length > 0 ? survivors[survivors.length - 1].key : null;
}

export function RepoWorkbench({
  project_id,
  owner,
  name,
  default_branch,
  sections,
  canPush,
  showNonRenderable,
  resolveWikilink,
  onStructureChanged,
  openRequest,
}: RepoWorkbenchProps) {
  const overviewSection = useMemo(
    () => sections.find((s) => s.render === 'overview'),
    [sections],
  );
  const sectionByName = useMemo(() => {
    const m = new Map<string, RenderedSection>();
    for (const s of sections) m.set(s.name, s);
    return m;
  }, [sections]);

  // Editable git-blob sha map — built ONLY from file_tree sections so
  // README / docs stay view-only (matching the pre-reorg surface). Presence
  // of a sha + canPush is what gates the Edit affordance downstream.
  const editableShaByPath = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sections) {
      if (s.render !== 'file_tree') continue;
      for (const f of s.files) if (f.type === 'blob') m.set(f.path, f.sha);
    }
    return m;
  }, [sections]);

  // README opens by default (the `overview` section's file). Falls back to
  // no active tab when there is no overview (e.g. some outreach projects) —
  // the explorer is then the entry point.
  // v2.0.10 (row 8): a file asked for (`?file=`, an issue's context file)
  // opens beside it as the active tab.
  const [openDocs, setOpenDocs] = useState<OpenDoc[]>(() => {
    const docs: OpenDoc[] = overviewSection
      ? [{ key: `file:${README_PATH}`, kind: 'file', path: README_PATH, label: 'README' }]
      : [];
    const asked = openRequest?.path;
    if (asked && !docs.some((d) => d.key === `file:${asked}`)) {
      docs.push({ key: `file:${asked}`, kind: 'file', path: asked, label: basename(asked), sha: editableShaByPath.get(asked) });
    }
    return docs;
  });
  const [activeKey, setActiveKey] = useState<string | null>(
    openRequest?.path ? `file:${openRequest.path}` : overviewSection ? `file:${README_PATH}` : null,
  );
  const [openedSeq, setOpenedSeq] = useState(openRequest?.seq ?? 0);

  // NewFileModal mount state (write-path). `sectionPathPrefix` has a trailing
  // '/' (or '' for repo root); the modal composes the full path on Create.
  const [newFileTarget, setNewFileTarget] = useState<{
    sectionPathPrefix: string;
    existingFilenames: string[];
  } | null>(null);
  // Kept on screen while the modal fades out (v2.0.10 overlays).
  const shownNewFile = useLinger(newFileTarget, OVERLAY_EXIT_MS).value;

  // Drag-to-reorder state (native HTML5 DnD). `dragKey` is the tab being
  // dragged; `dragOverKey` is the tab currently under the pointer (drives the
  // drop-target indicator). Both clear on drop / dragend.
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  // Right-click tab context menu mount state (viewport coords + the tab key).
  const [tabMenu, setTabMenu] = useState<{
    key: string;
    x: number;
    y: number;
  } | null>(null);

  // Expand/collapse-all signal broadcast to every CodeFileTree. A token bump
  // applies `open` to all folder rows; folders keep their own click state
  // between signals.
  const [foldSignal, setFoldSignal] = useState<{ open: boolean; token: number }>({
    open: true,
    token: 0,
  });
  const hasTree = useMemo(
    () => sections.some((s) => s.render === 'file_tree'),
    [sections],
  );

  const activeFilePath =
    activeKey && activeKey.startsWith('file:') ? activeKey.slice('file:'.length) : null;

  // ── Open / close / activate ─────────────────────────────────────────────
  function openFile(path: string, opts?: { edit?: boolean }) {
    const key = `file:${path}`;
    const existing = openDocs.find((d) => d.key === key);
    if (!existing) {
      const sha = editableShaByPath.get(path);
      setOpenDocs((prev) => [
        ...prev,
        { key, kind: 'file', path, label: basename(path), sha, edit: opts?.edit },
      ]);
    }
    setActiveKey(key);
  }

  // In-app wikilink navigation (the WIKI v2.2 deep-link, pulled forward to
  // v2.0.3): open the resolved target as a workbench file tab instead of the
  // external GitHub blob. Heading-anchor scroll is a future enhancement.
  function navigateWikilink(path: string) {
    openFile(path);
  }

  // v2.0.10 (row 8): a new request while the workbench is open (a link on
  // this page to a file in this repo) opens that file too, keeping the other
  // tabs. Adjusted during render, React's pattern for state that follows a prop.
  if (openRequest && openRequest.seq !== openedSeq) {
    setOpenedSeq(openRequest.seq);
    openFile(openRequest.path);
  }

  function openSection(section: RenderedSection) {
    const key = `section:${section.name}`;
    if (!openDocs.some((d) => d.key === key)) {
      setOpenDocs((prev) => [
        ...prev,
        { key, kind: 'section', sectionName: section.name, label: section.name },
      ]);
    }
    setActiveKey(key);
  }

  function closeDoc(key: string) {
    const idx = openDocs.findIndex((d) => d.key === key);
    if (idx === -1) return;
    const closed = openDocs[idx];
    const next = openDocs.filter((d) => d.key !== key);
    setOpenDocs(next);
    if (activeKey === key) {
      setActiveKey(next.length === 0 ? null : next[Math.min(idx, next.length - 1)].key);
    }
    // Closing a create-new-file tab is a cancel — prompt a refresh so a
    // just-created blob (if any save landed) can be re-pulled.
    if (closed.kind === 'new-file') onStructureChanged();
  }

  // CodeFileTree asks us to close a tab when its file is deleted/renamed.
  function closeFileByPath(path: string) {
    closeDoc(`file:${path}`);
  }

  // ── Tab drag-reorder ──────────────────────────────────────────────────────
  // On drop, move the dragged tab to the drop target's slot. activeKey is
  // tracked by key, so reordering never disturbs which tab is active.
  function reorderTabs(fromKey: string, toKey: string) {
    if (fromKey === toKey) return;
    const from = openDocs.findIndex((d) => d.key === fromKey);
    const to = openDocs.findIndex((d) => d.key === toKey);
    if (from === -1 || to === -1) return;
    setOpenDocs((prev) => moveItem(prev, from, to));
  }

  // ── Tab context-menu close actions ────────────────────────────────────────
  // "this" reuses closeDoc (neighbor-focus semantics); others/all/right go
  // through the pure helpers so active-tab tracking + new-file refresh prompts
  // stay consistent.
  function closeTabsFrom(targetKey: string, mode: TabCloseMode) {
    if (mode === 'this') {
      closeDoc(targetKey);
      return;
    }
    const survivors = keepTabs(openDocs, targetKey, mode);
    const survivorKeys = new Set(survivors.map((d) => d.key));
    const closedNewFile = openDocs.some(
      (d) => !survivorKeys.has(d.key) && d.kind === 'new-file',
    );
    setOpenDocs(survivors);
    setActiveKey(resolveActiveAfterClose(survivors, activeKey));
    if (closedNewFile) onStructureChanged();
  }

  // ── New-file write-path ─────────────────────────────────────────────────
  function openNewFile(sectionPath: string, sectionFiles: TreeEntry[]) {
    const prefix = sectionPath ? `${sectionPath}/` : '';
    const existingFilenames = sectionFiles
      .filter((f) => f.type === 'blob')
      .map((f) => (f.path.startsWith(prefix) ? f.path.slice(prefix.length) : f.path))
      .filter((n) => !n.includes('/'));
    setNewFileTarget({ sectionPathPrefix: prefix, existingFilenames });
  }

  function handleNewFileCreate(fullPath: string) {
    setNewFileTarget(null);
    const key = `new:${fullPath}`;
    if (!openDocs.some((d) => d.key === key)) {
      setOpenDocs((prev) => [
        ...prev,
        { key, kind: 'new-file', path: fullPath, label: basename(fullPath) },
      ]);
    }
    setActiveKey(key);
  }

  // ── Tab strip: keep the active tab scrolled into view (EntityTabs parity) ─
  const tabScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tabScrollRef.current;
    if (!el || !activeKey) return;
    const safe =
      typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(activeKey) : activeKey;
    el.querySelector<HTMLElement>(`[data-tabkey="${safe}"]`)?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  }, [activeKey, openDocs.length]);

  return (
    <div className="repo-wb" style={{ height: WORKBENCH_HEIGHT, minHeight: 460 }}>
      <style>{WORKBENCH_STYLE}</style>

      {/* ── LEFT PANE — persistent explorer ──────────────────────────── */}
      <aside
        className="repo-wb-nav"
        style={{
          border: '1px solid #2E2E2E',
          backgroundColor: '#161616',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            borderBottom: '1px solid #2E2E2E',
            position: 'sticky',
            top: 0,
            backgroundColor: '#161616',
            zIndex: 1,
          }}
        >
          <span
            style={{
              flex: 1,
              fontSize: 10, lineHeight: '14px',
              fontWeight: 600,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: '#A39C8F',
            }}
          >
            Explorer
          </span>
          {hasTree && (
            <>
              <FoldMiniButton
                mode="expand"
                onClick={() =>
                  setFoldSignal((s) => ({ open: true, token: s.token + 1 }))
                }
              />
              <FoldMiniButton
                mode="collapse"
                onClick={() =>
                  setFoldSignal((s) => ({ open: false, token: s.token + 1 }))
                }
              />
            </>
          )}
        </div>

        <div style={{ padding: 6 }}>
          {sections.length === 0 && (
            <div style={{ padding: 8, fontSize: 12, lineHeight: '16px', color: '#A39C8F' }}>
              Nothing to show.
            </div>
          )}

          {sections.map((section) => {
            const newFileAction =
              canPush && section.render !== 'overview' ? (
                <NewFileMiniButton
                  onClick={() => openNewFile(section.path, section.files)}
                />
              ) : null;

            // Overview → single README leaf.
            if (section.render === 'overview') {
              return (
                <div key={section.name} style={{ marginBottom: 8 }}>
                  <GroupHeader label={section.name} />
                  <LeafRow
                    label="README"
                    active={activeKey === `file:${README_PATH}`}
                    onClick={() => openFile(README_PATH)}
                  />
                </div>
              );
            }

            // file_tree → the adapted CodeFileTree explorer.
            if (section.render === 'file_tree') {
              return (
                <div key={section.name} style={{ marginBottom: 8 }}>
                  <GroupHeader label={section.name} action={newFileAction} />
                  <CodeFileTree
                    project_id={project_id}
                    files={section.files}
                    root_path={section.path}
                    owner={owner}
                    name={name}
                    branch={default_branch}
                    showNonRenderable={showNonRenderable}
                    onOpenFile={openFile}
                    onNewFile={
                      canPush
                        ? (folderPath) => openNewFile(folderPath, section.files)
                        : undefined
                    }
                    activePath={activeFilePath}
                    onFileClosed={closeFileByPath}
                    onFileChanged={onStructureChanged}
                    foldSignal={foldSignal}
                  />
                </div>
              );
            }

            // docs_accordion → each doc file as a markdown leaf.
            if (section.render === 'docs_accordion') {
              const docFiles = section.files.filter((f) => f.type === 'blob');
              return (
                <div key={section.name} style={{ marginBottom: 8 }}>
                  <GroupHeader label={section.name} action={newFileAction} />
                  {docFiles.length === 0 ? (
                    <div style={{ padding: '4px 8px', fontSize: 12, lineHeight: '16px', color: '#A39C8F' }}>
                      No docs yet.
                    </div>
                  ) : (
                    docFiles.map((f) => (
                      <LeafRow
                        key={f.path}
                        label={basename(f.path)}
                        active={activeKey === `file:${f.path}`}
                        onClick={() => openFile(f.path)}
                      />
                    ))
                  )}
                </div>
              );
            }

            // Outreach sections → a single leaf opening the aggregate view.
            return (
              <div key={section.name} style={{ marginBottom: 8 }}>
                <GroupHeader label={section.name} action={newFileAction} />
                <LeafRow
                  label={`Open ${section.name}`}
                  active={activeKey === `section:${section.name}`}
                  onClick={() => openSection(section)}
                />
              </div>
            );
          })}
        </div>
      </aside>

      {/* ── RIGHT PANE — tab strip + bounded content region ──────────── */}
      <section
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid #2E2E2E',
          backgroundColor: '#1C1C1C',
        }}
      >
        {/* Open-files tab strip. */}
        <div
          role="tablist"
          ref={tabScrollRef}
          style={{
            display: 'flex',
            alignItems: 'stretch',
            gap: 2,
            flexShrink: 0,
            borderBottom: '1px solid #2E2E2E',
            backgroundColor: '#161616',
            overflowX: 'auto',
          }}
        >
          {openDocs.length === 0 && (
            <div style={{ padding: '9px 12px', fontSize: 12, lineHeight: '16px', color: '#A39C8F' }}>
              No open files
            </div>
          )}
          {openDocs.map((doc) => {
            const isActive = doc.key === activeKey;
            const isDragging = doc.key === dragKey;
            const isDropTarget =
              dragOverKey === doc.key && dragKey !== null && dragKey !== doc.key;
            return (
              <div
                key={doc.key}
                data-tabkey={doc.key}
                role="tab"
                aria-selected={isActive}
                draggable
                onClick={() => setActiveKey(doc.key)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTabMenu({ key: doc.key, x: e.clientX, y: e.clientY });
                }}
                onDragStart={(e) => {
                  setDragKey(doc.key);
                  e.dataTransfer.effectAllowed = 'move';
                  // Firefox requires data to be set for the drag to fire.
                  try {
                    e.dataTransfer.setData('text/plain', doc.key);
                  } catch {
                    /* some browsers restrict setData outside user-init drag */
                  }
                }}
                onDragOver={(e) => {
                  if (!dragKey) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverKey !== doc.key) setDragOverKey(doc.key);
                }}
                onDragLeave={() => {
                  if (dragOverKey === doc.key) setDragOverKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragKey) reorderTabs(dragKey, doc.key);
                  setDragKey(null);
                  setDragOverKey(null);
                }}
                onDragEnd={() => {
                  setDragKey(null);
                  setDragOverKey(null);
                }}
                title={docTitle(doc)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  flexShrink: 0,
                  maxWidth: 220,
                  padding: '8px 10px',
                  cursor: 'pointer',
                  opacity: isDragging ? 0.4 : 1,
                  borderBottom: isActive
                    ? '2px solid #EFECE7'
                    : '2px solid transparent',
                  // Drop-target indicator — a left insert bar where the tab
                  // will land.
                  boxShadow: isDropTarget ? 'inset 2px 0 0 0 #EFECE7' : undefined,
                  backgroundColor: isActive ? '#232323' : 'transparent',
                }}
              >
                <span
                  className="text-xs uppercase tracking-widest"
                  style={{
                    color: isActive ? '#EFECE7' : '#A39C8F',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {doc.label}
                </span>
                <button
                  type="button"
                  aria-label={`Close ${doc.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeDoc(doc.key);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 2,
                    borderRadius: 2,
                    color: '#A39C8F',
                    flexShrink: 0,
                    lineHeight: 0,
                  }}
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <path
                      d="M2 2 L8 8 M8 2 L2 8"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>

        {/* Bounded, independently-scrolling content region. */}
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 16 }}>
          {renderActive()}
        </div>
      </section>

      {/* NewFileModal — write-path create flow. */}
      {shownNewFile && (
        <NewFileModal
          isOpen={newFileTarget !== null}
          sectionPathPrefix={shownNewFile.sectionPathPrefix}
          existingFilenames={shownNewFile.existingFilenames}
          onCreate={handleNewFileCreate}
          onCancel={() => setNewFileTarget(null)}
        />
      )}

      {/* Right-click tab context menu. */}
      {tabMenu &&
        (() => {
          const idx = openDocs.findIndex((d) => d.key === tabMenu.key);
          if (idx === -1) return null;
          const doc = openDocs[idx];
          const hasOthers = openDocs.length > 1;
          const hasRight = idx < openDocs.length - 1;
          return (
            <TabContextMenu
              x={tabMenu.x}
              y={tabMenu.y}
              hasOthers={hasOthers}
              hasRight={hasRight}
              copyPath={docTitle(doc)}
              onClose={() => closeTabsFrom(tabMenu.key, 'this')}
              onCloseOthers={() => closeTabsFrom(tabMenu.key, 'others')}
              onCloseRight={() => closeTabsFrom(tabMenu.key, 'right')}
              onCloseAll={() => closeTabsFrom(tabMenu.key, 'all')}
              onDismiss={() => setTabMenu(null)}
            />
          );
        })()}
    </div>
  );

  // ── Active-document content dispatch ──────────────────────────────────
  function renderActive(): ReactNode {
    if (activeKey === null) {
      return (
        <div style={{ padding: 8, color: '#A39C8F', fontSize: 13, lineHeight: '18px' }}>
          Select a file from the explorer to view it.
        </div>
      );
    }
    const doc = openDocs.find((d) => d.key === activeKey);
    if (!doc) return null;

    if (doc.kind === 'file') {
      return (
        <FileContentPane
          key={doc.key}
          projectId={project_id}
          owner={owner}
          name={name}
          branch={default_branch}
          path={doc.path}
          sha={doc.sha}
          canPush={canPush}
          initialEdit={doc.edit}
          resolveWikilink={resolveWikilink}
          onWikilinkNavigate={navigateWikilink}
          onFileChanged={onStructureChanged}
        />
      );
    }

    if (doc.kind === 'new-file') {
      if (!default_branch) return null;
      return (
        <CodeFileEditor
          projectId={project_id}
          repo={{ owner, name }}
          branch={default_branch}
          filePath={doc.path}
          initialContent=""
          initialSha=""
          themeMode="dark"
          onClose={() => closeDoc(doc.key)}
        />
      );
    }

    // Section (outreach aggregate views).
    const section = sectionByName.get(doc.sectionName);
    if (!section) return null;
    const filePaths = section.files.map((f) => f.path);
    switch (section.render) {
      case 'contacts_grid':
        return <ContactsGrid project_id={project_id} contact_paths={filePaths} />;
      case 'interactions_timeline':
        return (
          <InteractionsTimeline project_id={project_id} interaction_paths={filePaths} />
        );
      case 'notes_list':
        return <NotesList project_id={project_id} note_paths={filePaths} />;
      default:
        return null;
    }
  }
}

function docTitle(doc: OpenDoc): string {
  if (doc.kind === 'file' || doc.kind === 'new-file') return doc.path;
  return doc.label;
}

/** Explorer group header — muted uppercase label + optional right action. */
function GroupHeader({ label, action }: { label: string; action?: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 8px 2px',
      }}
    >
      <span
        style={{
          flex: 1,
          fontSize: 10, lineHeight: '14px',
          fontWeight: 600,
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          color: '#A39C8F',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
      {action}
    </div>
  );
}

/** A clickable explorer leaf (README / docs file / outreach section). */
function LeafRow({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        paddingLeft: 20,
        paddingRight: 8,
        paddingTop: 2,
        paddingBottom: 2,
        fontSize: 12, lineHeight: '16px',
        color: active ? '#EFECE7' : '#A39C8F',
        backgroundColor: active ? '#2E2E2E' : 'transparent',
        border: 'none',
        borderRadius: 3,
        cursor: 'pointer',
        fontFamily:
          'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </button>
  );
}

/** Small "+ New file" affordance for a section's explorer group header. */
function NewFileMiniButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="New file"
      title="New file"
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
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
  );
}

/** Expand-all / collapse-all affordance for the Explorer header. */
function FoldMiniButton({
  mode,
  onClick,
}: {
  mode: 'expand' | 'collapse';
  onClick: () => void;
}) {
  const label = mode === 'expand' ? 'Expand all' : 'Collapse all';
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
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
      {/* Two stacked chevrons: pointing down = expand, up = collapse. */}
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
        <path
          d={
            mode === 'expand'
              ? 'M2 2 L5 5 L8 2 M2 5.5 L5 8.5 L8 5.5'
              : 'M2 4.5 L5 1.5 L8 4.5 M2 8 L5 5 L8 8'
          }
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/**
 * Right-click context menu for an open-file tab (EntityTabs parity). Portal-
 * mounted to body so it can extend past the tab strip's overflow clip.
 * Dismissal: click-outside, Esc, or after any action fires. "Close others" /
 * "Close to the right" self-disable when there is nothing to act on.
 */
function TabContextMenu({
  x,
  y,
  hasOthers,
  hasRight,
  copyPath,
  onClose,
  onCloseOthers,
  onCloseRight,
  onCloseAll,
  onDismiss,
}: {
  x: number;
  y: number;
  hasOthers: boolean;
  hasRight: boolean;
  copyPath: string;
  onClose: () => void;
  onCloseOthers: () => void;
  onCloseRight: () => void;
  onCloseAll: () => void;
  onDismiss: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(ev: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        onDismiss();
      }
    }
    function handleKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') onDismiss();
    }
    // Defer binding one tick so the opening right-click doesn't self-dismiss.
    const t = setTimeout(() => {
      document.addEventListener('mousedown', handleClick);
      document.addEventListener('keydown', handleKey);
    }, 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [onDismiss]);

  function run(action: () => void) {
    action();
    onDismiss();
  }

  function handleCopyPath() {
    try {
      void navigator.clipboard?.writeText(copyPath);
    } catch {
      /* clipboard may be unavailable (insecure context) — best-effort. */
    }
    onDismiss();
  }

  const menu = (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Tab context menu"
      style={{
        position: 'fixed',
        top: y,
        left: x,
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
      <TabMenuItem label="Close" onClick={() => run(onClose)} />
      <TabMenuItem
        label="Close others"
        disabled={!hasOthers}
        onClick={() => run(onCloseOthers)}
      />
      <TabMenuItem
        label="Close to the right"
        disabled={!hasRight}
        onClick={() => run(onCloseRight)}
      />
      <TabMenuItem label="Close all" onClick={() => run(onCloseAll)} />
      <div style={{ height: 1, backgroundColor: '#2E2E2E', margin: '4px 0' }} />
      <TabMenuItem label="Copy path" onClick={handleCopyPath} />
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(menu, document.body);
}

/** A single tab-context-menu row (button). Disabled rows are non-interactive. */
function TabMenuItem({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '6px 10px',
        fontSize: 12, lineHeight: '16px',
        color: disabled ? '#5A554C' : '#EFECE7',
        backgroundColor: 'transparent',
        border: 'none',
        borderRadius: 2,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
      onMouseEnter={(e) => {
        if (!disabled) e.currentTarget.style.backgroundColor = '#2E2E2E';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = 'transparent';
      }}
    >
      {label}
    </button>
  );
}

export default RepoWorkbench;
