'use client';

/**
 * ContextFilesPanel — Phase 19 (PC-06 WIKI-07 / C-43), Plan 19-05 Task 1.
 *
 * Renders an issue's `context_files` list with DUAL SYNTAX (C-43):
 *   - a plain path entry  → passes through as an in-app link (→ onOpenFile).
 *   - a `[[wikilink]]` entry → parsed via `parseWikilinks`, resolved via
 *     `useWikilinkResolver`:
 *       · resolved  → link to the resolved path (→ onOpenFile).
 *       · unresolved → muted, non-navigating (T-19-13 spoof guard).
 *       · ambiguous  → opens the shared `DisambiguationPicker` (19-04).
 *
 * Dark palette per 19-PATTERNS S10.
 *
 * v2.0.6 — CONTROLLED / client-side. The panel no longer POSTs to the
 * `/context-files` route on attach. Instead it is a pure presentational surface
 * over a `string[]` the PARENT owns:
 *   - `onAdd(path)`    → enables the add field (RepoPathInput autocomplete over
 *                        repo paths); the parent appends to its draft.
 *   - `onRemove(path)` → enables a × on each entry; the parent drops it.
 * Both are LOCAL draft mutations — persistence happens when the parent saves.
 * With neither callback the panel is read-only (e.g. a timeline mount).
 */

import { useEffect, useMemo, useState } from 'react';
import { parseWikilinks } from '@/lib/wikilink/parse';
import { useWikilinkResolver } from '@/hooks/useWikilinkResolver';
import { useRepoPaths } from '@/hooks/useRepoPaths';
import RepoPathInput from '@/components/inbox/RepoPathInput';
import DisambiguationPicker from '@/components/wikilink/DisambiguationPicker';
import { COUNT, tooManyMessage } from '@/lib/limits';
import RepoFileLink, { type RepoFileState } from '@/components/links/RepoFileLink';

const WIKILINK_ENTRY_RE = /^\s*\[\[.*\]\]\s*$/;

interface ContextFilesPanelProps {
  project_id: string;
  contextFiles: string[];
  onOpenFile?: (path: string) => void;
  /**
   * Add a repo-relative path (v2.0.6: LOCAL draft mutation — no network). When
   * provided, renders the RepoPathInput add field with repo-path autocomplete.
   */
  onAdd?: (path: string) => void;
  /**
   * Remove a path (LOCAL draft mutation). When provided, renders a × on each
   * entry.
   */
  onRemove?: (path: string) => void;
  /**
   * v2.0.10 (row 8): whether a path opens in TeamSync (the repo holds it), as
   * the issue view's lazy check knows it. Absent: every entry is a link.
   */
  fileState?: (path: string) => RepoFileState;
}

const FILE_LINK_CLASS = 'text-xs text-[#5B9BD5] underline break-all text-left hover:text-[#EFECE7] min-w-0 truncate';
/** A file with no page, in the demo copy: plain text (no link color, no underline). */
const FILE_TEXT_CLASS = 'text-xs text-[#A39C8F] break-all text-left min-w-0 truncate';
const unchecked = (): RepoFileState => 'pending';

interface PickerState {
  open: boolean;
  target: string;
  paths: string[];
}

export default function ContextFilesPanel({
  project_id,
  contextFiles,
  onOpenFile,
  onAdd,
  onRemove,
  fileState = unchecked,
}: ContextFilesPanelProps) {
  const { resolve, prewarm } = useWikilinkResolver(project_id);
  // Repo file-path list for the add autocomplete (degrades to [] — a non-git
  // project / access hiccup just yields a plain text field). Only fetched when
  // the add affordance is enabled.
  const { paths: repoPaths, loading: repoPathsLoading } = useRepoPaths(project_id);
  const [picker, setPicker] = useState<PickerState>({
    open: false,
    target: '',
    paths: [],
  });

  // The set of wikilink targets present in the list — prewarm them so the first
  // resolved paint is correct (the synchronous `resolve` would otherwise return
  // provisional 'unresolved' on the cold render).
  const targets = useMemo(() => {
    const out: string[] = [];
    for (const entry of contextFiles) {
      if (WIKILINK_ENTRY_RE.test(entry)) {
        const toks = parseWikilinks(entry);
        if (toks.length > 0) out.push(toks[0].target);
      }
    }
    return out;
  }, [contextFiles]);

  useEffect(() => {
    if (targets.length > 0) void prewarm(targets);
  }, [targets, prewarm]);

  return (
    <div>
      <span className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block">
        Context files
      </span>
      {contextFiles.length === 0 ? (
        <p className="text-xs text-[#5A5A5A]">None</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {contextFiles.map((entry) => (
            <li key={entry} className="flex items-center justify-between gap-2">
              {renderEntry(entry)}
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove ${entry}`}
                  onClick={() => onRemove(entry)}
                  className="flex-shrink-0 text-[#A39C8F] hover:text-[#EFECE7] leading-none text-sm"
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {onAdd && (
        <div className="mt-2">
          {/* An issue keeps at most COUNT.contextFiles paths: the field closes there. */}
          <RepoPathInput
            paths={repoPaths}
            loading={repoPathsLoading}
            exclude={contextFiles}
            onAdd={(p) => {
              if (contextFiles.length < COUNT.contextFiles) onAdd(p);
            }}
            disabled={contextFiles.length >= COUNT.contextFiles}
            error={
              contextFiles.length >= COUNT.contextFiles
                ? tooManyMessage('An issue', COUNT.contextFiles, 'context files')
                : null
            }
            idBase="ctx-attach"
          />
        </div>
      )}

      <DisambiguationPicker
        open={picker.open}
        target={picker.target}
        paths={picker.paths}
        onSelect={(p) => onOpenFile?.(p)}
        onClose={() => setPicker((s) => ({ ...s, open: false }))}
      />
    </div>
  );

  function renderEntry(entry: string) {
    // Plain path entry → pass through. v2.0.10 (row 8, C2): it opens the Repo
    // tab at the file when the repo holds it, else GitHub; in the demo copy a
    // file the sample repo doesn't hold is plain text with the demo toast
    // (RepoFileLink). `context-file` + `data-path` are the release check's hooks.
    if (!WIKILINK_ENTRY_RE.test(entry)) {
      return (
        <RepoFileLink
          path={entry}
          state={fileState(entry)}
          onOpen={() => onOpenFile?.(entry)}
          testId="context-file"
          className={FILE_LINK_CLASS}
          plainClassName={FILE_TEXT_CLASS}
        >
          {entry}
        </RepoFileLink>
      );
    }

    // [[wikilink]] entry → parse + resolve.
    const toks = parseWikilinks(entry);
    const target = toks[0]?.target ?? '';
    const display = toks[0]?.alias ?? target;
    const resolution = resolve(target);

    if (resolution.kind === 'resolved') {
      const resolvedPath = resolution.path;
      return (
        <RepoFileLink
          path={resolvedPath}
          state={fileState(resolvedPath)}
          onOpen={() => onOpenFile?.(resolvedPath)}
          testId="context-file"
          className={FILE_LINK_CLASS}
          plainClassName={FILE_TEXT_CLASS}
        >
          {display}
        </RepoFileLink>
      );
    }

    if (resolution.kind === 'ambiguous') {
      const paths = resolution.paths;
      return (
        <button
          type="button"
          onClick={() => setPicker({ open: true, target, paths })}
          className="text-xs text-[#5B9BD5] break-all text-left hover:text-[#EFECE7] min-w-0 truncate"
          style={{ textDecoration: 'underline dotted' }}
          title={`Multiple notes named "${target}"`}
          data-testid="context-file"
          data-path={target}
          data-link="ambiguous"
        >
          {display}
        </button>
      );
    }

    // unresolved → muted, non-navigating (T-19-13).
    return (
      <span
        className="text-xs text-[#A39C8F] break-all min-w-0 truncate"
        style={{ textDecoration: 'underline dashed' }}
        title="Unresolved note"
        data-testid="context-file"
        data-path={target}
        data-link="unresolved"
      >
        {display}
      </span>
    );
  }
}
