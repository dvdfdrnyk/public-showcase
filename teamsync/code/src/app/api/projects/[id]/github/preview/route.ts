import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { rateLimitResponse } from '@/lib/rate-limit';
import { isValidGitHubOwner, isValidGitHubRepoName } from '@/lib/github/repo-name';
import {
  checkRepoAccess,
  checkAppInstalledOnRepo,
  getRepoFileContent,
  withFreshToken,
} from '@/lib/github-app';
import { PROFILES } from '@/lib/profile-presets';
import type { AccountDocument } from '@/models/Account';

/**
 * #28 follow-up (audit todo 2026-05-23-v21-audit-github-routes-withfreshtoken-coverage):
 * the user-OAuth-token call below (`checkRepoAccess`) is wrapped in
 * `withFreshToken` (Phase 10 D-NEW-3) so an expired access token auto-refreshes
 * via the stored refresh token. `withFreshToken` decrypts the token internally,
 * which is why the prior inline `decryptToken(tokenEnc)` block was removed.
 *
 * `checkAppInstalledOnRepo` and `getRepoFileContent` authenticate as the
 * GitHub App installation (not the user) — they do NOT use the user OAuth
 * token, so they are intentionally NOT wrapped. Symmetric with the /structure
 * fix (bb7dc94). Refresh-also-failed returns `{ error: 'session_expired' }` 401.
 */

/**
 * POST /api/projects/[id]/github/preview
 *
 * Wizard step 2→3 transition endpoint. Validates the user's access to the
 * pasted GitHub repo, checks that the team-sync GitHub App is installed on
 * the org, and — per D-NEW-6 (resolves Phase 10 round-1 HIGH-3) — fetches the
 * existing content of every template file in the chosen profile so step 3
 * can render a REAL side-by-side 3-way diff.
 *
 * Per-file action enum (returned in each `files[]` entry):
 *   - 'create' — file does not exist on repo; wizard offers a single "Accept
 *                profile template" button.
 *   - 'skip'   — file exists AND content === template; wizard shows a
 *                "Keep existing (no scaffold)" read-only preview (D-NEW-6 rename).
 *   - 'merge'  — file exists AND content !== template; wizard renders the
 *                3-column side-by-side diff (v1 / template / repo) + the
 *                Mine/Theirs/Both/Custom picker (D-NEW-6).
 *
 * **v2.0 scope limitation (D-NEW-6 partial delivery — NEW-MED-1 accepted as
 * v2.0 reality per round-2 plan-check):** `v1_content` is ALWAYS null in v2.0.
 * The wizard ships the 4-picker layout structurally but "Mine" is disabled and
 * "Both" effectively yields `template + repo` only. The structural 3-way merge
 * component is forward-compatible — restoring full Mine/Both behavior requires
 * only populating `v1_content` (a server-side fetch of v1 thread/reply markdown
 * from MongoDB), which is tracked in v2.1 at
 * `.planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md`.
 *
 * No audit row is emitted (D-10: this is a read-scope operation, not a write
 * or OAuth-lifecycle event).
 *
 * Spec: see Plan 10-04 T3 acceptance criteria.
 */
export const POST = withAuth(async (req, _context, user) => {
  // 1. Body validation
  // Phase 16 D-10 + D-11: body param renamed `profile` → `classification`.
  // Route still enforces `'coding' | 'outreach'` because migrate-wizard's UX
  // stays enum-bound (D-11). Free-form classifications use `/api/projects/import`
  // (Plan 16-02).
  type Body = {
    owner?: string;
    name?: string;
    classification?: string;
  };
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const { owner, name, classification } = body;
  // A real GitHub owner and repo name: they go into GitHub REST paths and are
  // stored on the project (no `.`/`..`; lib/github/repo-name.ts).
  if (!isValidGitHubOwner(owner)) {
    return NextResponse.json({ error: 'invalid_owner' }, { status: 400 });
  }
  if (!isValidGitHubRepoName(name)) {
    return NextResponse.json({ error: 'invalid_name' }, { status: 400 });
  }
  if (classification !== 'coding' && classification !== 'outreach') {
    return NextResponse.json(
      {
        error: 'invalid_classification',
        hint: "classification must be 'coding' or 'outreach'",
      },
      { status: 400 },
    );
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

  // Per account (shared with the GitHub import preview): each preview spends
  // up to about 8 GitHub calls of the team's shared App quota.
  const limited = await rateLimitResponse('githubPreview', user._id);
  if (limited) return limited;

  // 3. Check user repo access via withFreshToken (#28 follow-up).
  //    The wrapper decrypts the access token internally and auto-refreshes on
  //    401 via the stored refresh token (D-NEW-3). On refresh failure we
  //    surface session_expired 401 so the wizard can prompt re-auth.
  let access: boolean;
  let default_branch: string | null;
  // Reported so the wizard can stop at step 3: linking needs push
  // (link/route.ts), and the wizard used to find out only at step 4.
  let can_push = false;
  try {
    const result = await withFreshToken(user as AccountDocument, async (accessToken) => {
      return await checkRepoAccess(accessToken, owner, name);
    });
    access = result.access;
    default_branch = result.default_branch;
    can_push = result.can_push === true;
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
        { error: 'token_decrypt_failed', detail: publicErrorDetail(e, '/api/projects/[id]/github/preview') },
        { status: 500 },
      );
    }
    throw err;
  }
  const repo_url = `https://github.com/${owner}/${name}`;

  if (!access) {
    return NextResponse.json(
      {
        access: false,
        app_installed: false,
        default_branch: null,
        populated: false,
        repo_url,
        files: [],
      },
      { status: 200 },
    );
  }

  // 4. Check team-sync GitHub App is installed on the org
  const app_installed = await checkAppInstalledOnRepo(owner, name);

  // 5. Determine whether the repo is populated (has files at the root)
  //    If the App is not installed, we can't peek at root contents reliably via
  //    the installation token; surface a degraded preview that defers
  //    install-then-retry to the wizard's inline install panel (D-18 + RESEARCH Q1).
  let populated = false;
  if (app_installed && default_branch) {
    // Probe the root: if README.md (or any profile template path's root entry)
    // exists, treat as populated. Using getRepoFileContent('README.md') is the
    // cheapest single-path probe and matches the wizard's first template file
    // for both profiles.
    try {
      const rootProbe = await getRepoFileContent({
        owner,
        name,
        path: 'README.md',
        branch: default_branch,
      });
      populated = rootProbe !== null;
    } catch {
      populated = false;
    }
  }

  // 6. D-NEW-6 — fetch existing content per template path and build the per-file entries.
  //    If the App is not installed, we can't fetch via installation token; in that case
  //    return all-create entries (template content only) so the wizard can still render
  //    step 3 in a degraded state and surface the "Install App" CTA inline.
  const templateFiles = PROFILES[classification].files;
  type FileEntry = {
    path: string;
    action: 'create' | 'merge' | 'skip';
    existing_content: string | null;
    template_content: string;
    /**
     * v2.0: always null (D-NEW-6 partial delivery; NEW-MED-1 accepted as v2.0
     * reality). Restoring real v1 content is a v2.1 todo — see top-of-file note.
     */
    v1_content: string | null;
    description: string;
  };
  const files: FileEntry[] = [];

  for (const file of templateFiles) {
    let existing: { content: string; sha: string } | null = null;
    if (app_installed && default_branch) {
      try {
        existing = await getRepoFileContent({
          owner,
          name,
          path: file.path,
          branch: default_branch,
        });
      } catch {
        // Treat fetch failure as "missing" — wizard will offer create.
        existing = null;
      }
    }

    let action: FileEntry['action'];
    if (existing === null) {
      action = 'create';
    } else if (existing.content === file.content) {
      action = 'skip';
    } else {
      action = 'merge';
    }

    files.push({
      path: file.path,
      action,
      existing_content: existing?.content ?? null,
      template_content: file.content,
      v1_content: null,
      description: file.description,
    });
  }

  return NextResponse.json(
    {
      access: true,
      can_push,
      app_installed,
      default_branch,
      populated,
      repo_url,
      files,
    },
    { status: 200 },
  );
});
