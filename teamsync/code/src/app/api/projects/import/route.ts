import { rateLimitResponse } from '@/lib/rate-limit';
import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import {
  checkAppInstalledOnRepo,
  checkRepoAccess,
  getRepoFileContent,
  putRepoFileContents,
  withFreshToken,
} from '@/lib/github-app';
import { hasGitHubToken } from '@/lib/github-tokens';
import { parseRepoUrl } from '@/lib/github/parseRepoUrl';
import { generateYml } from '@/lib/github/generateYml';
import { recordAudit } from '@/lib/audit';
import Project from '@/models/Project';
import { connectDB } from '@/lib/db';
import { validateTrackedPaths } from '@/lib/tracked-paths';
import { PROJECT_NOT_SAVED } from '@/lib/project-save-error';
import { isSafeRepoPath } from '@/lib/github/repo-name';
import { readCadence, readChangelogLabel, readTagList, type ProjectTag } from '@/lib/project-input';
import { TEXT, hasForbiddenCharacters, tooLongMessage } from '@/lib/limits';
import mongoose from 'mongoose';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';

/**
 * POST /api/projects/import — Phase 16 Plan 16-02 Task 4.
 *
 * Atomic create endpoint for the Import-from-GitHub flow. Reads the user's
 * confirmed import payload (URL + classification + form fields + the
 * sub-modal's `_import_meta`) and produces a v2-mode Project document with
 * a linked github_repo, writing the yml-if-missing FIRST so failed
 * Project.create doesn't strand an inconsistent half-state.
 *
 * **Ordering: YML-FIRST (RESEARCH Q7 override of CONTEXT D-18 hedge).**
 *
 *   1. Re-run probe inline (install-gate + duplicate-check). State could
 *      have changed between preview and create (Pitfall 1 race protection).
 *   2. Re-fetch yml. If missing, generate + putRepoFileContents (bot author +
 *      App GPG sign) BEFORE any DB write. On yml-write failure → 500
 *      yml_write_failed. NO Project doc has been created; nothing to roll back.
 *   3. Project.create. On failure → 500 db_create_failed. yml may be
 *      orphaned in the repo (acceptable per Q7 — orphan yml is functionally
 *      indistinguishable from a user-committed yml; subsequent retries hit
 *      the D-06 happy path).
 *   4. Dual audit emission (D-19 + RESEARCH Open Question 4):
 *      - `project_imported` — Phase 16 marker
 *      - `repo_link` — preserves CISO-review query parity with migrate wizard
 *
 * **CRITICAL: yml writes via `putRepoFileContents` (Phase 10 installation-token
 * surface), NOT the Phase 12 user-token write helper.** The bot-author
 * identity + App GPG signing is built into `putRepoFileContents` already; the
 * D-18 "TEAM_SYNC_BOT_AUTHOR" intent is met directly. This file MUST NOT
 * reference the Phase 12 write helper by name — the acceptance criterion
 * forbids it via grep gate.
 *
 * Body schema (zod-style validation inline):
 *   {
 *     url: string,
 *     classification: string (1-64 chars, no control chars),
 *     title: string (required),
 *     description?: string,
 *     paths?: Array<{ path, type, branch? }>,
 *     tags?: Array<{ slug, label }>,
 *     tracking_mode?: 'auto' | 'manual' | 'hybrid',
 *     _import_meta: {
 *       owner: string,
 *       name: string,
 *       default_branch: string,
 *       yml_exists: boolean,
 *       yml_was_malformed: boolean,
 *       detected_sections?: Array<{ name, path, render }>
 *     }
 *   }
 *
 * Response taxonomy:
 *   201 success    { project_id, redirect_to }
 *   412 app_not_installed_on_org { install_url }  — state changed since preview
 *   422 validation { error: 'validation', detail }
 *   409 already_linked { project_id, project_title } — race detected
 *   500 yml_write_failed | db_create_failed
 */

type ImportMeta = {
  owner: string;
  name: string;
  default_branch: string;
  yml_exists: boolean;
  yml_was_malformed: boolean;
  detected_sections?: Array<{ name: string; path: string; render: string }>;
};

type Body = {
  url?: string;
  classification?: string;
  title?: string;
  description?: string;
  paths?: Array<{ path: string; type: 'local' | 'git'; branch?: string | null }>;
  tags?: Array<{ slug: string; label: string }>;
  tracking_mode?: 'auto' | 'manual' | 'hybrid';
  // E-11 Phase 5 (§4.7): changelog versioning convention. v2.0.5 P5 fix — the
  // import create path now accepts + persists these (mirrors POST /api/projects
  // + PATCH /api/projects/[id]); absent fields fall back to the model defaults.
  changelog_mode?: 'version' | 'date';
  changelog_cadence_days?: number;
  changelog_label?: string | null;
  _import_meta?: ImportMeta;
};

/** Reject classification with control chars (T-16-09 mitigation per threat model). */
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
/** A render kind id such as overview, docs_accordion, file_tree. */
const RENDER_KIND = /^[a-z_]{1,40}$/;

function validateBody(
  body: Body,
):
  | { ok: true; data: Required<Pick<Body, 'url' | 'classification' | 'title'>> & Body; tags: ProjectTag[] }
  | { ok: false; detail: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, detail: 'body must be a JSON object' };
  }
  if (!body.url || typeof body.url !== 'string') {
    return { ok: false, detail: 'url is required' };
  }
  // A pasted https://github.com/<owner>/<repo>: bounded before it is parsed.
  if (body.url.length > TEXT.repoUrl) {
    return { ok: false, detail: 'invalid_url' };
  }
  if (typeof body.classification !== 'string' || body.classification.length === 0) {
    return { ok: false, detail: 'classification is required' };
  }
  if (body.classification.length > TEXT.classification) {
    return { ok: false, detail: tooLongMessage('Classification', TEXT.classification) };
  }
  if (hasForbiddenCharacters(body.classification)) {
    return { ok: false, detail: 'classification contains control characters' };
  }
  if (!body.title || typeof body.title !== 'string' || !body.title.trim()) {
    return { ok: false, detail: 'title is required' };
  }
  // The same limits a created project gets (lib/project-input.ts).
  if (body.title.length > TEXT.projectTitle) {
    return { ok: false, detail: tooLongMessage('Title', TEXT.projectTitle) };
  }
  if (hasForbiddenCharacters(body.title)) {
    return { ok: false, detail: 'title contains control characters' };
  }
  if (
    body.description !== undefined &&
    (typeof body.description !== 'string' || body.description.length > TEXT.projectDescription)
  ) {
    return { ok: false, detail: tooLongMessage('Description', TEXT.projectDescription) };
  }
  // Rebuilt as { slug, label } with normalized, deduplicated slugs, at most
  // COUNT.tagsPerProject (lib/project-input.ts readTagList), never stored raw.
  let tags: ProjectTag[] = [];
  if (body.tags !== undefined) {
    const read = readTagList(body.tags);
    if (!read.ok) return { ok: false, detail: read.error };
    tags = read.tags;
  }
  if (
    body.tracking_mode !== undefined &&
    body.tracking_mode !== 'auto' &&
    body.tracking_mode !== 'manual' &&
    body.tracking_mode !== 'hybrid'
  ) {
    return { ok: false, detail: "tracking_mode must be 'auto' | 'manual' | 'hybrid'" };
  }
  if (!body._import_meta || typeof body._import_meta !== 'object') {
    return { ok: false, detail: '_import_meta is required' };
  }
  const meta = body._import_meta;
  if (
    typeof meta.owner !== 'string' ||
    typeof meta.name !== 'string' ||
    typeof meta.default_branch !== 'string'
  ) {
    return { ok: false, detail: '_import_meta.owner/name/default_branch required' };
  }
  // detected_sections are written into .team-sync.yml by the GitHub App, so
  // each is bounded: a short name, a safe in-repo path and a render kind id.
  if (meta.detected_sections !== undefined) {
    if (!Array.isArray(meta.detected_sections) || meta.detected_sections.length > 50) {
      return { ok: false, detail: 'detected_sections must be an array of at most 50 sections' };
    }
    for (const section of meta.detected_sections as unknown[]) {
      const s = section as { name?: unknown; path?: unknown; render?: unknown } | null;
      if (
        !s ||
        typeof s.name !== 'string' ||
        !s.name.trim() ||
        s.name.length > 100 ||
        CONTROL_CHAR_RE.test(s.name) ||
        !isSafeRepoPath(s.path) ||
        typeof s.render !== 'string' ||
        !RENDER_KIND.test(s.render)
      ) {
        return { ok: false, detail: 'each detected section needs a name, a relative path and a render kind' };
      }
    }
  }
  return {
    ok: true,
    data: body as Required<Pick<Body, 'url' | 'classification' | 'title'>> & Body,
    tags,
  };
}

export const POST = withAuth(async (req, _context, user) => {
  // ── Body parse + validation ────────────────────────────────────────────
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json(
      { error: 'validation', detail: 'invalid JSON body' },
      { status: 422 },
    );
  }

  const validation = validateBody(body);
  if (!validation.ok) {
    return NextResponse.json(
      { error: 'validation', detail: validation.detail },
      { status: 422 },
    );
  }

  // E-11 Phase 5 (§4.7) — v2.0.5 P5 fix: validate changelog versioning fields
  // when present, mirroring the PATCH /api/projects/[id] boundary check so an
  // imported project is constrained identically to a created/edited one.
  if (body.changelog_mode !== undefined && !['version', 'date'].includes(body.changelog_mode)) {
    return NextResponse.json({ error: PROJECT_NOT_SAVED }, { status: 400 });
  }
  // The same rules as the project form (lib/project-input.ts): a whole number
  // of days within RANGE.changelogCadenceDays, a one-line label of at most
  // TEXT.changelogLabel characters.
  if (body.changelog_cadence_days !== undefined) {
    const cadence = readCadence(body.changelog_cadence_days);
    if (!cadence.ok) return NextResponse.json({ error: cadence.error }, { status: 400 });
  }
  if (body.changelog_label !== undefined) {
    const label = readChangelogLabel(body.changelog_label);
    if (!label.ok) return NextResponse.json({ error: label.error }, { status: 400 });
  }

  // URL must match _import_meta.owner/name (T-16-08 — _import_meta is
  // client-supplied; trust its SHAPE but re-verify its STATE).
  const parsedUrl = parseRepoUrl(body.url!);
  if (!parsedUrl) {
    return NextResponse.json(
      { error: 'validation', detail: 'invalid_url' },
      { status: 422 },
    );
  }
  const meta = body._import_meta!;
  if (parsedUrl.owner !== meta.owner || parsedUrl.name !== meta.name) {
    return NextResponse.json(
      { error: 'validation', detail: '_import_meta.owner/name does not match url' },
      { status: 422 },
    );
  }

  const { owner, name } = parsedUrl;
  const classification = body.classification!;

  // Each import spends the shared GitHub App quota and may commit as the App.
  const limited = await rateLimitResponse('githubImport', user._id);
  if (limited) return limited;

  // Paths feed the nightly auto-detect job on the server (lib/tracked-paths.ts).
  const trackedPaths = validateTrackedPaths(body.paths ?? []);
  if (!trackedPaths.ok) {
    return NextResponse.json({ error: 'validation', detail: trackedPaths.error }, { status: 422 });
  }

  await connectDB();

  // ── Step 1: re-run probe inline (D-18 + Pitfall 1 race protection) ─────
  // The demo copy imports only its curated repos, read from their snapshots,
  // and writes nothing to GitHub (no .team-sync.yml commit).
  const demo = isDemoMode();
  const installed = demo || (await checkAppInstalledOnRepo(owner, name));
  if (!installed) {
    return NextResponse.json(
      {
        error: 'app_not_installed_on_org',
        install_url:
          'https://github.com/apps/teamsync-app/installations/new',
      },
      { status: 412 },
    );
  }

  // The App being installed is not permission: the caller's OWN GitHub access
  // decides, checked with their token, as import/preview does. The branch the
  // App may write to is GitHub's default branch, never one named in the body.
  if (!demo && !(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 412 });
  }
  let repoAccess: { access: boolean; default_branch: string | null; can_push?: boolean };
  try {
    repoAccess = demo
      ? await demoRepoAccess(owner, name)
      : await withFreshToken(user, (accessToken) => checkRepoAccess(accessToken, owner, name));
  } catch (err) {
    if (err instanceof Error && err.message.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }
  if (!repoAccess.access || !repoAccess.default_branch) {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  const default_branch = repoAccess.default_branch;

  // Duplicate check at write time — another importer may have landed between
  // preview and create (Pitfall 1). `project_status` rides along so callers
  // can distinguish an ARCHIVED ghost (soft-deleted; restorable via
  // PATCH /api/projects/[id] {status:'active'}) from a live duplicate —
  // mirrors the preview route's already_linked_project_status.
  const existing = await Project.findOne({
    'github_repos.owner': owner,
    'github_repos.name': name,
  })
    .select('_id title status')
    .lean<{ _id: { toString(): string }; title: string; status: string }>();
  if (existing) {
    return NextResponse.json(
      {
        error: 'already_linked',
        project_id: String(existing._id),
        project_title: existing.title,
        project_status: existing.status,
      },
      { status: 409 },
    );
  }

  // Re-fetch yml. State could have changed; if yml exists NOW (whether or
  // not it did during preview) we skip the write.
  let ymlExistsNow = demo;
  if (!demo) try {
    const ymlRes = await getRepoFileContent({
      owner,
      name,
      path: '.team-sync.yml',
      branch: default_branch,
    });
    ymlExistsNow = ymlRes !== null;
  } catch {
    ymlExistsNow = false;
  }

  // ── Step 2: YML-FIRST write (RESEARCH Q7 override) ─────────────────────
  // The App commits the file, so the caller must be able to push themselves.
  if (!ymlExistsNow && !repoAccess.can_push) {
    return NextResponse.json(
      { error: 'no_push_access', detail: 'Importing this repository adds .team-sync.yml, which needs write access. Ask the repository owner for it, or choose another repository.' },
      { status: 403 },
    );
  }
  if (!ymlExistsNow) {
    const ymlContent = generateYml({
      classification,
      detected_sections: meta.detected_sections ?? [],
    });
    try {
      await putRepoFileContents({
        owner,
        name,
        path: '.team-sync.yml',
        content: ymlContent,
        message: 'chore: add .team-sync.yml via team-sync import',
        branch: default_branch,
      });
    } catch (err) {
      return NextResponse.json(
        { error: 'yml_write_failed', detail: publicErrorDetail(err, '/api/projects/import') },
        { status: 500 },
      );
    }
  }

  // ── Step 3: Project.create (after yml is on the remote) ────────────────
  const userId = (user as unknown as { _id: mongoose.Types.ObjectId })._id;
  let createdProject;
  try {
    createdProject = await Project.create({
      title: body.title!,
      description: body.description ?? '',
      paths: trackedPaths.paths,
      tags: validation.tags,
      tracking_mode: body.tracking_mode ?? 'manual',
      classification,
      github_repos: [{ owner, name, default_branch }],
      repo_url: `https://github.com/${owner}/${name}`,
      created_by: userId,
      contributors: [userId],
      // v2.0.5 P5 fix: only set changelog fields that were actually sent so the
      // model defaults (mode:'date', cadence:7, no label) apply when absent —
      // keeps pre-fix / API clients that omit them backward-compatible.
      ...(body.changelog_mode !== undefined && { changelog_mode: body.changelog_mode }),
      ...(body.changelog_cadence_days !== undefined && {
        changelog_cadence_days: body.changelog_cadence_days,
      }),
      ...(body.changelog_label !== undefined &&
        body.changelog_label !== null && { changelog_label: body.changelog_label }),
    });
  } catch (err) {
    // Per RESEARCH Q7: yml may be orphaned in the repo on this path; orphan
    // is acceptable because subsequent imports take the D-06 happy path.
    // Per RESEARCH Open Question 1: do NOT emit project_imported on
    // db_create_failed — only emit success audits.
    return NextResponse.json(
      { error: 'db_create_failed', detail: publicErrorDetail(err, '/api/projects/import') },
      { status: 500 },
    );
  }

  // ── Step 4: dual audit emission (D-19 + RESEARCH Open Q 4) ─────────────
  // D-NEW-7: recordAudit never throws; not wrapped in try/catch.
  await recordAudit({
    account_id: userId,
    action: 'project_imported',
    repo: { owner, name },
    success: true,
  });
  await recordAudit({
    account_id: userId,
    action: 'repo_link',
    repo: { owner, name },
    success: true,
  });

  // ── Step 5: return 201 ─────────────────────────────────────────────────
  return NextResponse.json(
    {
      project_id: String(createdProject._id),
      redirect_to: `/projects/${String(createdProject._id)}`,
    },
    { status: 201 },
  );
});
