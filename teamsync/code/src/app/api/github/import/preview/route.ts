import { rateLimitResponse } from '@/lib/rate-limit';
import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import {
  checkRepoAccess,
  checkAppInstalledOnRepo,
  getRepoFileContent,
  getRepoMetadata,
  getRepoTreeDepth1,
  withFreshToken,
} from '@/lib/github-app';
import { parseRepoUrl } from '@/lib/github/parseRepoUrl';
import { detectSections } from '@/lib/github/detectSections';
import { heuristicClassification } from '@/lib/github/heuristicClassification';
import { parseAndValidate } from '@/lib/github/team-sync-yml';
import { toYmlProblems, type YmlProblem } from '@/lib/yml-problem-text';
import Project from '@/models/Project';
import { connectDB } from '@/lib/db';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoImportPreview } from '@/lib/demo-github';
import { TEXT } from '@/lib/limits';

/**
 * POST /api/github/import/preview — Phase 16 Plan 16-02 Task 3.
 *
 * URL-keyed probe for the Import-from-GitHub sub-modal. Validates a pasted
 * GitHub URL, gates on App install BEFORE any metadata fetch (D-03 reversal
 * of Phase 10 ordering), fetches metadata + README + yml + depth-1 tree,
 * detects sections (when yml missing), checks for duplicate imports, and
 * returns DB-derived classification suggestions.
 *
 * **Ordering critical (D-03):** install-gate fires FIRST. The Phase 10
 * `/api/projects/[id]/github/preview` route does access-check first, but
 * the import flow inverts that — we want to surface the install CTA before
 * burning user-token cycles on a repo whose org doesn't even have the App.
 *
 * **Auth boundary:**
 *   - `checkAppInstalledOnRepo` / `getRepoMetadata` / `getRepoFileContent` /
 *     `getRepoTreeDepth1` → installation Octokit (App identity)
 *   - `checkRepoAccess` → user OAuth token wrapped in `withFreshToken`
 *     (D-NEW-3 auto-refresh)
 *
 * **No audit emission (D-NEW-7 + PATTERNS §D):** read-scope probe; matches
 * existing `/api/projects/[id]/github/preview` no-audit convention.
 *
 * Error code taxonomy per CONTEXT D-17 + RESEARCH Q9:
 *   400 invalid_json / invalid_url
 *   401 session_expired (withFreshToken refresh failed)
 *   403 no_access (App installed but user lacks read access)
 *   404 repo_not_found (App installed + user access but repo missing)
 *   412 app_not_installed_on_org (App not installed; response includes install_url)
 *   500 token_decrypt_failed
 *
 * 200 payload shape (D-17 + RESEARCH Q9):
 *   { owner, name, default_branch, app_installed: true, access: true, can_push,
 *     repo_description, readme_present,
 *     yml_status: 'exists_valid' | 'exists_malformed' | 'missing',
 *     yml_classification?, yml_sections?, yml_errors?,
 *     detected_sections, heuristic_classification, suggested_classifications,
 *     already_linked_to_project_id?, already_linked_project_title? }
 */
// D-03 install deep-link — kept inline (not extracted to a const) so route grep
// gates can match `install_url:` and the URL on the same line (Plan 16-02 Task 3
// acceptance criterion).
export const POST = withAuth(async (req, _context, user) => {
  // ── Body validation ────────────────────────────────────────────────────
  type Body = { url?: string };
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // A pasted https://github.com/<owner>/<repo> address: at most TEXT.repoUrl
  // characters, checked before any parsing.
  if (!body.url || typeof body.url !== 'string' || body.url.length > TEXT.repoUrl) {
    return NextResponse.json({ error: 'invalid_url' }, { status: 400 });
  }
  const parsed = parseRepoUrl(body.url);
  if (!parsed) {
    return NextResponse.json({ error: 'invalid_url' }, { status: 400 });
  }
  const { owner, name } = parsed;

  // Each preview spends the team's shared GitHub App quota.
  const limited = await rateLimitResponse('githubPreview', user._id);
  if (limited) return limited;

  // The demo copy: only its curated repos, answered from their snapshots.
  if (isDemoMode()) {
    const preview = await demoImportPreview(owner, name);
    if (!preview) return NextResponse.json({ error: 'repo_not_found' }, { status: 404 });
    await connectDB();
    const existing = await Project.findOne({ 'github_repos.owner': owner, 'github_repos.name': name })
      .select('_id title status')
      .lean<{ _id: { toString(): string }; title: string; status: string }>();
    return NextResponse.json({
      ...preview,
      suggested_classifications: ['coding', 'outreach'],
      ...(existing
        ? {
            already_linked_to_project_id: String(existing._id),
            already_linked_project_title: existing.title,
            already_linked_project_status: existing.status,
          }
        : {}),
    });
  }

  // ── Step 1: install-gate FIRST (D-03 reversal) ─────────────────────────
  const installed = await checkAppInstalledOnRepo(owner, name);
  if (!installed) {
    return NextResponse.json(
      {
        error: 'app_not_installed_on_org',
        install_url: 'https://github.com/apps/teamsync-app/installations/new',
      },
      { status: 412 },
    );
  }

  // ── Step 2: access-check via withFreshToken (user OAuth) ───────────────
  let access: boolean;
  let user_default_branch: string | null;
  // The caller's own push access, reported so the modal can stop at the probe
  // step when the import would have to commit .team-sync.yml (import/route.ts
  // refuses that without push) instead of after the whole form is filled in.
  let can_push = false;
  try {
    const result = await withFreshToken(
      user as AccountDocument,
      async (accessToken) => {
        return await checkRepoAccess(accessToken, owner, name);
      },
    );
    access = result.access;
    user_default_branch = result.default_branch;
    can_push = result.can_push === true;
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    if (
      e.message?.includes('decrypt') ||
      e.message?.toLowerCase().includes('cipher')
    ) {
      return NextResponse.json(
        { error: 'token_decrypt_failed', detail: publicErrorDetail(e, '/api/github/import/preview') },
        { status: 500 },
      );
    }
    throw err;
  }
  if (!access) {
    return NextResponse.json({ error: 'no_access' }, { status: 403 });
  }

  // ── Step 3: fetch metadata + README + yml (installation Octokit) ───────
  const meta = await getRepoMetadata(owner, name);
  if (!meta) {
    return NextResponse.json({ error: 'repo_not_found' }, { status: 404 });
  }
  const default_branch =
    user_default_branch ?? meta.default_branch ?? 'main';

  // README probe — D-09b status-only.
  let readme_present = false;
  try {
    const readme = await getRepoFileContent({
      owner,
      name,
      path: 'README.md',
      branch: default_branch,
    });
    readme_present = readme !== null;
  } catch {
    readme_present = false;
  }

  // yml probe — D-06 / D-08 / D-09 branching.
  let yml_status: 'exists_valid' | 'exists_malformed' | 'missing' = 'missing';
  let yml_classification: string | undefined;
  let yml_sections:
    | Array<{ name: string; path: string; render: string }>
    | undefined;
  // Each problem's code, variant and the values its sentence names, never the
  // validator's message (lib/yml-problem-text.ts; David, 2026-12-21).
  let yml_errors: YmlProblem[] | undefined;

  let ymlContent: string | null = null;
  try {
    const ymlRes = await getRepoFileContent({
      owner,
      name,
      path: '.team-sync.yml',
      branch: default_branch,
    });
    ymlContent = ymlRes?.content ?? null;
  } catch {
    ymlContent = null;
  }

  if (ymlContent !== null) {
    const { config, errors } = parseAndValidate(ymlContent);
    const errorRows = errors.filter((e) => e.severity === 'error');
    if (errorRows.length > 0 || !config) {
      yml_status = 'exists_malformed';
      yml_errors = toYmlProblems(errorRows);
    } else {
      yml_status = 'exists_valid';
      yml_classification = config.classification;
      yml_sections = (config.sections ?? []).map((s) => ({
        name: s.name,
        path: s.path,
        render: s.render,
      }));
    }
  }

  // ── Step 4: section detection + heuristic classification ───────────────
  // Always fetch tree (D-13 pre-populates classification regardless of yml).
  let detected_sections: Array<{
    name: string;
    path: string;
    render: 'list' | 'grid' | 'timeline' | 'file_tree';
  }> = [];
  let heuristic_classification: 'coding' | 'outreach' = 'coding';
  try {
    const tree = await getRepoTreeDepth1({
      owner,
      name,
      branch: default_branch,
    });
    detected_sections = detectSections({ tree_entries: tree.entries });
    heuristic_classification = heuristicClassification({
      tree_entries: tree.entries,
    });
  } catch {
    // Tree fetch failure (e.g., empty repo) — leave defaults. Probe still
    // returns a usable 200 with detected_sections: [] and heuristic 'coding'.
  }

  // ── Step 5: duplicate detection (D-07) ─────────────────────────────────
  // `status` rides along so the modal can distinguish a live duplicate from an
  // ARCHIVED ghost: "Delete Project" soft-deletes (status:'archived'), which
  // hides the project from the default list view but used to still hard-block
  // reimport here with no path back — the user got routed to a project they
  // couldn't see in their list. The modal now offers RESTORE for archived ones.
  await connectDB();
  const existing = await Project.findOne({
    'github_repos.owner': owner,
    'github_repos.name': name,
  })
    .select('_id title status')
    .lean<{ _id: { toString(): string }; title: string; status: string }>();
  const already_linked_to_project_id = existing
    ? String(existing._id)
    : undefined;
  const already_linked_project_title = existing ? existing.title : undefined;
  const already_linked_project_status = existing ? existing.status : undefined;

  // ── Step 6: suggested classifications (D-12 + RESEARCH Q8) ─────────────
  const distinctValues = (await Project.distinct('classification', {
    classification: { $nin: [null, ''] },
  })) as string[];
  const baseline = ['coding', 'outreach'];
  const merged = new Set<string>(baseline);
  for (const v of distinctValues) merged.add(v);
  // Baseline first (in baseline order), then alphabetical of the rest.
  const rest = [...merged].filter((v) => !baseline.includes(v)).sort();
  const suggested_classifications = [...baseline, ...rest];

  // ── Return 200 payload (D-17 shape) ────────────────────────────────────
  return NextResponse.json(
    {
      owner,
      name,
      default_branch,
      app_installed: true,
      access: true,
      can_push,
      repo_description: meta.description,
      readme_present,
      yml_status,
      ...(yml_classification !== undefined ? { yml_classification } : {}),
      ...(yml_sections !== undefined ? { yml_sections } : {}),
      ...(yml_errors !== undefined ? { yml_errors } : {}),
      detected_sections,
      heuristic_classification,
      suggested_classifications,
      ...(already_linked_to_project_id !== undefined
        ? { already_linked_to_project_id }
        : {}),
      ...(already_linked_project_title !== undefined
        ? { already_linked_project_title }
        : {}),
      ...(already_linked_project_status !== undefined
        ? { already_linked_project_status }
        : {}),
    },
    { status: 200 },
  );
});
