'use client';

import { useId, useState } from 'react';
import { DiscardConfirmDialog, DISCARD_CLOSE_MESSAGE } from './ConfirmDialog';
import Overlay from './ui/Overlay';
import StepSwap from './ui/StepSwap';
import ClassificationPicker from './ClassificationPicker';
import { parseRepoUrl } from '@/lib/github/parseRepoUrl';
import { TEXT } from '@/lib/limits';
import { importErrorMessage } from '@/lib/import-error';
import type { YmlProblem } from '@/lib/yml-problem-text';
import { YmlProblemList } from './repo/YmlProblemList';
import { PROJECT_NOT_RESTORED, errorText, logRefusal } from './error-text';

// The import line's approved general failure ("Import failed. Try again.",
// lib/import-error.ts), for a preview that failed for a reason the modal
// can't name. Never a code or the status (David, 2026-12-20).
const PREVIEW_FAILED = importErrorMessage(undefined);
import { useIsDemo } from '@/components/demo/demo-client';
import { DEMO_REPO_TEXT, DemoRepoChoices, useDemoCatalog } from '@/components/demo/DemoRepoCatalog';
import GithubOnlyLink from '@/components/links/GithubOnlyLink';

/**
 * ImportFromGitHubModal — Phase 16 D-20 sub-modal driving the import flow.
 *
 * Five-state machine (single modal shell, branching content):
 *   1. 'url'           — URL entry (initial state)
 *   2. 'install-gate'  — teamsync GitHub App not installed on the org (D-03)
 *   3. 'review'        — yml-exists-valid OR yml-missing (collapsed per D-04;
 *                        ClassificationPicker is readOnly when yml exists,
 *                        editable when yml missing)
 *   4. 'yml-malformed' — parser errors block import (D-08)
 *   5. 'already-linked'— repo already imported by another project (D-07)
 *
 * Plan 16-02 ships POST /api/github/import/preview (the probe endpoint this
 * modal calls) and the parseRepoUrl lib at @/lib/github/parseRepoUrl. Plan
 * 16-03 originally shipped an inline copy; the post-Wave-2 merge cleanup
 * (this commit) replaces the inline helper with a re-export of the shared
 * lib so the named-export surface is preserved for the test file and any
 * future consumers without duplicating the regex literal.
 *
 * Plan boundary: this plan does NOT mount the modal into ProjectForm — that's
 * Plan 16-04. The component exports a clean callback API (onImport, onClose)
 * for the parent form to wire into its applyParsedFields + import-meta state.
 */

// Re-export the shared lib's parseRepoUrl so the modal's existing named-export
// surface (consumed by ImportFromGitHubModal.test.tsx) keeps working without
// duplicating the regex literal across two files.
export { parseRepoUrl };

// ─── Types ────────────────────────────────────────────────────────────────

/** Detected/declared repo section (D-04 review-screen preview). */
export interface ImportSection {
  name: string;
  path: string;
  render: string;
}

/**
 * A `.team-sync.yml` problem as the preview route sends it: its code, variant
 * and the values its sentence names, never the validator's message
 * (lib/yml-problem-text.ts).
 */
export type ImportYmlError = YmlProblem;

/**
 * Probe response shape from POST /api/github/import/preview (Plan 16-02 D-17).
 * Optional fields populate conditionally on yml_status and already_linked
 * presence; the modal narrows based on the shape it receives.
 */
// Same text as the import route's refusal (api/projects/import/route.ts).
const NO_PUSH_FOR_IMPORT =
  'Importing this repository adds .team-sync.yml, which needs write access. Ask the repository owner for it, or choose another repository.';

export interface ProbeResponse {
  owner: string;
  name: string;
  default_branch: string;
  app_installed: boolean;
  access: boolean;
  /** The caller's own push access (import/preview/route.ts). */
  can_push?: boolean;
  repo_description: string | null;
  readme_present: boolean;
  yml_status: 'exists_valid' | 'exists_malformed' | 'missing';
  yml_classification?: string;
  yml_sections?: ImportSection[];
  yml_errors?: ImportYmlError[];
  detected_sections?: ImportSection[];
  heuristic_classification: string;
  suggested_classifications: string[];
  already_linked_to_project_id?: string;
  already_linked_project_title?: string;
  /**
   * Status of the already-linked project. 'archived' means the project was
   * archived: invisible in the default list view but still holding the repo.
   * The already-linked step offers a RESTORE action for this case instead of
   * a dead-end block.
   */
  already_linked_project_status?: 'active' | 'paused' | 'archived';
  /** Present when the install gate fires (412 response captured into state). */
  install_url?: string;
}

/** Auto-fill payload sent to the parent form (D-05). */
export interface ImportParsedFields {
  title: string;
  description: string;
  paths: Array<{ path: string; type: 'git'; branch: string }>;
  tags: Array<{ slug: string; label: string }>;
  classification: string;
  tracking_mode: 'manual';
}

/** Hidden form metadata carried alongside parsed fields (D-05 _import_meta). */
export interface ImportMeta {
  url: string;
  owner: string;
  name: string;
  default_branch: string;
  yml_exists: boolean;
  yml_was_malformed: boolean;
  detected_sections?: ImportSection[];
  classification: string;
}

interface ImportFromGitHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (parsedFields: ImportParsedFields, importMeta: ImportMeta) => void;
}

type Step =
  | 'url'
  | 'install-gate'
  | 'review'
  | 'yml-malformed'
  | 'already-linked';

// ─── Component ────────────────────────────────────────────────────────────

export default function ImportFromGitHubModal({
  isOpen,
  onClose,
  onImport,
}: ImportFromGitHubModalProps) {
  const [step, setStep] = useState<Step>('url');
  const [repoUrl, setRepoUrl] = useState('');
  // The demo copy imports only its curated repos: list them to pick from.
  const demo = useIsDemo();
  const demoRepos = useDemoCatalog(demo);
  const [probeResult, setProbeResult] = useState<ProbeResponse | null>(null);
  const [classification, setClassification] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  // Restore flow for an ARCHIVED already-linked project (soft-deleted ghost).
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Reset all state when the modal opens again, in the render that opens it,
  // so it starts at step 1 with no frame of the last import's step (and no
  // step change for StepSwap to play). Closing keeps the steps while the
  // modal fades out.
  const [openSeen, setOpenSeen] = useState(isOpen);
  if (isOpen !== openSeen) {
    setOpenSeen(isOpen);
    if (isOpen) {
      setStep('url');
      setRepoUrl('');
      setProbeResult(null);
      setClassification('');
      setIsLoading(false);
      setProbeError(null);
      setShowDiscardConfirm(false);
      setIsRestoring(false);
      setRestoreError(null);
    }
  }

  // The page behind is locked by the shared overlay (ui/overlay-stack.ts),
  // counted, so closing this over New project leaves the page locked.
  const titleId = useId();

  // Dirty-state derivation (PATTERNS §G; MigrateRepoWizard:224-229).
  // URL state is dirty if URL non-empty; all later states are dirty.
  const isDirty = step !== 'url' || repoUrl.trim().length > 0;

  // The steps stay as they are while the modal fades out; the open effect
  // above resets them when it next opens.
  function handleClose(): void {
    setShowDiscardConfirm(false);
    onClose();
  }

  function handleCloseAttempt(): void {
    if (isDirty && !showDiscardConfirm) {
      setShowDiscardConfirm(true);
    } else {
      handleClose();
    }
  }

  /**
   * Restore an ARCHIVED already-linked project (the soft-deleted ghost the
   * dup-check hit). PATCHing status back to 'active' brings it back into the
   * default project list with all its threads/tasks/history intact, then we
   * hand the user straight to the restored project. Full navigation (not a
   * client-side push) so the project page and any later /projects visit render
   * fresh instead of from the 30s client router cache.
   */
  async function handleRestoreArchived(): Promise<void> {
    const id = probeResult?.already_linked_to_project_id;
    if (!id || isRestoring) return;
    setIsRestoring(true);
    setRestoreError(null);
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'active' }),
      });
      if (!res.ok) {
        logRefusal('import restore', res.status);
        setRestoreError(PROJECT_NOT_RESTORED);
        setIsRestoring(false);
        return;
      }
      window.location.href = `/projects/${id}`;
    } catch {
      logRefusal('import restore', 'network');
      setRestoreError(PROJECT_NOT_RESTORED);
      setIsRestoring(false);
    }
  }

  // Escape and a backdrop click: handleCloseAttempt, through the shared
  // overlay, which sends Escape to the topmost overlay only (the discard
  // confirmation takes it while it is open).

  // `url`: a repo chosen from the demo copy's list, probed straight away.
  async function handleProbe(url: string = repoUrl): Promise<void> {
    setProbeError(null);
    const parsed = parseRepoUrl(url);
    if (!parsed) {
      setProbeError('Enter a full GitHub URL like https://github.com/owner/repo');
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch('/api/github/import/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<ProbeResponse> & {
        error?: string;
      };

      // 401 session expired — redirect to login per Plan 16-02 D-17
      if (res.status === 401 && json.error === 'session_expired') {
        const returnTo = encodeURIComponent(window.location.pathname);
        window.location.href = `/login?error=session_expired&return_to=${returnTo}`;
        return;
      }

      // 412 install-gate: capture install_url, transition to gate state.
      if (res.status === 412 && json.error === 'app_not_installed_on_org') {
        setProbeResult(json as ProbeResponse);
        setStep('install-gate');
        return;
      }

      if (res.status === 400) {
        logRefusal('import preview', res.status, json.error);
        setProbeError(errorText(json.error, 'Invalid URL.'));
        return;
      }
      if (res.status === 403 && json.error === 'no_access') {
        setProbeError("You don't have read access to this repo on GitHub.");
        return;
      }
      if (res.status === 404 && json.error === 'repo_not_found') {
        setProbeError(demo ? DEMO_REPO_TEXT.notInCatalog : 'Repo not found. Check the URL and try again.');
        return;
      }
      if (!res.ok) {
        // The import line's approved sentence for the route's code
        // (rate_limited, no_github_token, …) or its general failure.
        logRefusal('import preview', res.status, json.error);
        setProbeError(errorText(importErrorMessage(json.error), PREVIEW_FAILED));
        return;
      }

      const data = json as ProbeResponse;
      setProbeResult(data);

      // 200 branch dispatch — order matters: duplicate-link supersedes yml
      // status (D-07: even a valid yml on an already-linked repo should
      // route to the already-linked state).
      if (data.already_linked_to_project_id) {
        setStep('already-linked');
        return;
      }
      // With no .team-sync.yml the import commits one, which needs push access
      // (import/route.ts); say so now, not after the whole form is filled in.
      // The demo copy writes no file, so its curated repos import without it.
      if (data.yml_status === 'missing' && data.can_push === false && !demo) {
        setProbeError(NO_PUSH_FOR_IMPORT);
        return;
      }
      if (data.yml_status === 'exists_malformed') {
        setStep('yml-malformed');
        return;
      }
      if (data.yml_status === 'exists_valid') {
        setClassification(data.yml_classification ?? '');
        setStep('review');
        return;
      }
      // yml_status === 'missing'
      setClassification(data.heuristic_classification);
      setStep('review');
    } catch (err) {
      logRefusal('import preview', 'network', err instanceof Error ? err.message : String(err));
      setProbeError(PREVIEW_FAILED);
    } finally {
      setIsLoading(false);
    }
  }

  function handleImport(): void {
    if (!probeResult) return;
    const parsedFields: ImportParsedFields = {
      title: probeResult.name,
      description: probeResult.repo_description ?? '',
      // The repo's sections are folders inside the GitHub repo, recorded in its
      // .team-sync.yml; they are not folders on this server, so they never go
      // into `paths` (server folders the nightly job scans, lib/tracked-paths.ts).
      paths: [],
      tags: [],
      classification,
      tracking_mode: 'manual',
    };
    const importMeta: ImportMeta = {
      url: repoUrl,
      owner: probeResult.owner,
      name: probeResult.name,
      default_branch: probeResult.default_branch,
      yml_exists: probeResult.yml_status === 'exists_valid',
      yml_was_malformed: false,
      detected_sections: probeResult.detected_sections,
      classification,
    };
    onImport(parsedFields, importMeta);
    handleClose();
  }

  const parsedUrl = parseRepoUrl(repoUrl);
  const ownerForCopy = parsedUrl?.owner ?? probeResult?.owner ?? '';

  return (
    <>
      <Overlay
        open={isOpen}
        onClose={handleCloseAttempt}
        labelledBy={titleId}
        className="w-full max-w-3xl max-h-[90vh] shadow-2xl"
        style={{
          background: '#232323',
          color: '#EFECE7',
          border: '1px solid #2E2E2E',
        }}
        panelProps={{ onClick: (e) => e.stopPropagation() }}
      >
          <div
            className="flex items-center justify-between px-6 py-4"
            style={{ borderBottom: '1px solid #2E2E2E' }}
          >
            <h2
              id={titleId}
              className="text-base font-semibold uppercase tracking-widest"
            >
              Import from GitHub
            </h2>
            <button
              type="button"
              onClick={handleCloseAttempt}
              className="text-xl leading-none"
              style={{ color: '#A39C8F' }}
              aria-label="Close import modal"
            >
              ×
            </button>
          </div>

          {/* Row 9, wizard steps: the old step fades out, the height moves,
              the new step fades in (200 ms in all); focus moves to it. */}
          <StepSwap stepKey={step} className="px-6 py-4" stepClassName="space-y-4">
            {/* ─── State 1: 'url' ─────────────────────────────────────── */}
            {step === 'url' && (
              <div className="space-y-3">
                <p className="text-sm" style={{ color: '#A39C8F' }}>
                  Paste the GitHub repository URL you want to import as a new
                  project.
                </p>
                <input
                  type="url"
                  value={repoUrl}
                  onChange={(e) => {
                    setRepoUrl(e.target.value.replace(/\s+/g, ''));
                    setProbeError(null);
                  }}
                  placeholder="https://github.com/owner/repo"
                  aria-label="GitHub repository URL"
                  maxLength={TEXT.repoUrl}
                  className="w-full px-3 py-2 text-sm"
                  style={{
                    color: '#EFECE7',
                    background: '#1a1a1a',
                    border: `1px solid ${probeError ? '#7a3a3a' : '#2E2E2E'}`,
                  }}
                />
                {demo && demoRepos && demoRepos.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                      {DEMO_REPO_TEXT.importHeading}
                    </p>
                    <DemoRepoChoices
                      repos={demoRepos}
                      disabled={isLoading}
                      onChoose={(r) => {
                        const url = `https://github.com/${r.owner}/${r.name}`;
                        setRepoUrl(url);
                        void handleProbe(url);
                      }}
                    />
                  </div>
                )}
                {probeError && (
                  <div
                    role="alert"
                    className="text-xs px-3 py-2"
                    style={{
                      color: '#EFECE7',
                      borderColor: '#7a3a3a',
                      background: '#3a1a1a',
                      border: '1px solid #7a3a3a',
                    }}
                  >
                    {probeError}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseAttempt}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border"
                    style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleProbe()}
                    disabled={isLoading || repoUrl.trim().length === 0}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border disabled:opacity-40"
                    style={{
                      color: '#121212',
                      background: '#EFECE7',
                      borderColor: '#EFECE7',
                    }}
                  >
                    {isLoading ? 'Checking…' : 'Preview'}
                  </button>
                </div>
              </div>
            )}

            {/* ─── State 2: 'install-gate' (D-03) ─────────────────────── */}
            {step === 'install-gate' && probeResult && (
              <div className="space-y-3">
                <div
                  className="border px-4 py-3 text-xs"
                  style={{
                    color: '#EFECE7',
                    borderColor: '#7a3a3a',
                    background: '#3a1a1a',
                  }}
                >
                  teamsync-app isn&apos;t installed on{' '}
                  <code>{ownerForCopy}</code>.
                  {probeResult.install_url && (
                    <>
                      {' '}
                      <GithubOnlyLink
                        href={probeResult.install_url}
                        className="underline"
                      >
                        Install on GitHub →
                      </GithubOnlyLink>
                    </>
                  )}
                </div>
                <p className="text-xs" style={{ color: '#A39C8F' }}>
                  Once installed, click &ldquo;Retry probe&rdquo; to continue.
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseAttempt}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border"
                    style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleProbe()}
                    disabled={isLoading}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border disabled:opacity-40"
                    style={{
                      color: '#121212',
                      background: '#EFECE7',
                      borderColor: '#EFECE7',
                    }}
                  >
                    {isLoading ? 'Checking…' : 'Retry probe'}
                  </button>
                </div>
              </div>
            )}

            {/* ─── State 3: 'review' (yml exists OR missing) ──────────── */}
            {step === 'review' && probeResult && (
              <div className="space-y-4">
                <section className="space-y-1">
                  <div className="text-[10px]/[14px] uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                    Repository
                  </div>
                  <div className="text-sm">
                    <code>
                      {probeResult.owner}/{probeResult.name}
                    </code>{' '}
                    <span style={{ color: '#A39C8F' }}>
                      (branch: <code>{probeResult.default_branch}</code>)
                    </span>
                  </div>
                  {probeResult.repo_description && (
                    <div className="text-xs" style={{ color: '#A39C8F' }}>
                      {probeResult.repo_description}
                    </div>
                  )}
                  <div className="text-xs" style={{ color: '#A39C8F' }}>
                    {probeResult.readme_present
                      ? 'README.md found ✓'
                      : 'No README exists for this project'}
                  </div>
                </section>

                <section className="space-y-2">
                  <div className="text-[10px]/[14px] uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                    .team-sync.yml
                  </div>
                  {probeResult.yml_status === 'exists_valid' ? (
                    <>
                      <div className="text-xs" style={{ color: '#A39C8F' }}>
                        Custom yml found (classification:{' '}
                        <code>{probeResult.yml_classification}</code>)
                      </div>
                      <ClassificationPicker
                        value={probeResult.yml_classification ?? ''}
                        baseline={['coding', 'outreach']}
                        suggestions={probeResult.suggested_classifications}
                        onChange={() => {
                          /* readOnly — never fires (D-06) */
                        }}
                        readOnly={true}
                      />
                    </>
                  ) : (
                    <>
                      <div className="text-xs" style={{ color: '#A39C8F' }}>
                        {demo ? (
                          DEMO_REPO_TEXT.noYml
                        ) : (
                          <>
                            No <code>.team-sync.yml</code> — one will be created on
                            project create.
                          </>
                        )}
                      </div>
                      <ClassificationPicker
                        value={classification}
                        baseline={['coding', 'outreach']}
                        suggestions={probeResult.suggested_classifications}
                        onChange={setClassification}
                      />
                    </>
                  )}
                </section>

                <section className="space-y-2">
                  <div className="text-[10px]/[14px] uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                    Sections
                  </div>
                  <ul className="text-xs space-y-1">
                    {(probeResult.yml_status === 'exists_valid'
                      ? probeResult.yml_sections ?? []
                      : probeResult.detected_sections ?? []
                    ).map((s) => (
                      <li key={s.path}>
                        <code>{s.name}</code>{' '}
                        <span style={{ color: '#A39C8F' }}>
                          — {s.path} ({s.render})
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseAttempt}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border"
                    style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleImport}
                    disabled={classification.trim().length === 0}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border disabled:opacity-40"
                    style={{
                      color: '#121212',
                      background: '#EFECE7',
                      borderColor: '#EFECE7',
                    }}
                  >
                    Import as Project
                  </button>
                </div>
              </div>
            )}

            {/* ─── State 4: 'yml-malformed' (D-08) ────────────────────── */}
            {step === 'yml-malformed' && probeResult && (
              <div className="space-y-3">
                <div
                  className="border px-4 py-3 text-xs space-y-2"
                  style={{
                    color: '#EFECE7',
                    borderColor: '#7a3a3a',
                    background: '#3a1a1a',
                  }}
                >
                  <div className="font-semibold">
                    Cannot import — <code>.team-sync.yml</code> has errors:
                  </div>
                  {/* What is wrong in the repo's own file, one approved sentence
                      per problem: the one exception to the no-detail rule
                      (David, 2026-12-21; lib/yml-problem-text.ts). */}
                  <YmlProblemList problems={probeResult.yml_errors ?? []} />
                  <div style={{ color: '#A39C8F' }}>
                    Fix the yml in the repo and click [Retry probe].
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseAttempt}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border"
                    style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleProbe()}
                    disabled={isLoading}
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border disabled:opacity-40"
                    style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                  >
                    {isLoading ? 'Checking…' : 'Retry probe'}
                  </button>
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border opacity-40"
                    style={{
                      color: '#121212',
                      background: '#EFECE7',
                      borderColor: '#EFECE7',
                    }}
                  >
                    Import as Project
                  </button>
                </div>
              </div>
            )}

            {/* ─── State 5: 'already-linked' (D-07) ───────────────────── */}
            {/* Two variants: a LIVE duplicate (active/paused — the original
                dead-end with an "Open existing" escape) and an ARCHIVED ghost
                (archiving hides the project from the default list while it
                still holds the repo link — offer RESTORE). */}
            {step === 'already-linked' && probeResult && (
              <div className="space-y-3">
                {probeResult.already_linked_project_status === 'archived' ? (
                  <>
                    <div
                      className="border px-4 py-3 text-xs"
                      style={{
                        color: '#EFECE7',
                        borderColor: '#2E2E2E',
                        background: '#232323',
                      }}
                      data-testid="already-linked-archived"
                    >
                      Repo{' '}
                      <code>
                        {probeResult.owner}/{probeResult.name}
                      </code>{' '}
                      was imported as project &lsquo;
                      {probeResult.already_linked_project_title}&rsquo;, which
                      is archived. Restore it to bring it back to your project
                      list — its threads, tasks, and history are preserved.
                    </div>
                    {restoreError && (
                      <div className="text-xs" style={{ color: '#EF4444' }} role="alert">
                        {restoreError}
                      </div>
                    )}
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseAttempt}
                        className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border"
                        style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleRestoreArchived}
                        disabled={isRestoring}
                        className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border disabled:opacity-50"
                        style={{
                          color: '#121212',
                          background: '#EFECE7',
                          borderColor: '#EFECE7',
                        }}
                      >
                        {isRestoring ? 'Restoring…' : 'Restore project →'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="border px-4 py-3 text-xs"
                      style={{
                        color: '#EFECE7',
                        borderColor: '#7a3a3a',
                        background: '#3a1a1a',
                      }}
                    >
                      Repo{' '}
                      <code>
                        {probeResult.owner}/{probeResult.name}
                      </code>{' '}
                      is already imported as project &lsquo;
                      {probeResult.already_linked_project_title}&rsquo;.
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseAttempt}
                        className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border"
                        style={{ color: '#A39C8F', borderColor: '#2E2E2E' }}
                      >
                        Cancel
                      </button>
                      <a
                        href={`/projects/${probeResult.already_linked_to_project_id}`}
                        className="btn-trim btn-pad-2 text-xs uppercase tracking-widest border inline-block"
                        style={{
                          color: '#121212',
                          background: '#EFECE7',
                          borderColor: '#EFECE7',
                        }}
                      >
                        Open existing →
                      </a>
                    </div>
                  </>
                )}
              </div>
            )}
          </StepSwap>
      </Overlay>

      <DiscardConfirmDialog
        isOpen={showDiscardConfirm}
        // A1 (v2.0.11): the same text as every panel that holds input.
        message={DISCARD_CLOSE_MESSAGE}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          handleClose();
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </>
  );
}
