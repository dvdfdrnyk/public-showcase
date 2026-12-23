'use client';

/**
 * CreateIssueForm — modal form for creating a new Issue (Phase 17 PC-03,
 * Plan 17-05). Analog: repo/NewFileModal.tsx chrome + repo/CodeFileEditor.tsx
 * CodeMirror mount.
 *
 * Fields: title, body (CodeMirror markdown editor), labels (comma-separated),
 * assignees (roster-sourced multi-select — pick teammates from GET /api/accounts;
 * submits their github_login), an estimated_time picker (manual tier only;
 * D-PP-06 @-mention deferred), a due date, and context_files (a list of repo
 * paths built with the autocompleting RepoPathInput — v2.0.6).
 *
 * Submit: POST /api/projects/{id}/inbox with
 *   { title, body, frontmatter: { context_files, estimated_time: { manual } },
 *     labels, assignees }.
 * On 201 → onCreated(optimistic issue) then onClose(). On 4xx/5xx → inline error.
 *
 * LM4: no new packages — CodeMirror substrate from @/lib/codemirror/extensions.
 */

import { useId, useMemo, useRef, useState } from 'react';
import Overlay from '@/components/ui/Overlay';
import { useDiscardGuard } from '@/components/useDiscardGuard';
import Reveal from '@/components/ui/Reveal';
import CodeMirror from '@uiw/react-codemirror';
import {
  EDITABLE_BASIC_SETUP,
  markdownEager,
  historyExtension,
  teamSyncTheme,
} from '@/lib/codemirror/extensions';
import { maxDocLength } from '@/components/codemirror-max-length';
import { ISSUE_TEXT, logRefusal, responseErrorText } from '@/components/error-text';
import { COUNT, DATE_MAX, DATE_MIN, TEXT, isRealDate, tooLongMessage, tooManyMessage } from '@/lib/limits';
import EstimatePicker from './EstimatePicker';
import RepoPathInput from './RepoPathInput';
import type { EstimateValue } from '@/lib/inbox/rollup';
import type { InboxIssue } from '@/hooks/useInboxIssues';
import { useAssignableUsers } from '@/hooks/useAssignableUsers';
import { useRepoPaths } from '@/hooks/useRepoPaths';

interface CreateIssueFormProps {
  project_id: string;
  /** False while it fades out (the caller keeps it mounted for the exit). Default true. */
  open?: boolean;
  onClose: () => void;
  /** Receives the created issue (optimistic shape) so the list can show it
   *  immediately, ahead of GitHub's eventually-consistent list endpoint. */
  onCreated: (issue: InboxIssue) => void;
}

/**
 * The comma-separated labels field holds at most COUNT.issueLabels labels of
 * TEXT.issueLabel characters each, plus a comma and a space between them.
 */
const LABELS_FIELD_MAX = COUNT.issueLabels * (TEXT.issueLabel + 2);

/** Labels from the comma-separated field: trimmed, empties dropped, each once
 *  (GitHub label names are case-insensitive, so `Bug` and `bug` are one). */
function parseCsv(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const label of raw.split(',').map((s) => s.trim())) {
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/** Why the labels can't be sent (one of the shared limit messages), or null. */
function labelsProblem(labels: string[]): string | null {
  if (labels.some((l) => l.length > TEXT.issueLabel)) return tooLongMessage('Label', TEXT.issueLabel);
  if (labels.length > COUNT.issueLabels) return tooManyMessage('An issue', COUNT.issueLabels, 'labels');
  return null;
}

export default function CreateIssueForm({
  project_id,
  open = true,
  onClose,
  onCreated,
}: CreateIssueFormProps) {
  const titleId = useId();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [labels, setLabels] = useState('');
  // Context files are a list of repo paths built with RepoPathInput (v2.0.6).
  // This form owns the added-paths list + removal; RepoPathInput produces the
  // next path via onAdd and self-manages its own single-line input.
  const [contextFiles, setContextFiles] = useState<string[]>([]);
  const { paths: repoPaths, loading: repoPathsLoading } =
    useRepoPaths(project_id);

  // Assignees are a roster-sourced multi-select. We track the selected GitHub
  // logins (the value GitHub expects); the roster maps a login → display card.
  const { users: assignableUsers, loading: assigneesLoading } =
    useAssignableUsers();
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [assigneeQuery, setAssigneeQuery] = useState('');
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const assigneeInputRef = useRef<HTMLInputElement>(null);

  const usersByLogin = new Map(assignableUsers.map((u) => [u.github_login, u]));
  // GitHub takes at most COUNT.issueAssignees assignees: past that, nothing more is offered.
  const assigneesFull = selectedAssignees.length >= COUNT.issueAssignees;
  const assigneeSuggestions = (assigneesFull ? [] : assignableUsers)
    .filter(
      (u) =>
        !selectedAssignees.includes(u.github_login) &&
        u.name.toLowerCase().includes(assigneeQuery.trim().toLowerCase()),
    )
    .slice(0, 8);

  function addAssignee(login: string) {
    setSelectedAssignees((prev) =>
      prev.includes(login) || prev.length >= COUNT.issueAssignees ? prev : [...prev, login],
    );
    setAssigneeQuery('');
    setAssigneeOpen(true);
    // Keep focus so the user can add several teammates in a row.
    assigneeInputRef.current?.focus();
  }

  function removeAssignee(login: string) {
    setSelectedAssignees((prev) => prev.filter((l) => l !== login));
  }

  function handleAssigneeKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      // Closes the list only; the form stays open (the shared overlay skips
      // an Escape that something inside already handled).
      if (assigneeOpen) e.preventDefault();
      setAssigneeOpen(false);
      return;
    }
    if (e.key === 'Enter' && assigneeOpen && assigneeSuggestions.length > 0) {
      e.preventDefault();
      addAssignee(assigneeSuggestions[0].github_login);
      return;
    }
    // Backspace on an empty query removes the last chip (common combobox UX).
    if (
      e.key === 'Backspace' &&
      assigneeQuery === '' &&
      selectedAssignees.length > 0
    ) {
      removeAssignee(selectedAssignees[selectedAssignees.length - 1]);
    }
  }

  const [estimate, setEstimate] = useState<EstimateValue | null>(null);
  // E-08: optional due date. Native <input type="date"> yields a `YYYY-MM-DD`
  // string (or '' when cleared) — the exact frontmatter shape, no parsing.
  const [dueDate, setDueDate] = useState('');
  const dueDateRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Built once (a new array each render would reconfigure the editor on every
  // keystroke). maxDocLength is the body's maxLength: GitHub's issue body limit.
  const extensions = useMemo(
    () => [...markdownEager(), historyExtension(), teamSyncTheme('dark'), maxDocLength(TEXT.issueBody)],
    [],
  );

  async function handleSubmit() {
    if (submitting) return;
    if (title.trim().length === 0) {
      setError('Title is required');
      return;
    }
    const labelsError = labelsProblem(parseCsv(labels));
    if (labelsError) {
      setError(labelsError);
      return;
    }
    // A date typed past the picker's min/max (a six-digit year, say) is not
    // sent: the browser's own message on the field says what it accepts.
    if (dueDate && !isRealDate(dueDate)) {
      setError(null);
      dueDateRef.current?.reportValidity();
      return;
    }
    setSubmitting(true);
    setError(null);

    const frontmatter: Record<string, unknown> = {};
    if (contextFiles.length > 0) frontmatter.context_files = contextFiles;
    if (estimate) frontmatter.estimated_time = { manual: estimate };
    // E-08: only write due_date when the user set one (backward-compat — an
    // item with no due date carries no due_date key).
    if (dueDate) frontmatter.due_date = dueDate;

    try {
      const res = await fetch(`/api/projects/${project_id}/inbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          body,
          frontmatter: Object.keys(frontmatter).length > 0 ? frontmatter : undefined,
          labels: parseCsv(labels),
          assignees: selectedAssignees,
        }),
      });
      if (res.status === 201) {
        const data = (await res.json()) as { issue_number: number; html_url?: string };
        // Build an optimistic issue from what we just submitted + the response so
        // the list shows it immediately (GitHub's list endpoint lags a few seconds
        // after create). The next refresh reconciles it with the server row.
        const nowIso = new Date().toISOString();
        const optimistic = {
          issue_number: data.issue_number,
          state: 'open' as const,
          title: title.trim(),
          html_url: data.html_url ?? '',
          id: data.issue_number,
          labels: parseCsv(labels).map((name) => ({ name })),
          assignees: selectedAssignees.map((login) => ({ login })),
          created_at: nowIso,
          updated_at: nowIso,
          closed_at: null,
          frontmatter: Object.keys(frontmatter).length > 0 ? frontmatter : undefined,
          body,
          // E-08: dueDateOf reads a runtime top-level `due_date` (HasDueDate cast).
          ...(dueDate ? { due_date: dueDate } : {}),
        } as InboxIssue;
        onCreated(optimistic);
        onClose();
        return;
      }
      // Never the code (`invalid_body`) or the status: a plain sentence or the fallback.
      setError(await responseErrorText(res, ISSUE_TEXT.notCreated, 'issue create'));
    } catch {
      logRefusal('issue create', 'network');
      setError(ISSUE_TEXT.notCreated);
    } finally {
      setSubmitting(false);
    }
  }

  // A1 (v2.0.11): while anything is filled in, Escape, a backdrop click and
  // Cancel ask to discard it first (useDiscardGuard). The assignee search is
  // a picker's filter, not input; a chosen assignee is.
  const hasDraft =
    title.trim() !== '' ||
    body.trim() !== '' ||
    labels.trim() !== '' ||
    selectedAssignees.length > 0 ||
    contextFiles.length > 0 ||
    estimate !== null ||
    dueDate !== '';
  const { requestClose, discardDialog } = useDiscardGuard(hasDraft, onClose);

  const labelClass =
    'text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block';
  const inputClass =
    'w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-3 py-2';

  return (
    <>
    <Overlay
      open={open}
      onClose={requestClose}
      // No closing while it creates the issue.
      dismissible={!submitting}
      labelledBy={titleId}
      className="w-full max-w-2xl bg-[#1C1C1C] border border-[#2E2E2E] max-h-[90vh]"
      bodyClassName="p-6"
    >
        <h2
          id={titleId}
          className="text-sm uppercase tracking-widest font-semibold mb-4"
          style={{ color: '#EFECE7' }}
        >
          Create Issue
        </h2>

        <div className="flex flex-col gap-4">
          <div>
            <label className={labelClass} htmlFor="ci-title">
              Title
            </label>
            <input
              id="ci-title"
              type="text"
              maxLength={TEXT.issueTitle}
              className={inputClass}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <span className={labelClass}>Body</span>
            <div
              data-codemirror-editor
              className="border border-[#2E2E2E]"
            >
              <CodeMirror
                value={body}
                theme="dark"
                extensions={extensions}
                basicSetup={EDITABLE_BASIC_SETUP}
                onChange={(v) => setBody(v)}
              />
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="ci-labels">
              Labels (comma-separated)
            </label>
            <input
              id="ci-labels"
              type="text"
              maxLength={LABELS_FIELD_MAX}
              className={inputClass}
              value={labels}
              onChange={(e) => setLabels(e.target.value)}
            />
          </div>

          <div>
            <label className={labelClass} htmlFor="ci-assignees">
              Assignees
            </label>
            <div className="relative">
                {selectedAssignees.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-1">
                    {selectedAssignees.map((login) => {
                      const u = usersByLogin.get(login);
                      const name = u?.name ?? login;
                      return (
                        <span
                          key={login}
                          className="inline-flex items-center gap-1 bg-[#232323] border border-[#2E2E2E] text-[#EFECE7] text-xs px-2 py-1"
                        >
                          {name}
                          <button
                            type="button"
                            aria-label={`Remove ${name}`}
                            className="text-[#A39C8F] hover:text-[#EFECE7] leading-none text-sm"
                            onClick={() => removeAssignee(login)}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
                <input
                  id="ci-assignees"
                  ref={assigneeInputRef}
                  type="text"
                  role="combobox"
                  aria-expanded={assigneeOpen}
                  aria-controls="ci-assignees-listbox"
                  aria-autocomplete="list"
                  autoComplete="off"
                  maxLength={TEXT.search}
                  placeholder="Add teammate…"
                  className={`${inputClass} placeholder:text-[#A39C8F]`}
                  value={assigneeQuery}
                  onChange={(e) => {
                    setAssigneeQuery(e.target.value);
                    setAssigneeOpen(true);
                  }}
                  onFocus={() => setAssigneeOpen(true)}
                  onBlur={() => setAssigneeOpen(false)}
                  onKeyDown={handleAssigneeKeyDown}
                />
                {/* 5b: the list fades and reveals downward, 100 ms. Q7: fixed
                    under the field, so this form's scroller never cuts it off. */}
                <Reveal
                  open={assigneeOpen}
                  anchor={assigneeInputRef}
                  id="ci-assignees-listbox"
                  role="listbox"
                  className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto bg-[#232323] border border-[#2E2E2E]"
                >
                    {assigneeSuggestions.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-[#A39C8F]">
                        {assigneesFull
                          ? tooManyMessage('An issue', COUNT.issueAssignees, 'assignees')
                          : assigneesLoading
                          ? 'Loading teammates…'
                          : assignableUsers.length === 0
                            ? 'No teammates available'
                            : 'No matches'}
                      </p>
                    ) : (
                      assigneeSuggestions.map((u) => {
                        const src = u.github_avatar_url ?? u.avatar_url;
                        return (
                          <button
                            key={u._id || u.github_login}
                            type="button"
                            role="option"
                            aria-selected={false}
                            className="w-full flex items-center gap-2 px-3 py-2 text-left text-[#EFECE7] hover:bg-[#2E2E2E]"
                            // preventDefault keeps the input focused so onBlur
                            // doesn't close the list before the click registers.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => addAssignee(u.github_login)}
                          >
                            {src ? (
                              // eslint-disable-next-line @next/next/no-img-element -- roster avatar; remote GH/host URL, no next/image loader needed
                              <img
                                src={src}
                                alt=""
                                aria-hidden="true"
                                className="w-5 h-5 flex-shrink-0 rounded-full object-cover"
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="w-5 h-5 flex-shrink-0 flex items-center justify-center text-xs font-semibold rounded-full"
                                style={{
                                  backgroundColor: u.tag_color ?? '#A39C8F',
                                  color: '#121212',
                                }}
                              >
                                {u.name[0]?.toUpperCase()}
                              </span>
                            )}
                            <span className="text-sm font-medium truncate">
                              {u.name}
                            </span>
                          </button>
                        );
                      })
                    )}
                </Reveal>
            </div>
          </div>

          <div>
            <span className={labelClass}>Estimated time</span>
            <EstimatePicker value={estimate} onChange={setEstimate} />
          </div>

          <div>
            <label className={labelClass} htmlFor="ci-due-date">
              Due date (optional)
            </label>
            <input
              id="ci-due-date"
              ref={dueDateRef}
              type="date"
              min={DATE_MIN}
              max={DATE_MAX}
              className={inputClass}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          <div>
            <span className={labelClass}>Context files</span>
            {contextFiles.length > 0 && (
              <ul className="flex flex-col gap-1 mb-2">
                {contextFiles.map((path) => (
                  <li
                    key={path}
                    className="flex items-center justify-between gap-2 bg-[#232323] border border-[#2E2E2E] text-[#EFECE7] text-xs px-2 py-1"
                  >
                    <span className="font-mono truncate">{path}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${path}`}
                      className="flex-shrink-0 text-[#A39C8F] hover:text-[#EFECE7] leading-none text-sm"
                      onClick={() =>
                        setContextFiles((prev) =>
                          prev.filter((p) => p !== path),
                        )
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <RepoPathInput
              paths={repoPaths}
              loading={repoPathsLoading}
              exclude={contextFiles}
              onAdd={(p) =>
                setContextFiles((prev) =>
                  prev.includes(p) || prev.length >= COUNT.contextFiles ? prev : [...prev, p],
                )
              }
              // An issue keeps at most COUNT.contextFiles paths: the field closes there.
              disabled={contextFiles.length >= COUNT.contextFiles}
              error={
                contextFiles.length >= COUNT.contextFiles
                  ? tooManyMessage('An issue', COUNT.contextFiles, 'context files')
                  : null
              }
              placeholder="docs/notes.md"
              idBase="ci-context"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#D08770]">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-6">
          <button
            type="button"
            onClick={requestClose}
            className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#2E2E2E] text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] bg-[#232323] text-[#EFECE7] hover:bg-[#EFECE7] hover:text-[#121212] transition-colors disabled:opacity-50"
          >
            {submitting ? 'Creating…' : 'Create'}
          </button>
        </div>
    </Overlay>
    {discardDialog}
    </>
  );
}
