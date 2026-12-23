'use client';

/**
 * ProjectRepoView — top-level v2-mode client orchestrator for the REPO tab.
 *
 * Reorganized (2026-07-03) from a vertical stack of section blocks into a
 * VSCode-like two-pane workbench (see `RepoWorkbench`): a persistent left
 * explorer + a right content pane with an open-files tab strip (README open
 * by default). This orchestrator retains the page chrome and the data wiring;
 * the two-pane file-viewer experience lives in `RepoWorkbench` /
 * `FileContentPane` / the adapted `CodeFileTree`.
 *
 * Responsibilities:
 *   1. Render the top-of-page banner stack (rate-limit, invalid-yml, deviation).
 *   2. Render the header: owner/name, "Last fetched" (relative + ISO/sha/
 *      source/TRUNCATED tooltip), the "Show non-renderable" toggle, Refresh.
 *   3. Render `WikilinkBuildBar` + the (canPush-gated) `ObsidianModeToggle`.
 *   4. Mount the `RepoWorkbench` (explorer + tabs + content), threading the
 *      structure, permissions, wikilink resolver, and refresh-prompt callback.
 *   5. Mount `useRepoRefresh` for background refresh + cross-tab
 *      BroadcastChannel signaling, and surface the Updated toast.
 *
 * `ProjectRepoViewProps` + the exported `StructureResponse` shape are kept
 * STABLE so the existing mount in `ProjectDetailClient` is unaffected.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRepoRefresh } from '@/hooks/useRepoRefresh';
import { useFilePermissions } from '@/hooks/useFilePermissions';
import { useWikilinkResolver } from '@/hooks/useWikilinkResolver';
import ObsidianModeToggle from '@/components/wikilink/ObsidianModeToggle';
import { WikilinkBuildBar } from '@/components/repo/WikilinkBuildBar';
import { RateLimitBanner } from './RateLimitBanner';
import { InvalidYmlBanner } from './InvalidYmlBanner';
import { ConventionDeviationBanner } from './ConventionDeviationBanner';
import { UpdatedToast } from './UpdatedToast';
import { RepoWorkbench } from './RepoWorkbench';
import type { ProfileId } from '@/lib/github/profile-schemas';
import type { RenderedSection, DeviationReport } from '@/lib/github/conventions';
import type { YmlProblem } from '@/lib/yml-problem-text';

/**
 * Shape of the `/api/projects/[id]/repo/structure` JSON response payload —
 * see `code/src/app/api/projects/[id]/repo/structure/route.ts` for the
 * server-side construction. Kept synchronized at the type level rather than
 * imported because the route is a Next.js Route Handler (returns
 * `NextResponse.json(...)`) and not a named-export shape.
 */
export interface StructureResponse {
  sections: RenderedSection[];
  /** ISO date string from JSON; parsed to Date for the footer label. */
  fetched_at: string;
  source_sha: string;
  /** MED-3 — cache state classification threaded through for tooltip. */
  source:
    | 'cache_hit'
    | 'cache_miss_fetched'
    | 'cache_stale_rate_limited'
    | 'cache_refreshed_304';
  /** LOW-1 — GitHub Trees API truncation flag (>100k entries). */
  truncated: boolean;
  rate_limit: { remaining: number; resets_at: string } | null;
  /** `.team-sync.yml` problems: codes, variants and values, never the validator's messages. */
  yml_errors: YmlProblem[];
  deviations: DeviationReport;
}

interface ProjectRepoViewProps {
  project_id: string;
  owner: string;
  name: string;
  /** D-NEW-11-A — typed 'coding' | 'outreach' per Phase 10 D-NEW-9. */
  profile: ProfileId;
  initial: StructureResponse;
  /**
   * Phase 12 D-15/D-16/D-17 — repo default branch (e.g. 'main'). When
   * supplied (v2-mode coding/outreach projects), it activates the
   * write-path UX: per-section [+ New file] button, per-file Edit
   * button + context menu (handled inside CodeFileTree), and the
   * permissions fetch. Optional to keep the existing callers (Phase 11
   * call sites that don't yet thread the branch) backward-compatible —
   * those keep the read-only surface.
   */
  default_branch?: string;
  /**
   * Phase 19 follow-up (WIKI-08) — the project's `.obsidian/` commit mode.
   * Drives the initial state of the host/owner-gated ObsidianModeToggle in
   * project settings. Optional + defaulted to 'gitignored' (matches the
   * Project model default) so existing callers stay back-compatible (LM5).
   */
  obsidian_commit_mode?: 'gitignored' | 'committed';
  /** v2.0.10 (row 8): open the workbench at this file (`?file=`, or an issue's context file). */
  openRequest?: { path: string; seq: number } | null;
}

/**
 * RESEARCH Q15 — inline relative-time helper. v2.0 keeps this here (rather
 * than reaching for a 3rd-party lib like date-fns) because the only ages
 * this UI shows are minutes / hours / "just now" / ISO-date fallback.
 */
function formatRelative(d: Date): string {
  const ms = Date.now() - d.getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toISOString().slice(0, 10);
}

/**
 * Phase 16 file-visibility feature — localStorage key for the "Show
 * non-renderable" toggle. One entry per `project_id` so different projects
 * keep independent state. See `.planning/PHASE-16-FILE-VISIBILITY-FEATURE-2026-05-26.md`.
 */
function showNonRenderableStorageKey(project_id: string): string {
  return `teamsync.repo.show-non-renderable.${project_id}`;
}

export function ProjectRepoView({
  project_id,
  owner,
  name,
  profile,
  initial,
  default_branch,
  obsidian_commit_mode = 'gitignored',
  openRequest,
}: ProjectRepoViewProps) {
  const [updatedSha, setUpdatedSha] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Phase 16 file-visibility feature (2026-05-26) — project-level toggle that
  // shows files which classifyFile() returns 'grayed' for (images, fonts,
  // archives, etc.) as non-clickable rows in CodeFileTree. Persisted per
  // project in localStorage so the operator's preference survives reloads.
  //
  // SSR-safe init: useState defaults to false; the useEffect below reads
  // localStorage only on the client.
  const [showNonRenderable, setShowNonRenderable] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const v = window.localStorage.getItem(
        showNonRenderableStorageKey(project_id),
      );
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe post-hydration read: a lazy useState initializer would render the stored preference on the first client paint and mismatch the server's `false` default (hydration error). The two-pass (false → effect-updates) approach is deliberate.
      if (v === 'true') setShowNonRenderable(true);
    } catch {
      // localStorage access throws in some sandboxed contexts — fall back.
    }
  }, [project_id]);

  const handleToggleNonRenderable = useCallback(
    (next: boolean) => {
      setShowNonRenderable(next);
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(
          showNonRenderableStorageKey(project_id),
          next ? 'true' : 'false',
        );
      } catch {
        // Preference doesn't persist but in-memory state still works.
      }
    },
    [project_id],
  );

  // Bumped on successful write-path operations to ask the user to manually
  // refresh — we don't auto-refetch /structure here because the route is a
  // Server Component preload; a window reload is the canonical refresh.
  // Phase 12 D-04 — the BroadcastChannel `self_pushed` event in OTHER tabs
  // surfaces the UpdatedToast there; THIS tab gets its own prompt inline.
  const [pendingRefreshSha, setPendingRefreshSha] = useState<string | null>(null);

  // Stable callback so useRepoRefresh's effect doesn't re-run on every render.
  const handleUpdated = useCallback((sha: string) => {
    setUpdatedSha(sha);
  }, []);

  // When a child fires a structure-change (write-path save/create/delete/
  // rename), surface the Updated toast so the operator gets a one-click
  // reload — re-using UpdatedToast keeps the surface uniform between cross-
  // tab events and same-tab write-path completion.
  const handleStructureChanged = useCallback(() => {
    setPendingRefreshSha((prev) => prev ?? 'self_pushed');
  }, []);

  useRepoRefresh({
    project_id,
    owner,
    name,
    onUpdated: handleUpdated,
  });

  // Phase 12 D-15/D-16/D-17 — single permissions fetch at the orchestrator
  // level. The hook is module-scope-cached so child mounts hit the cache;
  // calling it here primes the cache + drives the [+ New file] / Edit
  // gating without each surface spawning its own fetch.
  const perm = useFilePermissions(project_id, default_branch ?? '');
  const canPush =
    Boolean(default_branch) && perm.state === 'ready' && perm.canPush;

  // Phase 19 follow-up (WIKI-03) — wire the wikilink resolver into the repo
  // markdown views (README + docs). The hook bridges the async /resolve route
  // to the synchronous resolver contract MarkdownRenderer expects. Clicking a
  // resolved wikilink now opens the target IN the workbench (RepoWorkbench owns
  // that in-app navigation via its open-files state — v2.2 deep-link pulled
  // forward to v2.0.3, superseding the former github.com-blob new-tab open).
  const { resolve: resolveWikilink } = useWikilinkResolver(project_id);

  async function onManualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/projects/${project_id}/repo/refresh?force=true`,
        { method: 'POST' },
      );
      if (!res.ok) return;
      // Broadcast to other open tabs BEFORE we reload, so they can surface the
      // "New version available" toast (D-14; UAT-7).
      try {
        const data = (await res.clone().json()) as {
          updated?: boolean;
          new_sha?: string;
        };
        if (
          data.updated &&
          typeof data.new_sha === 'string' &&
          typeof BroadcastChannel !== 'undefined'
        ) {
          const ch = new BroadcastChannel(`project_repo:${owner}/${name}`);
          ch.postMessage({ kind: 'updated', new_sha: data.new_sha });
          ch.close();
        }
      } catch {
        // best-effort; don't block the reload on broadcast failure
      }
      window.location.reload();
    } finally {
      setRefreshing(false);
    }
  }

  const ymlError = initial.yml_errors.find((e) => e.severity === 'error');
  const hasDeviations = initial.deviations.deviations.length > 0;
  const fetchedAt = new Date(initial.fetched_at);
  // MED-3 + LOW-1 — surface source classification and truncation marker in
  // the footer tooltip so cache state is debuggable from the UI hover.
  const tooltip = `${fetchedAt.toISOString()} · sha: ${initial.source_sha} · source: ${initial.source}${initial.truncated ? ' · TRUNCATED' : ''}`;

  return (
    <div>
      {initial.rate_limit && initial.rate_limit.remaining < 100 && (
        <RateLimitBanner
          resets_at={new Date(initial.rate_limit.resets_at)}
          owner={owner}
          name={name}
        />
      )}
      {ymlError && (
        <InvalidYmlBanner
          project_id={project_id}
          profile={profile}
          problems={initial.yml_errors}
        />
      )}
      {hasDeviations && (
        <ConventionDeviationBanner
          project_id={project_id}
          profile={profile}
          deviation_count={initial.deviations.deviations.length}
        />
      )}

      {/* Below md: no side padding of its own (the page has it), and the
          header row wraps, the repo name on a line of its own. */}
      <div style={{ padding: '16px 24px' }} className="max-md:px-0!">
        <div
          className="max-md:flex-wrap"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <h1
            className="max-md:basis-full max-md:[overflow-wrap:anywhere]"
            style={{
              fontSize: 22, lineHeight: '30px',
              color: '#EFECE7',
              fontWeight: 600,
              margin: 0,
            }}
          >
            {owner}/{name}
          </h1>
          {/* Freshness lives next to its action: the user looks at "last
              fetched" only when deciding whether to click Refresh, so the two
              belong adjacent. Tooltip retains the full ISO + sha + source +
              truncated detail for power users / debugging. */}
          <span
            title={tooltip}
            style={{
              marginLeft: 'auto',
              color: '#A39C8F',
              fontSize: 11, lineHeight: '16px',
              whiteSpace: 'nowrap',
            }}
          >
            Last fetched: {formatRelative(fetchedAt)}
          </span>
          {/* Phase 16 file-visibility toggle (2026-05-26). */}
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              color: '#A39C8F',
              fontSize: 12, lineHeight: '16px',
              border: '1px solid #2E2E2E',
              padding: '4px 10px',
              cursor: 'pointer',
              userSelect: 'none',
              background: 'transparent',
            }}
            title="When ON, the file tree also shows files that have no inline viewer (images, fonts, archives, etc.) as grayed-out, non-clickable rows."
          >
            <input
              type="checkbox"
              checked={showNonRenderable}
              onChange={(e) => handleToggleNonRenderable(e.target.checked)}
              style={{ accentColor: '#A39C8F', cursor: 'pointer' }}
            />
            Show non-renderable
          </label>
          <button
            type="button"
            onClick={onManualRefresh}
            disabled={refreshing}
            style={{
              color: '#A39C8F',
              background: 'transparent',
              border: '1px solid #2E2E2E',
              padding: '4px 10px',
              fontSize: 12, lineHeight: '16px',
              cursor: refreshing ? 'wait' : 'pointer',
            }}
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {/* Live progress for the background wikilink-index build. Self-hides
            (renders null) when no build is in flight. */}
        <WikilinkBuildBar projectId={project_id} />

        {/* Phase 19 follow-up (WIKI-08) — project-settings control for
            .obsidian/ handling. Host/owner-gated on canPush. */}
        {canPush && (
          <div
            style={{
              marginBottom: 16,
              padding: '12px 16px',
              border: '1px solid #2E2E2E',
              background: '#1C1C1C',
            }}
          >
            <ObsidianModeToggle
              project_id={project_id}
              mode={obsidian_commit_mode}
            />
          </div>
        )}

        {/* VSCode-like two-pane workbench — replaces the former vertical
            section stack. Owns the open-files tabs, the file explorer, the
            content pane, and the write-path create flow. */}
        <RepoWorkbench
          project_id={project_id}
          owner={owner}
          name={name}
          default_branch={default_branch}
          sections={initial.sections}
          canPush={canPush}
          showNonRenderable={showNonRenderable}
          resolveWikilink={resolveWikilink}
          onStructureChanged={handleStructureChanged}
          openRequest={openRequest}
        />
      </div>

      {updatedSha && (
        <UpdatedToast
          new_sha={updatedSha}
          onDismiss={() => setUpdatedSha(null)}
          onReload={() => window.location.reload()}
        />
      )}

      {pendingRefreshSha && (
        <UpdatedToast
          new_sha={pendingRefreshSha}
          onDismiss={() => setPendingRefreshSha(null)}
          onReload={() => window.location.reload()}
        />
      )}
    </div>
  );
}
