'use client';

import { useEffect, useId, useState } from 'react';
import { PROFILES, renderTemplate } from '@/lib/profile-presets';
import { parseRepoUrl } from '@/lib/github/parseRepoUrl';
import { TEXT } from '@/lib/limits';
import { DiscardConfirmDialog, DISCARD_CLOSE_MESSAGE } from './ConfirmDialog';
import Overlay from './ui/Overlay';
import Collapse from './ui/Collapse';
import StepSwap from './ui/StepSwap';
import { DEMO_REPO_TEXT } from '@/components/demo/DemoRepoCatalog';
import { bodyErrorText, isPlainSentence, logRefusal } from './error-text';
import { importErrorMessage } from '@/lib/import-error';
import GithubOnlyLink from '@/components/links/GithubOnlyLink';

/**
 * The wizard's failure text, never a code or a status (David, 2026-12-20):
 * the approved "Could not link this repo. Try again." (the demo repo
 * picker's) unless one of the sentences below names the case.
 */
const LINK_FAILED = DEMO_REPO_TEXT.linkFailed;

/** Approved by David (2026-12-21) for the migrate wizard. */
export const MIGRATE_TEXT = {
  /** A 429 from preview or link. */
  tooMany: 'Too many attempts. Wait a minute, then try again.',
  /**
   * The TeamSync GitHub App is not on the repository (link's 412
   * `app_not_installed`): the import line's approved sentence, without its
   * "Import failed." prefix (lib/import-error.ts).
   */
  appNotInstalled: importErrorMessage('app_not_installed_on_org').replace(/^Import failed\. /, ''),
  /** No stored GitHub connection (412 `no_github_token`). */
  noGitHub: 'Sign out, then sign back in with GitHub.',
} as const;

/** The wizard's sentence for a refused preview or link (the code goes to the console). */
function migrateErrorText(data: { error?: string; hint?: string }, status: number, where: string): string {
  if (status === 429) {
    logRefusal(where, status, data.error);
    return MIGRATE_TEXT.tooMany;
  }
  if (data.error === 'app_not_installed' || data.error === 'app_not_installed_on_org') {
    logRefusal(where, status, data.error);
    return MIGRATE_TEXT.appNotInstalled;
  }
  if (data.error === 'no_github_token') {
    logRefusal(where, status, data.error);
    return MIGRATE_TEXT.noGitHub;
  }
  // A plain-sentence hint from the route; else its plain sentence, else LINK_FAILED.
  if (isPlainSentence(data.hint)) {
    logRefusal(where, status, data.error);
    return data.hint.trim();
  }
  return bodyErrorText(data, status, LINK_FAILED, where);
}

/**
 * MigrateRepoWizard — 4-step modal that per-project migrates a v1 (DB-canonical)
 * project to a v2 (git-canonical) project by linking a GitHub repo + scaffolding
 * the chosen profile preset's base structure.
 *
 * Steps (per D-12):
 *   1. Paste GitHub repo URL
 *   2. Pick profile ('coding' | 'outreach')  — D-NEW-9: required for Step 4
 *   3. Per-file resolution UI:
 *      - action='create' → "Accept profile template" button + optional Customize
 *      - action='skip'   → "Keep existing (no scaffold)" read-only preview (D-NEW-6 rename)
 *      - action='merge'  → REAL 3-column side-by-side diff (v1 / template / repo)
 *                          + Mine / Theirs / Both / Custom picker (D-NEW-6)
 *   4. Confirm → POST /api/projects/[id]/github/link with top-level `profile`
 *      field (D-NEW-9)
 *
 * **v2.0 NEW-MED-1 acceptance (D-NEW-6 partial delivery — accepted as v2.0 reality
 * per round-2 plan-check):** The 4-picker UI ships structurally but `v1_content`
 * is always null from the preview endpoint, so:
 *   - "Mine" is disabled (no v1 content to pick)
 *   - "Both" effectively yields template+repo only (no v1 content to interleave)
 * The structural component is forward-compatible — restoring full behavior
 * requires only populating `v1_content` server-side in v2.1
 * (`.planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md`).
 *
 * **Diff library decision (D-NEW-6):** This component ships an inline 3-column
 * side-by-side text comparison (no external diff library). Rationale: the
 * orchestrator success criteria for Plan 10-04 forbid modifications to
 * code/package.json, and the structural 3-column layout satisfies the plan's
 * "REAL side-by-side diff" contract for v2.0. If v2.1 wants character-level
 * highlighting, the component is decomposed so a `<DiffPicker />` upgrade can
 * swap the inner `<pre>` panels for a diff-lib component without disturbing
 * the picker / scaffoldDecisions state machine.
 *
 * Dirty-state guard: from step 2 onward, Escape / backdrop click triggers
 * DiscardConfirmDialog (A1, v2.0.11: "You have unsaved changes. Discard them and close?").
 *
 * Styling: mirrors ProjectModal's color tokens (#121212 bg, #232323 panel,
 * #EFECE7 fg, #A39C8F muted).
 *
 * Spec: see Plan 10-04 T7 acceptance criteria.
 */

// ─── Types ────────────────────────────────────────────────────────────────

/**
 * Per-file entry returned by the preview endpoint (matches the D-NEW-6
 * expanded response shape in /api/projects/[id]/github/preview/route.ts).
 */
export interface PreviewFileEntry {
  path: string;
  action: 'create' | 'merge' | 'skip';
  existing_content: string | null;
  template_content: string;
  v1_content: string | null;
  description: string;
}

export interface PreviewResult {
  access: boolean;
  /** The caller's own push access; linking needs it (link/route.ts). */
  can_push?: boolean;
  app_installed: boolean;
  default_branch: string | null;
  populated: boolean;
  repo_url: string;
  files: PreviewFileEntry[];
}

export type PickerChoice = 'mine' | 'theirs' | 'both' | 'custom';

export interface ScaffoldDecision {
  path: string;
  action: 'create' | 'merge' | 'skip';
  /** Final content to be PUT to GitHub (post-picker-resolution). */
  resolvedContent: string;
  /** For 'merge' actions only — which picker the user selected. */
  pickerChoice?: PickerChoice;
  /** True when the user has opened the inline Customize textarea (action='create'). */
  customized?: boolean;
}

interface MigrateRepoWizardProps {
  isOpen: boolean;
  project: { _id: string; title: string; description: string };
  onClose: () => void;
  onSuccess: (updatedProject: unknown) => void;
}

// ─── URL parsing ──────────────────────────────────────────────────────────
// Phase 16 D-02: the inline regex + parseRepoUrl function was extracted to
// `@/lib/github/parseRepoUrl` so the new import flow shares the same parser.
// Imported at the top of this file; no local definition here.

// ─── Picker resolution ────────────────────────────────────────────────────

/**
 * Computes the resolved content for a 'merge' action given the user's picker
 * choice. The "Both" choice concatenates v1 + repo with a visible separator;
 * when v1 is null (v2.0 NEW-MED-1 reality), it degrades to template+repo so
 * the UX still has a meaningful "Both" interpretation rather than throwing.
 */
function resolveMergeContent(
  entry: PreviewFileEntry,
  choice: PickerChoice,
  customContent: string | undefined,
  renderedTemplate: string,
): string {
  switch (choice) {
    case 'mine':
      return entry.v1_content ?? '';
    case 'theirs':
      return entry.existing_content ?? '';
    case 'both': {
      // When v1 is null (v2.0 reality), Both degrades to template + separator + repo.
      const left = entry.v1_content ?? renderedTemplate;
      const right = entry.existing_content ?? '';
      return `${left}\n\n---\n\n${right}`;
    }
    case 'custom':
      return customContent ?? entry.existing_content ?? '';
    default:
      return entry.existing_content ?? '';
  }
}

function buildInitialDecisions(
  files: PreviewFileEntry[],
  templateVars: Record<string, string>,
): ScaffoldDecision[] {
  return files.map((file) => {
    const renderedTemplate = renderTemplate(file.template_content, templateVars);
    if (file.action === 'skip') {
      return {
        path: file.path,
        action: 'skip',
        resolvedContent: file.existing_content ?? '',
      };
    }
    if (file.action === 'create') {
      return {
        path: file.path,
        action: 'create',
        resolvedContent: renderedTemplate,
        customized: false,
      };
    }
    // 'merge' default picker is 'theirs' (least destructive — don't overwrite
    // existing content unless user opts in).
    return {
      path: file.path,
      action: 'merge',
      pickerChoice: 'theirs',
      resolvedContent: file.existing_content ?? '',
    };
  });
}

// ─── Component ────────────────────────────────────────────────────────────

export default function MigrateRepoWizard({
  isOpen,
  project,
  onClose,
  onSuccess,
}: MigrateRepoWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [repoUrl, setRepoUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  // D-11 (Phase 16): the wizard's UX is intentionally enum-bound to 'coding'
  // and 'outreach' — only the import flow (Plan 16-02 ImportFromGitHubModal)
  // surfaces free-form classifications. The state variable was renamed from
  // `profile` to `classification` per the D-10 schema rename; the value space
  // is unchanged.
  const [classification, setClassification] = useState<'coding' | 'outreach' | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const [scaffoldDecisions, setScaffoldDecisions] = useState<ScaffoldDecision[]>([]);
  const [customContents, setCustomContents] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const templateVars: Record<string, string> = {
    title: project.title,
    description: project.description,
  };

  // Reset wizard state when (re)opened
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset wizard state when it (re)opens (sync to the isOpen prop); genuine effect
      setStep(1);
      setRepoUrl('');
      setUrlError(null);
      setClassification(null);
      setPreviewLoading(false);
      setPreviewResult(null);
      setScaffoldDecisions([]);
      setCustomContents({});
      setSubmitting(false);
      setError(null);
      setShowDiscardConfirm(false);
    }
  }, [isOpen]);

  // The page behind is locked by the shared overlay (bug #1; ui/overlay-stack.ts).
  const titleId = useId();

  // Dirty-state guard: from step 2 onward, Escape / backdrop click prompts
  // discard. On step 1 with a non-empty URL pasted in, treat the wizard as
  // dirty so the user doesn't lose their input on an accidental backdrop click
  // (bug #14).
  const isDirty = step >= 2 || (step === 1 && repoUrl.trim().length > 0);

  function handleCloseAttempt() {
    if (isDirty && !showDiscardConfirm) {
      setShowDiscardConfirm(true);
    } else {
      onClose();
    }
  }

  // Escape and a backdrop click: handleCloseAttempt, through the shared
  // overlay (topmost only, so the discard confirmation takes Escape first).

  // ─── Step 1 → 2 ────────────────────────────────────────────────────────
  function handleStep1Next() {
    const parsed = parseRepoUrl(repoUrl);
    if (!parsed) {
      setUrlError('Enter a valid GitHub repo URL (https://github.com/owner/name)');
      return;
    }
    setUrlError(null);
    setStep(2);
  }

  // ─── Step 2 → 3 (preview fetch with chosen classification per D-NEW-6) ───
  async function handleStep2Next() {
    if (!classification) return; // Next disabled until classification selected (D-NEW-9)
    const parsed = parseRepoUrl(repoUrl);
    if (!parsed) {
      setError('Invalid repo URL state — reload the wizard.');
      return;
    }
    setPreviewLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${project._id}/github/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // D-10 (Phase 16): body field renamed `profile` → `classification`.
        body: JSON.stringify({ owner: parsed.owner, name: parsed.name, classification }),
      });
      const data = (await res.json().catch(() => ({}))) as PreviewResult & { error?: string; hint?: string };
      if (res.status === 401 && data.error === 'session_expired') {
        const returnTo = encodeURIComponent(window.location.pathname);
        // A full page load: /login reads the session on the server.
        window.location.assign(`/login?error=session_expired&return_to=${returnTo}`);
        return;
      }
      if (!res.ok) {
        setError(migrateErrorText(data, res.status, 'migrate preview'));
        setPreviewLoading(false);
        return;
      }
      setPreviewResult(data);
      setScaffoldDecisions(buildInitialDecisions(data.files, templateVars));
      setStep(3);
    } catch (err) {
      logRefusal('migrate preview', 'network', err instanceof Error ? err.message : String(err));
      setError(LINK_FAILED);
    } finally {
      setPreviewLoading(false);
    }
  }

  // ─── Step 3 picker handlers ────────────────────────────────────────────

  function setMergeChoice(path: string, choice: PickerChoice) {
    if (!previewResult) return;
    const entry = previewResult.files.find((f) => f.path === path);
    if (!entry || entry.action !== 'merge') return;
    const renderedTemplate = renderTemplate(entry.template_content, templateVars);
    const custom = customContents[path];
    setScaffoldDecisions((prev) =>
      prev.map((d) =>
        d.path === path
          ? {
              ...d,
              pickerChoice: choice,
              resolvedContent: resolveMergeContent(entry, choice, custom, renderedTemplate),
            }
          : d,
      ),
    );
  }

  function setCustomContent(path: string, content: string) {
    setCustomContents((prev) => ({ ...prev, [path]: content }));
    const entry = previewResult?.files.find((f) => f.path === path);
    if (!entry) return;
    if (entry.action === 'merge') {
      const renderedTemplate = renderTemplate(entry.template_content, templateVars);
      setScaffoldDecisions((prev) =>
        prev.map((d) =>
          d.path === path
            ? {
                ...d,
                pickerChoice: 'custom',
                resolvedContent: resolveMergeContent(entry, 'custom', content, renderedTemplate),
              }
            : d,
        ),
      );
    } else if (entry.action === 'create') {
      setScaffoldDecisions((prev) =>
        prev.map((d) =>
          d.path === path
            ? { ...d, customized: true, resolvedContent: content }
            : d,
        ),
      );
    }
  }

  // ─── Step 4 submit ─────────────────────────────────────────────────────
  async function handleMigrate() {
    if (!classification || !previewResult) return;
    const parsed = parseRepoUrl(repoUrl);
    if (!parsed) {
      setError('Invalid repo URL state.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${project._id}/github/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: parsed.owner,
          name: parsed.name,
          // D-NEW-9 + Phase 16 D-10: body field renamed from `profile` to
          // `classification`. The link route still enforces the enum
          // ('coding' | 'outreach') per D-11.
          classification,
          scaffold_files: scaffoldDecisions.map((d) => ({
            path: d.path,
            content: d.resolvedContent,
            action: d.action,
          })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        project?: unknown;
        error?: string;
        hint?: string;
        install_url?: string;
      };
      if (!res.ok) {
        // Prefer server-provided friendly hint over the bare error code
        // (bug #7). install_url is appended when present so users hitting the
        // "app not installed" branch see the link.
        // Never a code or the status (David, 2026-12-20). The GitHub App's
        // install link stays: it is the next step, not a reason.
        const installHint =
          typeof data.install_url === 'string' && data.install_url.startsWith('https://github.com/')
            ? ` (install: ${data.install_url})`
            : '';
        setError(migrateErrorText(data, res.status, 'migrate link') + installHint);
        setSubmitting(false);
        return;
      }
      onSuccess(data.project);
      onClose();
    } catch (err) {
      logRefusal('migrate link', 'network', err instanceof Error ? err.message : String(err));
      setError(LINK_FAILED);
    } finally {
      setSubmitting(false);
    }
  }

  // Action counts for step 4 summary
  const counts = scaffoldDecisions.reduce(
    (acc, d) => {
      acc[d.action] += 1;
      return acc;
    },
    { create: 0, merge: 0, skip: 0 } as Record<'create' | 'merge' | 'skip', number>,
  );

  return (
    <>
      <Overlay
        open={isOpen}
        onClose={handleCloseAttempt}
        labelledBy={titleId}
        className="bg-[#232323] border border-[#383838] shadow-2xl w-full max-w-4xl max-h-[90vh]"
        style={{ color: '#EFECE7' }}
      >
          {/* Header with step indicator */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E2E2E]">
            <h2
              id={titleId}
              className="text-base font-semibold uppercase tracking-widest"
              style={{ color: '#EFECE7' }}
            >
              Migrate to GitHub — Step {step} of 4
            </h2>
            <button
              type="button"
              onClick={handleCloseAttempt}
              className="text-xl leading-none"
              style={{ color: '#A39C8F' }}
              aria-label="Close wizard"
            >
              ×
            </button>
          </div>

          <div className="px-6 py-4 space-y-4">
            {error ? (
              <div
                role="alert"
                className="text-xs px-3 py-2 border"
                style={{ color: '#EFECE7', borderColor: '#7a3a3a', background: '#3a1a1a' }}
              >
                {error}
              </div>
            ) : null}

            {/* Row 9, wizard steps: the old step fades out, the height moves,
                the new step fades in (200 ms in all); focus moves to it. */}
            <StepSwap stepKey={step}>
            {/* ─── Step 1 ─────────────────────────────────────────────── */}
            {step === 1 ? (
              <div className="space-y-3">
                <p className="text-sm" style={{ color: '#A39C8F' }}>
                  Paste the GitHub repository URL you want to link this project to.
                </p>
                {(() => {
                  const trimmed = repoUrl.trim();
                  const isValid = trimmed === '' || parseRepoUrl(trimmed) !== null;
                  const borderColor = isValid ? '#2E2E2E' : '#7a3a3a';
                  return (
                    <>
                      <input
                        type="url"
                        value={repoUrl}
                        onChange={(e) => {
                          // Block whitespace inline so a paste with stray
                          // spaces self-corrects (bug #2).
                          setRepoUrl(e.target.value.replace(/\s+/g, ''));
                          setUrlError(null);
                        }}
                        placeholder="https://github.com/owner/repo-name"
                        className="w-full px-3 py-2 bg-[#1a1a1a] border text-sm"
                        style={{ color: '#EFECE7', borderColor }}
                        aria-label="GitHub repository URL"
                        maxLength={TEXT.repoUrl}
                        aria-invalid={!isValid}
                      />
                      {!isValid ? (
                        <div
                          className="text-xs"
                          style={{ color: '#ff8888' }}
                          role="alert"
                        >
                          Enter a valid GitHub repo URL (https://github.com/owner/name)
                        </div>
                      ) : urlError ? (
                        <div
                          className="text-xs"
                          style={{ color: '#ff8888' }}
                          role="alert"
                        >
                          {urlError}
                        </div>
                      ) : null}
                    </>
                  );
                })()}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseAttempt}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#2E2E2E]"
                    style={{ color: '#A39C8F' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleStep1Next}
                    disabled={!parseRepoUrl(repoUrl)}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] disabled:opacity-40"
                    style={{ color: '#121212', background: '#EFECE7' }}
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}

            {/* ─── Step 2 (D-NEW-9: profile required) ─────────────────── */}
            {step === 2 ? (
              <div className="space-y-3">
                <p className="text-sm" style={{ color: '#A39C8F' }}>
                  Pick the profile preset that defines this project&apos;s base
                  folder structure.
                </p>
                <div className="grid grid-cols-1 gap-3">
                  {(['coding', 'outreach'] as const).map((p) => {
                    const prof = PROFILES[p];
                    const selected = classification === p;
                    return (
                      <label
                        key={p}
                        className="border px-4 py-3 cursor-pointer"
                        style={{
                          borderColor: selected ? '#EFECE7' : '#2E2E2E',
                          background: selected ? '#2a2a2a' : 'transparent',
                        }}
                      >
                        <input
                          type="radio"
                          name="classification"
                          value={p}
                          checked={selected}
                          onChange={() => setClassification(p)}
                          className="mr-3"
                        />
                        <span className="text-sm font-semibold uppercase tracking-widest">
                          {prof.name}
                        </span>
                        <p className="text-xs mt-1" style={{ color: '#A39C8F' }}>
                          {prof.description}
                        </p>
                      </label>
                    );
                  })}
                  <div
                    className="border px-4 py-3 opacity-50"
                    style={{ borderColor: '#2E2E2E' }}
                    title="Deferred to v2.x"
                  >
                    <span className="text-sm font-semibold uppercase tracking-widest">
                      MS Suite
                    </span>
                    <p className="text-xs mt-1" style={{ color: '#A39C8F' }}>
                      Deferred to v2.x.
                    </p>
                  </div>
                </div>
                <div className="flex justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#2E2E2E]"
                    style={{ color: '#A39C8F' }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleStep2Next}
                    disabled={!classification || previewLoading}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] disabled:opacity-40"
                    style={{ color: '#121212', background: '#EFECE7' }}
                  >
                    {previewLoading ? 'Checking…' : 'Next'}
                  </button>
                </div>
              </div>
            ) : null}

            {/* ─── Step 3 (D-NEW-6 REAL 3-way merge UI) ───────────────── */}
            {step === 3 && previewResult ? (
              <div className="space-y-3">
                {!previewResult.access ? (
                  <div
                    className="border px-4 py-3 text-xs"
                    style={{
                      color: '#EFECE7',
                      borderColor: '#7a3a3a',
                      background: '#3a1a1a',
                    }}
                  >
                    You don&apos;t have access to this repo. Ask the project owner to
                    add you on GitHub.
                    {' '}
                    <button
                      type="button"
                      onClick={handleStep2Next}
                      className="underline ml-2"
                    >
                      Refresh
                    </button>
                  </div>
                ) : previewResult.can_push === false ? (
                  <div
                    className="border px-4 py-3 text-xs"
                    style={{
                      color: '#EFECE7',
                      borderColor: '#7a3a3a',
                      background: '#3a1a1a',
                    }}
                  >
                    {/* Same text as the link route's refusal (link/route.ts). */}
                    You need write access to this repository to link it.
                  </div>
                ) : !previewResult.app_installed ? (
                  <div
                    className="border px-4 py-3 text-xs"
                    style={{
                      color: '#EFECE7',
                      borderColor: '#7a3a3a',
                      background: '#3a1a1a',
                    }}
                  >
                    team-sync GitHub App not installed on{' '}
                    <code>{parseRepoUrl(repoUrl)?.owner}</code>.
                    {' '}
                    <GithubOnlyLink
                      href="https://github.com/apps/teamsync-app/installations/new"
                      className="underline"
                    >
                      Install
                    </GithubOnlyLink>
                  </div>
                ) : null}

                <p className="text-xs" style={{ color: '#A39C8F' }}>
                  Review the per-file scaffold plan. For files that already
                  exist on the repo with different content, pick how to
                  reconcile them.
                </p>

                <div className="space-y-3">
                  {previewResult.files.map((entry, idx) => {
                    const decision = scaffoldDecisions[idx];
                    if (!decision) return null;
                    const renderedTemplate = renderTemplate(
                      entry.template_content,
                      templateVars,
                    );
                    return (
                      <ScaffoldRow
                        key={entry.path}
                        entry={entry}
                        defaultOpen={entry.action === 'merge'}
                      >
                        {/* ─── action='create' ────────────────────────── */}
                        {entry.action === 'create' ? (
                          <div className="space-y-2">
                            <p className="text-xs" style={{ color: '#A39C8F' }}>
                              File does not exist on the repo. The profile
                              template will be created.
                            </p>
                            <pre
                              className="text-xs px-2 py-2 bg-[#1a1a1a] overflow-x-auto"
                              style={{ color: '#EFECE7' }}
                            >
                              {decision.resolvedContent}
                            </pre>
                            <CustomizeDisclosure>
                              <textarea
                                value={decision.resolvedContent}
                                onChange={(e) =>
                                  setCustomContent(entry.path, e.target.value)
                                }
                                maxLength={TEXT.scaffoldFile}
                                rows={8}
                                className="w-full mt-2 px-2 py-2 bg-[#1a1a1a] border border-[#2E2E2E] text-xs"
                                style={{ color: '#EFECE7' }}
                              />
                            </CustomizeDisclosure>
                          </div>
                        ) : null}

                        {/* ─── action='skip' (D-NEW-6 rename) ─────────── */}
                        {entry.action === 'skip' ? (
                          <div className="space-y-2">
                            <p className="text-xs" style={{ color: '#A39C8F' }}>
                              Repo content already matches the profile
                              template. Nothing will be overwritten.
                            </p>
                            <pre
                              className="text-xs px-2 py-2 bg-[#1a1a1a] overflow-x-auto"
                              style={{ color: '#A39C8F' }}
                            >
                              {entry.existing_content ?? ''}
                            </pre>
                          </div>
                        ) : null}

                        {/* ─── action='merge' (D-NEW-6 REAL 3-way) ────── */}
                        {entry.action === 'merge' ? (
                          <MergePicker
                            entry={entry}
                            decision={decision}
                            renderedTemplate={renderedTemplate}
                            customContent={customContents[entry.path]}
                            onChoose={(choice) =>
                              setMergeChoice(entry.path, choice)
                            }
                            onCustomChange={(value) =>
                              setCustomContent(entry.path, value)
                            }
                          />
                        ) : null}
                      </ScaffoldRow>
                    );
                  })}
                </div>

                <div className="flex justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#2E2E2E]"
                    style={{ color: '#A39C8F' }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    disabled={
                      !previewResult.access ||
                      previewResult.can_push === false ||
                      !previewResult.app_installed
                    }
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] disabled:opacity-40"
                    style={{ color: '#121212', background: '#EFECE7' }}
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}

            {/* ─── Step 4 (Confirm — D-NEW-9 classification in body) ─────── */}
            {step === 4 && previewResult && classification ? (
              <div className="space-y-3">
                <p className="text-sm" style={{ color: '#A39C8F' }}>
                  Review the migration plan and confirm.
                </p>
                <table
                  className="w-full text-xs border border-[#2E2E2E]"
                  style={{ color: '#EFECE7' }}
                >
                  <tbody>
                    <tr>
                      <td className="px-3 py-2 border-b border-[#2E2E2E] uppercase tracking-widest">
                        Profile
                      </td>
                      <td className="px-3 py-2 border-b border-[#2E2E2E]">{classification}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 border-b border-[#2E2E2E] uppercase tracking-widest">
                        Repo
                      </td>
                      <td className="px-3 py-2 border-b border-[#2E2E2E]">
                        <code>{previewResult.repo_url}</code>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 border-b border-[#2E2E2E] uppercase tracking-widest">
                        Default branch
                      </td>
                      <td className="px-3 py-2 border-b border-[#2E2E2E]">
                        <code>{previewResult.default_branch ?? 'main'}</code>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 uppercase tracking-widest">
                        Files
                      </td>
                      <td className="px-3 py-2">
                        {counts.create} create · {counts.merge} merge · {counts.skip} skip
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="flex justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#2E2E2E]"
                    style={{ color: '#A39C8F' }}
                    disabled={submitting}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleMigrate}
                    disabled={submitting}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] disabled:opacity-40"
                    style={{ color: '#121212', background: '#EFECE7' }}
                  >
                    {submitting ? 'Migrating…' : 'Migrate'}
                  </button>
                </div>
              </div>
            ) : null}
            </StepSwap>
          </div>
      </Overlay>

      <DiscardConfirmDialog
        isOpen={showDiscardConfirm}
        // A1 (v2.0.11): the same text as every panel that holds input.
        message={DISCARD_CLOSE_MESSAGE}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onClose();
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </>
  );
}

// ─── Step 3 row + picker sub-components ──────────────────────────────────

/**
 * ScaffoldRow — per-file accordion in Step 3 (bug #4). Uses the grid-rows
 * 0fr/1fr pattern from ProjectRepoView.DocsAccordion so the open/close animates
 * smoothly under 350ms, with a chevron that rotates in lockstep.
 */
function ScaffoldRow({
  entry,
  defaultOpen,
  children,
}: {
  entry: PreviewFileEntry;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const actionBg =
    entry.action === 'create'
      ? '#2a4a2a'
      : entry.action === 'merge'
        ? '#4a3a2a'
        : '#2E2E2E';
  const actionLabel =
    entry.action === 'skip' ? 'Keep existing (no scaffold)' : entry.action;
  return (
    <div className="border border-[#2E2E2E]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 cursor-pointer flex items-center gap-2 text-left"
        aria-expanded={open}
        aria-controls={panelId}
        style={{ color: '#EFECE7' }}
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-[#A39C8F] flex-shrink-0"
          style={{
            transition: 'transform 250ms ease-in-out',
            transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
          }}
        >
          <path d="M4 2l4 4-4 4" />
        </svg>
        <span
          className="inline-block btn-trim btn-pad-0.5 text-[10px]/[14px] uppercase tracking-widest flex-shrink-0"
          style={{ background: actionBg }}
        >
          {actionLabel}
        </span>
        <code className="text-sm flex-1 truncate">{entry.path}</code>
        <span
          className="text-[10px]/[14px] flex-shrink-0"
          style={{ color: '#A39C8F' }}
        >
          {entry.description}
        </span>
      </button>
      {/* Row 9: the height, then the fade (closing: the fade, then the
          height), 200 ms in all; kept mounted (the picker's state lives inside). */}
      <Collapse open={open} id={panelId}>
          <div className="px-3 py-2 border-t border-[#2E2E2E] space-y-2">
            {children}
          </div>
      </Collapse>
    </div>
  );
}

/**
 * "Customize" under a file to create: a button and a Collapse in place of a
 * native <details> (which can't animate its height). Row 9: the height, then
 * the fade, 200 ms in all. Kept mounted, as <details> kept the textarea.
 */
function CustomizeDisclosure({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex items-center gap-1.5 text-xs cursor-pointer"
        style={{ color: '#A39C8F' }}
      >
        <svg
          width="8"
          height="8"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`flex-shrink-0 ${open ? 'rotate-90' : ''}`}
        >
          <path d="M4 2l4 4-4 4" />
        </svg>
        Customize
      </button>
      <Collapse open={open} id={bodyId}>
        {children}
      </Collapse>
    </div>
  );
}

/** Per-picker subtext explaining what the choice does (bug #3). */
function pickerSubtext(choice: PickerChoice, hasV1Content: boolean): string {
  switch (choice) {
    case 'mine':
      return hasV1Content
        ? 'Use the v1 content as-is.'
        : 'No v1 content available in v2.0.';
    case 'theirs':
      return 'Use the repo content as-is — nothing on GitHub will be overwritten.';
    case 'both':
      return hasV1Content
        ? 'Concatenate v1 content + separator + repo content.'
        : 'Concatenate the profile template + separator + repo content (no v1 in v2.0).';
    case 'custom':
      return 'Edit the resolved content in the textarea below.';
  }
}

/**
 * MergePicker — Step 3 reconciliation UI for merge-action files (bugs #3 + #5).
 *
 * Layout:
 *   1. 3-column diff (v1 / template / repo) — unchanged from prior version.
 *   2. Full-width 4-button picker grid with prominent selected state.
 *   3. Dynamic subtext under the picker explaining the current choice.
 *   4. "Result preview" panel showing the resolved content that will be
 *      committed — gives visible feedback for every picker click, including
 *      BOTH (which previously updated state silently with no UI feedback).
 *   5. Custom textarea only when 'custom' is selected.
 */
function MergePicker({
  entry,
  decision,
  renderedTemplate,
  customContent,
  onChoose,
  onCustomChange,
}: {
  entry: PreviewFileEntry;
  decision: ScaffoldDecision;
  renderedTemplate: string;
  customContent: string | undefined;
  onChoose: (choice: PickerChoice) => void;
  onCustomChange: (value: string) => void;
}) {
  const hasV1Content = entry.v1_content !== null;
  const choices: PickerChoice[] = ['mine', 'theirs', 'both', 'custom'];
  return (
    <div className="space-y-2">
      <p className="text-xs" style={{ color: '#A39C8F' }}>
        File exists on the repo with different content. Pick how to reconcile.
      </p>

      {/* 3-column side-by-side diff */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <div
            className="text-[10px]/[14px] uppercase tracking-widest mb-1"
            style={{ color: '#A39C8F' }}
          >
            v1 (Mine)
          </div>
          <pre
            className="text-xs px-2 py-2 bg-[#1a1a1a] overflow-auto max-h-40"
            style={{ color: hasV1Content ? '#EFECE7' : '#666' }}
          >
            {entry.v1_content ?? '(none in v2.0)'}
          </pre>
        </div>
        <div>
          <div
            className="text-[10px]/[14px] uppercase tracking-widest mb-1"
            style={{ color: '#A39C8F' }}
          >
            Template
          </div>
          <pre
            className="text-xs px-2 py-2 bg-[#1a1a1a] overflow-auto max-h-40"
            style={{ color: '#EFECE7' }}
          >
            {renderedTemplate}
          </pre>
        </div>
        <div>
          <div
            className="text-[10px]/[14px] uppercase tracking-widest mb-1"
            style={{ color: '#A39C8F' }}
          >
            Repo (Theirs)
          </div>
          <pre
            className="text-xs px-2 py-2 bg-[#1a1a1a] overflow-auto max-h-40"
            style={{ color: '#EFECE7' }}
          >
            {entry.existing_content ?? ''}
          </pre>
        </div>
      </div>

      {/* Full-width Mine / Theirs / Both / Custom picker (bug #3) */}
      <div className="grid grid-cols-4 gap-2">
        {choices.map((choice) => {
          const disabled = choice === 'mine' && !hasV1Content;
          const selected = decision.pickerChoice === choice;
          return (
            <button
              key={choice}
              type="button"
              disabled={disabled}
              onClick={() => onChoose(choice)}
              className="w-full btn-trim btn-pad-2 text-xs uppercase tracking-widest border disabled:opacity-30"
              style={{
                borderColor: selected ? '#EFECE7' : '#2E2E2E',
                color: selected ? '#121212' : '#EFECE7',
                background: selected ? '#EFECE7' : 'transparent',
              }}
              title={
                disabled
                  ? 'No v1 content available in v2.0 — restoring in v2.1'
                  : undefined
              }
            >
              {choice}
            </button>
          );
        })}
      </div>

      {/* Dynamic subtext explaining the current choice (bug #3) */}
      {decision.pickerChoice ? (
        <p className="text-[11px]/[16px]" style={{ color: '#A39C8F' }}>
          {pickerSubtext(decision.pickerChoice, hasV1Content)}
        </p>
      ) : null}

      {/* Result preview — visible feedback for every picker click (bug #5) */}
      <div>
        <div
          className="text-[10px]/[14px] uppercase tracking-widest mb-1"
          style={{ color: '#A39C8F' }}
        >
          Result · what will be committed
        </div>
        <pre
          className="text-xs px-2 py-2 bg-[#1a1a1a] overflow-auto max-h-40"
          style={{ color: '#EFECE7' }}
        >
          {decision.resolvedContent || '(empty)'}
        </pre>
      </div>

      {/* Custom textarea — only when 'custom' selected */}
      {decision.pickerChoice === 'custom' ? (
        <textarea
          value={customContent ?? entry.existing_content ?? ''}
          onChange={(e) => onCustomChange(e.target.value)}
          maxLength={TEXT.scaffoldFile}
          rows={8}
          className="w-full px-2 py-2 bg-[#1a1a1a] border border-[#2E2E2E] text-xs"
          style={{ color: '#EFECE7' }}
          aria-label={`Custom content for ${entry.path}`}
        />
      ) : null}
    </div>
  );
}
