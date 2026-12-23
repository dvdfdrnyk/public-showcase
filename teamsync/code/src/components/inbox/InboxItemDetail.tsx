'use client';

/**
 * InboxItemDetail — detail view for a single Issue (Phase 17 PC-03).
 *
 * v2.0.6 ARCHITECTURE — a single client-side DRAFT, saved on demand:
 *   - The editable fields (body, estimate, context_files, rollup) live in local
 *     state seeded once from the loaded issue. EVERY edit — typing, the estimate
 *     picker, adding/removing a context file, pinning/resetting the rollup —
 *     mutates the draft ONLY. Nothing hits the network per-edit, so the small
 *     piece updates in place and the view never re-fetches / "refreshes".
 *   - `dirty` = draft ≠ last-saved baseline. Save persists the WHOLE draft in one
 *     PATCH and, on success, advances the baseline in place (no reload). Discard
 *     reverts to the baseline.
 *   - Leaving with unsaved edits is guarded: Back / Close / Reopen route through a
 *     DiscardConfirmDialog, a `beforeunload` covers browser unload, and the parent
 *     (InboxPanel) is told `dirty` (onDirtyChange) so it can guard tab switches.
 *   - Close / Reopen are immediate optimistic state flips (no reload); they warn
 *     first if there are unsaved edits.
 *
 * Layout: full-width stacked rows — header, #N Title, estimate/metadata region
 * (Due date · Estimate · Sub-issue rollup), Context files / Linked-from, then the
 * body editor (CodeMirror) full-width.
 */

import { useCallback, useEffect, useId, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import {
  EDITABLE_BASIC_SETUP,
  markdownEager,
  historyExtension,
  saveKeymap,
  conflictMarkerDecorations,
  teamSyncTheme,
} from '@/lib/codemirror/extensions';
import EstimatePicker from './EstimatePicker';
import SubIssueRollup from './SubIssueRollup';
import ContextFilesPanel from '@/components/wikilink/ContextFilesPanel';
import BacklinksPanel from '@/components/wikilink/BacklinksPanel';
import { parseWikilinks } from '@/lib/wikilink/parse';
import { extractDueDate, formatDueDate, isOverdue } from '@/lib/inbox/due-date';
import { DiscardConfirmDialog } from '@/components/ConfirmDialog';
import Overlay from '@/components/ui/Overlay';
import { useDiscardGuard } from '@/components/useDiscardGuard';
import { maxDocLength } from '@/components/codemirror-max-length';
import { ISSUE_NOT_SAVED, ISSUE_TEXT, logRefusal, responseErrorText } from '@/components/error-text';
import { ACTUAL_TIME, TEXT, TIME_UNIT_MAX } from '@/lib/limits';
import type { InboxIssue } from '@/hooks/useInboxIssues';
import type { EstimateValue, EstimateUnit } from '@/lib/inbox/rollup';
import { showDemoToast, useIsDemo } from '@/components/demo/demo-client';
import { DEMO_FILE_LINK_TOAST } from '@/lib/demo';
import { githubBlobUrl, parseGithubUrl, projectFileHref } from '@/lib/github-links';
import { loadRepoPaths } from '@/components/links/link-checks';
import { repoFileState, useRepoFileSet } from '@/components/links/RepoFileLink';

/** The body editor's maxLength: GitHub's issue body limit. */
const BODY_MAX_LENGTH = maxDocLength(TEXT.issueBody);

/**
 * Close Issue's actual time: more than zero, in quarter steps (a quarter of an
 * hour is the finest that means anything), at most TIME_UNIT_MAX per unit.
 */
const ACTUAL_TIME_MIN = ACTUAL_TIME.min;
const ACTUAL_TIME_STEP = ACTUAL_TIME.step;
/** Hours in one of each unit, to pre-fill the time since creation. */
const HOURS_PER_UNIT: Record<EstimateUnit, number> = { hours: 1, days: 24, weeks: 168, months: 730 };
const UNIT_ORDER: EstimateUnit[] = ['hours', 'days', 'weeks', 'months'];

/**
 * Shown in the close dialog when the actual time is outside what the field
 * takes. Pending David's approval: the wording follows Settings' "Hour must be 1–12".
 */
function actualTimeRangeMessage(unit: EstimateUnit): string {
  return `Actual time must be ${ACTUAL_TIME_MIN}–${TIME_UNIT_MAX[unit].toLocaleString('en-US')} ${unit}`;
}

/**
 * The screen's Save failure. It used to carry the error code
 * (`save_failed_400`); the code now goes to the console only (David,
 * 2026-12-20). A refused close has its own sentence (ISSUE_TEXT.notClosed).
 */
const SAVE_FAILED = ISSUE_NOT_SAVED;


interface InboxItemDetailProps {
  project_id: string;
  owner: string;
  name: string;
  default_branch: string;
  issue_number: number;
  onBack: () => void;
  onChanged: () => void;
  /** v2.0.6: report unsaved-edit state up so InboxPanel can guard tab switches. */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * v2.0.10 (row 8): open the project's Repo tab at a file, in place. Absent,
   * a file opens through the URL (`/projects/<id>?tab=repo&file=…`).
   */
  onOpenRepoFile?: (path: string) => void;
}

interface ActualTimeDraft {
  value: string; // string so the user can clear it to ''
  unit: EstimateUnit;
}

/**
 * The time since the Issue was created, as the close dialog pre-fills it: in
 * hours, or the first larger unit that holds it within TIME_UNIT_MAX, rounded
 * to the field's quarter step and never under its minimum, so the pre-fill is
 * always a value the field takes. Empty (skip) when the creation time is unknown.
 */
function timeSinceCreation(createdAt: string): ActualTimeDraft {
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return { value: '', unit: 'hours' };
  const hours = Math.max(0, (Date.now() - created) / (3600 * 1000));
  const unit = UNIT_ORDER.find((u) => hours / HOURS_PER_UNIT[u] <= TIME_UNIT_MAX[u]) ?? 'months';
  const quarters = Math.round(hours / HOURS_PER_UNIT[unit] / ACTUAL_TIME_STEP) * ACTUAL_TIME_STEP;
  return { value: String(Math.max(ACTUAL_TIME_MIN, quarters)), unit };
}

/** Value equality for the dirty-check (point OR range shapes; null-safe). */
function estimatesEqual(
  a: EstimateValue | null,
  b: EstimateValue | null,
): boolean {
  if (a === null || b === null) return a === b;
  if ('value' in a && 'value' in b) return a.value === b.value && a.unit === b.unit;
  if ('low' in a && 'low' in b) {
    return a.low === b.low && a.high === b.high && a.unit === b.unit;
  }
  return false;
}

/** Order-sensitive string[] equality for the context-files dirty-check. */
function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

const WIKILINK_ENTRY = /^\s*\[\[(.*)\]\]\s*$/;

export default function InboxItemDetail({
  project_id,
  owner,
  name,
  default_branch,
  issue_number,
  onBack,
  onChanged,
  onDirtyChange,
  onOpenRepoFile,
}: InboxItemDetailProps) {
  const [issue, setIssue] = useState<InboxIssue | null>(null);
  const [children, setChildren] = useState<InboxIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const closeTitleId = useId();
  const [actualTime, setActualTime] = useState<ActualTimeDraft>({
    value: '',
    unit: 'hours',
  });
  // What the close dialog opened with: an unchanged prefill is not input (A1).
  const [actualTimePrefill, setActualTimePrefill] = useState<ActualTimeDraft>({
    value: '',
    unit: 'hours',
  });
  // Why Confirm Close did not close the issue (shown in the dialog).
  const [closeError, setCloseError] = useState<string | null>(null);

  // ── Draft: every edit is client-side until Save ────────────────────────────
  const [body, setBody] = useState('');
  const [estimate, setEstimate] = useState<EstimateValue | null>(null);
  const [contextFiles, setContextFiles] = useState<string[]>([]);
  const [rollup, setRollup] = useState<'auto' | 'manual'>('auto');
  // Last-saved baseline (drives `dirty` + Discard).
  const [savedBody, setSavedBody] = useState('');
  const [savedEstimate, setSavedEstimate] = useState<EstimateValue | null>(null);
  const [savedContextFiles, setSavedContextFiles] = useState<string[]>([]);
  const [savedRollup, setSavedRollup] = useState<'auto' | 'manual'>('auto');

  // Discard-confirm guard for Back / Close / Reopen while there are unsaved edits.
  const [discardOpen, setDiscardOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const dirty =
    body !== savedBody ||
    !estimatesEqual(estimate, savedEstimate) ||
    !arraysEqual(contextFiles, savedContextFiles) ||
    rollup !== savedRollup;

  // Report dirty upward so the parent can guard tab switches (v2.0.6).
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Warn before a browser unload (refresh / close / external nav) while dirty.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // v2.0.10 (row 8, C2): the repo's file list, read as a lazy check after the
  // page has drawn (one cached request per project), says which context files
  // and backlinks open in the Repo tab.
  const demo = useIsDemo();
  const repoFiles = useRepoFileSet(project_id);
  const fileState = (path: string) => repoFileState(repoFiles, path);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${project_id}/inbox/${issue_number}`);
      if (!res.ok) {
        logRefusal('issue load', res.status);
        setError(ISSUE_TEXT.notLoaded);
        return;
      }
      const data = (await res.json()) as { issue: InboxIssue };
      setIssue(data.issue);
      const fm = data.issue.frontmatter as
        | {
            estimated_time?: { manual?: EstimateValue };
            context_files?: string[];
            rollup?: 'auto' | 'manual';
          }
        | undefined;
      const loadedBody = data.issue.body ?? '';
      const loadedEstimate = fm?.estimated_time?.manual ?? null;
      const loadedContext = Array.isArray(fm?.context_files) ? fm!.context_files : [];
      const loadedRollup: 'auto' | 'manual' =
        fm?.rollup === 'manual' ? 'manual' : 'auto';
      // Seed draft + baseline together → not dirty on load.
      setBody(loadedBody);
      setSavedBody(loadedBody);
      setEstimate(loadedEstimate);
      setSavedEstimate(loadedEstimate);
      setContextFiles(loadedContext);
      setSavedContextFiles(loadedContext);
      setRollup(loadedRollup);
      setSavedRollup(loadedRollup);
      setSaveError(null);

      // Best-effort sub-issue fetch (non-fatal — rollup hides on empty).
      try {
        const subRes = await fetch(
          `/api/projects/${project_id}/inbox/${issue_number}/sub-issues`,
        );
        if (subRes.ok) {
          const subData = (await subRes.json()) as { items?: InboxIssue[] };
          setChildren(subData.items ?? []);
        }
      } catch {
        /* non-fatal */
      }
    } catch {
      logRefusal('issue load', 'network');
      setError(ISSUE_TEXT.notLoaded);
    } finally {
      setLoading(false);
    }
  }, [project_id, issue_number]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the inbox item on mount/dep change (async data load); genuine effect
    void load();
  }, [load]);

  // Save the WHOLE draft in one PATCH; advance the baseline in place on success
  // (no reload). estimated_time + context_files are always sent so the lib-gate
  // takes the frontmatter-merge path (a raw body write would drop the block).
  const handleSave = useCallback(async () => {
    if (busy || !dirty) return;
    setBusy(true);
    setSaveError(null);
    try {
      const payload: Record<string, unknown> = {
        body,
        estimated_time: estimate,
        context_files: contextFiles,
      };
      if (rollup !== savedRollup) payload.rollup = rollup;
      const res = await fetch(
        `/api/projects/${project_id}/inbox/${issue_number}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (res.ok) {
        // Optimistic commit: baseline = draft (clears dirty), no re-fetch.
        setSavedBody(body);
        setSavedEstimate(estimate);
        setSavedContextFiles(contextFiles);
        setSavedRollup(rollup);
        onChanged();
      } else {
        setSaveError(await responseErrorText(res, SAVE_FAILED, 'issue save'));
      }
    } catch {
      logRefusal('issue save', 'network');
      setSaveError(SAVE_FAILED);
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    dirty,
    body,
    estimate,
    contextFiles,
    rollup,
    savedRollup,
    project_id,
    issue_number,
    onChanged,
  ]);

  /** Revert the whole draft to the last-saved baseline. */
  const handleDiscard = useCallback(() => {
    setBody(savedBody);
    setEstimate(savedEstimate);
    setContextFiles(savedContextFiles);
    setRollup(savedRollup);
    setSaveError(null);
  }, [savedBody, savedEstimate, savedContextFiles, savedRollup]);

  // Run `action` now, or — if there are unsaved edits — warn first (discard +
  // run, or keep editing). Used by Back / Close / Reopen.
  function guardLeave(action: () => void) {
    if (dirty) {
      setPendingAction(() => action);
      setDiscardOpen(true);
    } else {
      action();
    }
  }

  /**
   * A context file or backlink (v2.0.10 row 8, C2: "Repo tab at that file"):
   * the Repo tab at the file, in this tab, when the repo holds it, through the
   * unsaved-edit guard (the draft would be lost); otherwise the file on GitHub
   * in a new tab. The demo copy never opens GitHub: a missing file shows the
   * demo toast. A tap before the check answered asks at once.
   */
  async function handleOpenFile(path: string) {
    const files = repoFiles !== undefined ? repoFiles : await loadRepoPaths(project_id, true);
    if (repoFileState(files, path) === 'exists') {
      guardLeave(() => {
        if (onOpenRepoFile) {
          onOpenRepoFile(path);
          return;
        }
        const href = projectFileHref(project_id, path);
        if (href) window.location.assign(href);
      });
      return;
    }
    if (demo) {
      showDemoToast(DEMO_FILE_LINK_TOAST);
      return;
    }
    window.open(githubBlobUrl(owner, name, default_branch, path), '_blank', 'noopener,noreferrer');
  }

  function openCloseModal() {
    if (!issue) return;
    // INBOX-08: pre-fill actual_time with time_since_creation; user can clear.
    const prefill = timeSinceCreation(issue.created_at);
    setActualTime(prefill);
    setActualTimePrefill(prefill);
    setCloseError(null);
    setCloseModalOpen(true);
  }

  // A1 (v2.0.11): an edited actual time isn't lost to one key: Escape, a
  // backdrop click and Cancel ask to discard it first. The prefill, unchanged,
  // closes at once.
  const actualTimeEdited =
    actualTime.value !== actualTimePrefill.value || actualTime.unit !== actualTimePrefill.unit;
  const closeDialogGuard = useDiscardGuard(actualTimeEdited, () => setCloseModalOpen(false));

  async function submitClose() {
    if (busy) return;
    const trimmed = actualTime.value.trim();
    const payload: Record<string, unknown> = { state: 'closed' };
    if (trimmed.length > 0) {
      // 0, a negative or more than the unit's maximum is refused here, with a
      // message, rather than sent (the server refuses it and the dialog stayed
      // open with no word of why).
      const value = Number(trimmed);
      if (!Number.isFinite(value) || value < ACTUAL_TIME_MIN || value > TIME_UNIT_MAX[actualTime.unit]) {
        setCloseError(actualTimeRangeMessage(actualTime.unit));
        return;
      }
      payload.actual_time = { value, unit: actualTime.unit };
    }
    setBusy(true);
    setCloseError(null);
    try {
      const res = await fetch(
        `/api/projects/${project_id}/inbox/${issue_number}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (res.ok) {
        setCloseModalOpen(false);
        // Optimistic state flip — no full reload.
        setIssue((prev) => (prev ? ({ ...prev, state: 'closed' } as InboxIssue) : prev));
        onChanged();
      } else {
        // The screen's save-failure wording, so a refused close is never silent.
        setCloseError(await responseErrorText(res, ISSUE_TEXT.notClosed, 'issue close'));
      }
    } catch {
      logRefusal('issue close', 'network');
      setCloseError(ISSUE_TEXT.notClosed);
    } finally {
      setBusy(false);
    }
  }

  async function doReopen() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/projects/${project_id}/inbox/${issue_number}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: 'open' }),
        },
      );
      if (res.ok) {
        setIssue((prev) => (prev ? ({ ...prev, state: 'open' } as InboxIssue) : prev));
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  // Row 8 (v2.0.10): the issue view fades in over 150 ms each time it changes
  // (loading, then the issue), keyed so each state draws afresh.
  // `issue-view` is the release check's hook.
  if (loading) {
    return (
      <div key="loading" data-testid="issue-view" data-issue={issue_number} data-state="loading" className="view-fade">
        <p className="text-xs uppercase tracking-widest text-[#A39C8F] py-8">
          Loading…
        </p>
      </div>
    );
  }
  if (error || !issue) {
    return (
      <div key="error" data-testid="issue-view" data-issue={issue_number} data-state="error" className="py-8 view-fade">
        <p className="text-xs uppercase tracking-widest text-[#D08770]">
          {error ?? ISSUE_TEXT.notLoaded}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-3 text-xs uppercase tracking-widest underline text-[#A39C8F]"
        >
          Back
        </button>
      </div>
    );
  }

  const extensions = [
    ...markdownEager(),
    historyExtension(),
    saveKeymap(handleSave),
    conflictMarkerDecorations,
    teamSyncTheme('dark'),
    BODY_MAX_LENGTH,
  ];

  // E-08: read-only due-date display from the parsed frontmatter (due-date editing
  // is a create-time / list-inline action, not part of the detail draft).
  const dueDate = extractDueDate(issue.frontmatter);
  const dueLabel = formatDueDate(dueDate);
  const dueOverdue = issue.state === 'open' && isOverdue(dueDate);

  // Backlinks derive from the DRAFT context files, so they update live as the
  // user adds/removes (before Save). Literal `.md` paths + `[[wikilink]]` targets
  // that resolve to a `.md` note contribute a backlink query key.
  const backlinkPaths = Array.from(
    new Set(
      contextFiles
        .map((entry) => {
          const m = entry.match(WIKILINK_ENTRY);
          if (m) {
            const toks = parseWikilinks(entry);
            const target = toks[0]?.target ?? '';
            if (!target) return null;
            return /\.md$/i.test(target) ? target : `${target}.md`;
          }
          return /\.md$/i.test(entry) ? entry : null;
        })
        .filter((p): p is string => p !== null),
    ),
  );

  // Synthetic parent reflecting the DRAFT rollup + estimate, so SubIssueRollup
  // renders the pending (unsaved) pin/reset state without a network round-trip.
  const draftParentIssue = {
    ...issue,
    frontmatter: {
      ...(issue.frontmatter as Record<string, unknown>),
      rollup,
      estimated_time: estimate ? { manual: estimate } : {},
    },
  } as InboxIssue;

  // "Open on GitHub ↗" (row 8): the issue's own GitHub page, the one link here
  // with no TeamSync equivalent, so a new tab. Hidden in the demo copy, whose
  // sample repos don't exist on GitHub.
  const githubIssueUrl =
    !demo && parseGithubUrl(issue.html_url)?.kind === 'issue' ? issue.html_url : null;

  return (
    <div key="ready" data-testid="issue-view" data-issue={issue_number} data-state="ready" className="view-fade">
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => guardLeave(onBack)}
          className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7]"
        >
          ← Back
        </button>
        <div className="flex items-center gap-2">
          {/* Dirty-editor controls: red Discard + green Save appear ONLY when
              there are unsaved edits (nothing to save → hidden). */}
          {dirty && (
            <>
              <button
                type="button"
                onClick={handleDiscard}
                disabled={busy}
                className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#D08770] text-[#D08770] hover:bg-[#D08770] hover:text-[#121212] disabled:opacity-50"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={busy}
                className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#70AD47] text-[#70AD47] hover:bg-[#70AD47] hover:text-[#121212] disabled:opacity-50"
              >
                Save
              </button>
            </>
          )}
          {issue.state === 'open' ? (
            <button
              type="button"
              onClick={() => guardLeave(openCloseModal)}
              disabled={busy}
              className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#EFECE7] bg-[#232323] text-[#EFECE7] hover:bg-[#EFECE7] hover:text-[#121212] disabled:opacity-50"
            >
              Close Issue
            </button>
          ) : (
            <button
              type="button"
              onClick={() => guardLeave(() => void doReopen())}
              disabled={busy}
              className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#70AD47] text-[#70AD47] hover:bg-[#70AD47] hover:text-[#121212] disabled:opacity-50"
            >
              Reopen
            </button>
          )}
        </div>
      </div>

      {saveError && (
        <p role="alert" className="text-xs text-[#D08770] mb-3">
          {saveError}
        </p>
      )}

      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 className="text-lg text-[#EFECE7] min-w-0">
          #{issue.issue_number} {issue.title}
        </h2>
        {githubIssueUrl && (
          <a
            href={githubIssueUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="issue-github-link"
            className="flex-shrink-0 whitespace-nowrap text-xs text-[#A39C8F] underline hover:text-[#EFECE7]"
          >
            Open on GitHub ↗
          </a>
        )}
      </div>

      {/* Full-width stacked rows: metadata → context files → body editor. */}
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-4">
          {dueLabel && (
            <div>
              <span className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block">
                Due date
              </span>
              <span
                className="text-sm"
                style={{ color: dueOverdue ? '#D08770' : '#EFECE7' }}
              >
                {dueLabel}
                {dueOverdue && ' · Overdue'}
              </span>
            </div>
          )}

          <div>
            <span className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block">
              Estimate
            </span>
            <EstimatePicker value={estimate} onChange={setEstimate} />
          </div>

          {children.length > 0 && (
            <div>
              <span className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block">
                Sub-issues
              </span>
              {/* Pin/Reset mutate the DRAFT (local) — persisted on Save. */}
              <SubIssueRollup
                parent_issue={draftParentIssue}
                child_issues={children}
                onResetToAuto={() => {
                  setRollup('auto');
                  setEstimate(null);
                }}
                onPinManual={(e) => {
                  setRollup('manual');
                  setEstimate(e);
                }}
              />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {/* Context files — LOCAL add/remove (draft); persisted on Save. */}
          <ContextFilesPanel
            project_id={project_id}
            contextFiles={contextFiles}
            onOpenFile={(p) => void handleOpenFile(p)}
            fileState={fileState}
            onAdd={(p) =>
              setContextFiles((prev) => (prev.includes(p) ? prev : [...prev, p]))
            }
            onRemove={(p) =>
              setContextFiles((prev) => prev.filter((x) => x !== p))
            }
          />

          {backlinkPaths.length > 0 && (
            <div className="flex flex-col gap-4">
              {backlinkPaths.map((p) => (
                <BacklinksPanel
                  key={p}
                  project_id={project_id}
                  path={p}
                  onOpenFile={(f) => void handleOpenFile(f)}
                  fileState={fileState}
                />
              ))}
            </div>
          )}
        </div>

        <div data-codemirror-editor className="border border-[#2E2E2E]">
          <CodeMirror
            value={body}
            theme="dark"
            extensions={extensions}
            basicSetup={EDITABLE_BASIC_SETUP}
            onChange={(v) => setBody(v)}
          />
        </div>
      </div>

      {/* Close-issue modal — actual_time pre-fill (INBOX-08), on the shared
          overlay (fades in and out; Escape and the backdrop cancel). */}
      <Overlay
        open={closeModalOpen}
        onClose={closeDialogGuard.requestClose}
        labelledBy={closeTitleId}
        className="w-full max-w-md bg-[#1C1C1C] border border-[#2E2E2E]"
        bodyClassName="p-6"
      >
            <h3
              id={closeTitleId}
              className="text-sm uppercase tracking-widest font-semibold mb-4"
              style={{ color: '#EFECE7' }}
            >
              Close Issue
            </h3>
            <label
              className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block"
              htmlFor="close-actual"
            >
              Actual time (clear to skip)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="close-actual"
                type="number"
                min={ACTUAL_TIME_MIN}
                max={TIME_UNIT_MAX[actualTime.unit]}
                step={ACTUAL_TIME_STEP}
                className="w-24 bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-2 py-1"
                value={actualTime.value}
                onChange={(e) => {
                  setCloseError(null);
                  setActualTime((prev) => ({ ...prev, value: e.target.value }));
                }}
              />
              <select
                aria-label="Actual time unit"
                className="bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-2 py-1"
                value={actualTime.unit}
                onChange={(e) => {
                  setCloseError(null);
                  setActualTime((prev) => ({
                    ...prev,
                    unit: e.target.value as EstimateUnit,
                  }));
                }}
              >
                <option value="hours">hours</option>
                <option value="days">days</option>
                <option value="weeks">weeks</option>
                <option value="months">months</option>
              </select>
            </div>
            {closeError && (
              <p role="alert" className="text-xs text-[#D08770] mt-2">
                {closeError}
              </p>
            )}
            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={closeDialogGuard.requestClose}
                className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#2E2E2E] text-[#A39C8F]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitClose}
                disabled={busy}
                className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] bg-[#232323] text-[#EFECE7] disabled:opacity-50"
              >
                Confirm Close
              </button>
            </div>
      </Overlay>
      {closeDialogGuard.discardDialog}

      {/* Unsaved-changes guard for Back / Close / Reopen. */}
      <DiscardConfirmDialog
        isOpen={discardOpen}
        message="You have unsaved changes to this issue. Discard them and continue, or keep editing to save."
        onConfirm={() => {
          handleDiscard();
          setDiscardOpen(false);
          const action = pendingAction;
          setPendingAction(null);
          action?.();
        }}
        onCancel={() => {
          setDiscardOpen(false);
          setPendingAction(null);
        }}
      />
    </div>
  );
}
