import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { isValidGitHubOwner, isValidGitHubRepoName } from '@/lib/github/repo-name';
import { connectDB } from '@/lib/db';
import {
  checkRepoAccess,
  checkAppInstalledOnRepo,
  putRepoFileContents,
  getRepoFileContent,
  withFreshToken,
} from '@/lib/github-app';
import { PROFILES } from '@/lib/profile-presets';
import { recordAudit } from '@/lib/audit';
import Project from '@/models/Project';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoCatalogEntry } from '@/lib/demo-github';
import { rateLimitResponse } from '@/lib/rate-limit';
import { TEXT } from '@/lib/limits';

/**
 * POST /api/projects/[id]/github/link
 *
 * Wizard step 4 (Confirm) endpoint. Validates user repo access, validates that
 * the team-sync GitHub App is installed on the org, scaffolds the per-file
 * resolved content via App-signed commits, then persists BOTH `github_repos[0]`
 * AND `classification` (D-NEW-9 + Phase 16 D-10 rename) onto the Project doc.
 *
 * D-11 (Phase 16): the migrate wizard's UX stays enum-bound. The body field
 * is now `classification` (renamed from `profile`) but the route-level
 * validation still enforces `'coding' | 'outreach'` — the free-form classification
 * surface lives on the new `/api/projects/import` route (Plan 16-02), not here.
 *
 * Audit events emitted (D-10 + D-NEW-7 — never wrapped in try/catch):
 *   - `git_commit` per non-skipped scaffold file (success or failure)
 *   - `repo_link` at end on overall success
 *
 * Length-1 enforcement (D-05):
 *   - Route-level pre-check on `project.github_repos.length >= 1`.
 *   - Schema-level pre('save') hook on Project (Plan 10-01) is the
 *     belt-and-suspenders defense — but `Model.findByIdAndUpdate` does NOT fire
 *     pre('save'). We pass `runValidators: true` so the path validators
 *     (Phase 16: classification no longer carries a schema-level enum constraint;
 *     the route's `classification !== 'coding' && classification !== 'outreach'`
 *     check is the sole enforcement point for migrate-wizard's enum UX, D-11)
 *     fire on the update path.
 *
 * Scaffold commit identity (D-16):
 *   - `putRepoFileContents` in github-app.ts wires the
 *     team-sync[bot] committer email and GitHub auto-signs with the App's GPG key.
 *
 * #28 follow-up (audit todo 2026-05-23-v21-audit-github-routes-withfreshtoken-coverage):
 * the user-OAuth-token call below (`checkRepoAccess`) is wrapped in
 * `withFreshToken` (Phase 10 D-NEW-3) so an expired access token auto-refreshes
 * via the stored refresh token. The wrapper decrypts internally, so the prior
 * inline `decryptToken(tokenEnc)` block was removed.
 *
 * `checkAppInstalledOnRepo`, `getRepoFileContent`, and `putRepoFileContents`
 * authenticate as the GitHub App **installation** (not the user) — they do NOT
 * use the user OAuth token, so they are intentionally NOT wrapped. The user's
 * OAuth token is only used for the access-probe call. Symmetric with the
 * /structure fix (bb7dc94). Refresh-also-failed returns `{ error:
 * 'session_expired' }` 401 so the wizard can prompt re-auth.
 *
 * Spec: see Plan 10-04 T4 acceptance criteria.
 */
/** A scaffold file's content as the wizard sends it (characters). */
const MAX_SCAFFOLD_BYTES = TEXT.scaffoldFile;

type ScaffoldFile = {
  path: string;
  content: string;
  action: 'create' | 'merge' | 'skip';
};

export const POST = withAuth(async (req, context, user) => {
  const { id } = await context.params;
  // A malformed id names no project: refused before any GitHub call (a
  // CastError in findById would otherwise be a 500, after the GitHub checks).
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  // 1. Body validation
  type Body = {
    owner?: string;
    name?: string;
    classification?: string;
    scaffold_files?: ScaffoldFile[];
  };
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // The demo copy links only a curated repo, chosen from its menu: the request
  // names a catalog id, and the repo, its branch and the classification come
  // from the catalog, never from the request. Anything else is refused
  // (David, 2026-12-18: "checks to make sure only a sample repo is provided").
  // Nothing is scaffolded: nothing is written to GitHub.
  if (isDemoMode()) {
    const entry = await demoCatalogEntry((body as { catalog_id?: unknown }).catalog_id);
    if (!entry) return NextResponse.json({ error: 'not_in_catalog' }, { status: 400 });
    await connectDB();
    const project = await Project.findById(id);
    if (!project) return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
    const me = String((user as unknown as { _id: mongoose.Types.ObjectId })._id);
    const allowed =
      (project.contributors ?? []).some((c: mongoose.Types.ObjectId) => String(c) === me) ||
      String(project.created_by) === me ||
      (user as unknown as { role?: string }).role === 'host';
    if (!allowed) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    if (project.github_repos && project.github_repos.length >= 1) {
      return NextResponse.json({ error: 'already_linked', existing: project.github_repos[0] }, { status: 400 });
    }
    const linked = await Project.findByIdAndUpdate(
      id,
      { $set: { github_repos: [{ owner: entry.owner, name: entry.name, default_branch: entry.default_branch }], classification: 'coding' } },
      { returnDocument: 'after' },
    ).lean();
    return NextResponse.json({ project: linked, scaffold_results: [] });
  }

  const { owner, name, classification, scaffold_files } = body;
  // A real GitHub owner and repo name: they go into GitHub REST paths and are
  // stored on the project (no `.`/`..`; lib/github/repo-name.ts).
  if (!isValidGitHubOwner(owner)) {
    return NextResponse.json({ error: 'invalid_owner' }, { status: 400 });
  }
  if (!isValidGitHubRepoName(name)) {
    return NextResponse.json({ error: 'invalid_name' }, { status: 400 });
  }

  // D-NEW-9 + Phase 16 D-11: route-level classification validation. The schema
  // enum constraint was dropped in Plan 16-01 to enable free-form classifications
  // via the import flow, so this route-level check is now the sole enforcement
  // surface for the migrate wizard's enum-bound UX.
  if (classification !== 'coding' && classification !== 'outreach') {
    return NextResponse.json(
      {
        error: 'invalid_classification',
        hint: "classification must be 'coding' or 'outreach' (D-NEW-9 + D-11)",
      },
      { status: 400 },
    );
  }

  if (!Array.isArray(scaffold_files)) {
    return NextResponse.json({ error: 'invalid_scaffold_files' }, { status: 400 });
  }

  const templateFiles = PROFILES[classification].files;
  if (scaffold_files.length > templateFiles.length) {
    return NextResponse.json(
      {
        error: 'too_many_scaffold_files',
        hint: `classification '${classification}' has ${templateFiles.length} template files; got ${scaffold_files.length}`,
      },
      { status: 400 },
    );
  }
  // The App commits these files with its own installation token, so the
  // request may only name the profile's own template paths, each once. The
  // content is the user's (they resolve merges in the wizard), within a size cap.
  const allowedPaths = new Set(templateFiles.map((f) => f.path));
  const seenPaths = new Set<string>();
  for (const file of scaffold_files) {
    const f = file as Partial<ScaffoldFile> | null;
    if (
      !f ||
      typeof f.path !== 'string' ||
      !allowedPaths.has(f.path) ||
      seenPaths.has(f.path) ||
      !['create', 'merge', 'skip'].includes(f.action as string) ||
      (f.action !== 'skip' && (typeof f.content !== 'string' || f.content.length > MAX_SCAFFOLD_BYTES))
    ) {
      return NextResponse.json(
        {
          error: 'invalid_scaffold_file',
          hint: `each scaffold file must be one of the '${classification}' template paths, named once, with action create, merge or skip`,
        },
        { status: 400 },
      );
    }
    seenPaths.add(f.path);
  }


  // 2. Verify user has a stored GitHub OAuth token
  if (!(await hasGitHubToken(user))) {
    return NextResponse.json(
      {
        error: 'no_github_token',
        hint: 'Sign out and sign back in with GitHub',
      },
      { status: 412 },
    );
  }

  // Per account: each link spends GitHub calls and commits as the App.
  const limited = await rateLimitResponse('githubLink', user._id);
  if (limited) return limited;

  // 3. Verify user repo access via withFreshToken (#28 follow-up).
  //    The wrapper decrypts the access token internally and auto-refreshes on
  //    401 via the stored refresh token (D-NEW-3). On refresh failure we
  //    surface session_expired 401 so the wizard can prompt re-auth.
  let access: boolean;
  let default_branch: string | null;
  let canPush = false;
  try {
    const result = await withFreshToken(user as AccountDocument, async (accessToken) => {
      return await checkRepoAccess(accessToken, owner, name);
    });
    access = result.access;
    default_branch = result.default_branch;
    canPush = result.can_push === true;
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    // Preserve the prior route's 500 token_decrypt_failed contract for parity
    // (the wrapper calls decryptToken internally).
    if (
      e.message?.includes('decrypt') ||
      e.message?.toLowerCase().includes('cipher')
    ) {
      return NextResponse.json(
        { error: 'token_decrypt_failed', detail: publicErrorDetail(e, '/api/projects/[id]/github/link') },
        { status: 500 },
      );
    }
    throw err;
  }
  if (!access || !default_branch) {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  // Linking makes the App commit to the repository, so read access is not
  // enough: the caller must be able to push there themselves.
  if (!canPush) {
    return NextResponse.json(
      { error: 'no_push_access', hint: 'You need write access to this repository to link it.' },
      { status: 403 },
    );
  }

  // 4. Verify the team-sync GitHub App is installed on the org
  const appInstalled = await checkAppInstalledOnRepo(owner, name);
  if (!appInstalled) {
    return NextResponse.json(
      {
        error: 'app_not_installed',
        install_url: 'https://github.com/apps/teamsync-app/installations/new',
      },
      { status: 412 },
    );
  }

  // 5. Load + authorize project
  await connectDB();
  const project = await Project.findById(id);
  if (!project) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  const userId = (user as unknown as { _id: mongoose.Types.ObjectId })._id;
  const userIdStr = userId.toString();
  const isContributor = (project.contributors ?? []).some(
    (c: mongoose.Types.ObjectId) => c.toString() === userIdStr,
  );
  const isCreator = project.created_by?.toString() === userIdStr;
  const isHost = (user as unknown as { role?: string }).role === 'host';
  if (!isContributor && !isCreator && !isHost) {
    return NextResponse.json(
      {
        error: 'forbidden',
        hint: "You're not a contributor on this project. Ask the project owner to migrate it, or to add you as a contributor first.",
      },
      { status: 403 },
    );
  }

  // 6. Length-1 pre-check (D-05; route-level defense in addition to schema validator).
  if (project.github_repos && project.github_repos.length >= 1) {
    return NextResponse.json(
      {
        error: 'already_linked',
        existing: project.github_repos[0],
      },
      { status: 400 },
    );
  }

  // 7. Scaffold per-file via installation-token PUT
  type ScaffoldResult = {
    path: string;
    action: 'create' | 'merge' | 'skip';
    success: boolean;
    sha?: string;
    error?: string;
  };
  const scaffold_results: ScaffoldResult[] = [];

  for (const file of scaffold_files) {
    if (file.action === 'skip') {
      scaffold_results.push({
        path: file.path,
        action: 'skip',
        success: true,
      });
      continue;
    }

    try {
      // For MERGE actions the file already exists in the repo, so GitHub's
      // PUT /contents endpoint requires the existing blob SHA to update in place.
      // Without it the API returns 422 "sha wasn't supplied" and the resolved
      // merge content (Theirs/Both/Custom) is silently dropped.
      let existingSha: string | undefined;
      if (file.action === 'merge') {
        const existing = await getRepoFileContent({
          owner,
          name,
          path: file.path,
          branch: default_branch,
        });
        existingSha = existing?.sha;
      }
      const result = await putRepoFileContents({
        owner,
        name,
        path: file.path,
        content: file.content,
        message: `chore(team-sync): scaffold ${classification} profile — ${file.path}`,
        branch: default_branch,
        sha: existingSha,
      });
      scaffold_results.push({
        path: file.path,
        action: file.action,
        success: true,
        sha: result.commit_sha,
      });
      // D-NEW-7: recordAudit never throws; no try/catch wrapper.
      await recordAudit({
        account_id: userId,
        action: 'git_commit',
        repo: { owner, name },
        target_path: file.path,
        branch: default_branch,
        sha: result.commit_sha,
        success: true,
      });
    } catch (err) {
      const errStatus = (err as { status?: number } | undefined)?.status;
      const errMsg = err instanceof Error ? err.message : String(err);
      const errorCode =
        errStatus === 422 && file.action === 'create'
          ? 'already_exists'
          : publicErrorDetail(err, '/api/projects/[id]/github/link scaffold');
      scaffold_results.push({
        path: file.path,
        action: file.action,
        success: false,
        error: errorCode,
      });
      await recordAudit({
        account_id: userId,
        action: 'git_commit',
        repo: { owner, name },
        target_path: file.path,
        branch: default_branch,
        success: false,
        error_message: errMsg,
        http_status: errStatus,
      });
    }
  }

  // 8. D-NEW-9 + Phase 16 D-10: update Project with BOTH github_repos AND
  //    classification. The enum constraint on classification was dropped in
  //    Plan 16-01 (D-10) — defense-in-depth lives at the route-level check
  //    above (D-11 keeps migrate-wizard enum-bound).
  //    runValidators: true still fires for other field validators on update.
  let updatedProject;
  try {
    updatedProject = await Project.findByIdAndUpdate(
      id,
      {
        $set: {
          github_repos: [{ owner, name, default_branch }],
          classification,
        },
      },
      { new: true, runValidators: true },
    ).lean();
  } catch (err) {
    // Defensive: if another link landed between steps 6 and 8 (concurrent
    // write), surface 409. Scaffold commits already landed on GitHub —
    // record per-file results so caller knows the partial state.
    return NextResponse.json(
      {
        error: 'link_conflict',
        detail: publicErrorDetail(err, '/api/projects/[id]/github/link'),
        scaffold_results,
      },
      { status: 409 },
    );
  }

  if (!updatedProject) {
    return NextResponse.json(
      { error: 'project_not_found_after_update', scaffold_results },
      { status: 404 },
    );
  }

  // 9. repo_link audit (D-NEW-7 — no try/catch).
  await recordAudit({
    account_id: userId,
    action: 'repo_link',
    repo: { owner, name },
    success: true,
  });

  return NextResponse.json(
    {
      project: updatedProject,
      scaffold_results,
    },
    { status: 200 },
  );
});
