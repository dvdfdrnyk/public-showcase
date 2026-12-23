import type { App } from '@octokit/app';
import { Octokit } from '@octokit/rest';
import mongoose from 'mongoose';
import Account, { AccountDocument } from '@/models/Account';
import { encryptToken, decryptToken } from './encryption';
import { loadGitHubTokens, storeGitHubTokens } from './github-tokens';
import { assertNotDemo } from './demo';
import { timedFetch } from './outbound';
import { pickSignUpName } from './account-names';
import { pickNewMemberColor } from './member-color';
import { isGitHubAvatarUrl } from './avatar-url';

/**
 * GitHub App SDK wrapper — OAuth flow, installation tokens, signed-commit writes, and
 * the D-NEW helpers required by the OAuth-only direction (post-plan-check revision).
 *
 * Patterns:
 * - Env vars consumed at call-time (not module-load) so missing-env throws inside the
 *   request, mirroring `db.ts` MONGODB_URI semantics:
 *     - GITHUB_APP_ID                (the App's numeric id)
 *     - GITHUB_APP_PRIVATE_KEY       (RSA private key PEM)
 *     - GITHUB_APP_INSTALLATION_ID   (the App's installation on the org)
 *     - GITHUB_OAUTH_CLIENT_ID + GITHUB_OAUTH_CLIENT_SECRET   (OAuth section of the App)
 *     - GITHUB_ORG_SLUG              (= "example-org", defaulted if unset)
 * - Octokit factory is injectable via `setOctokitFactory(...)` so tests can stub
 *   without nock/msw (per 10-RESEARCH Q11 — constructor injection beats HTTP mocking).
 * - All external-API failures surface as thrown errors with descriptive messages;
 *   callers are responsible for try/catch where graceful degradation is required.
 *
 * D-NEW helpers (added by the post-plan-check revision for the OAuth-only direction):
 * - withFreshToken<T>(account, op)     — auto-401 refresh wrapper (D-NEW-3, resolves HIGH-2)
 * - verifyOrgMembership(token, org)    — org-gate sign-in check (D-NEW-2)
 * - getPrimaryVerifiedEmail(token)     — primary verified email lookup (D-NEW-4)
 * - findOrClaimV1Account({...})        — v1 Account claim helper (D-NEW-1)
 *
 * NOTE: Pre-revision `checkOrgMembership(token, login)` is REPLACED by
 * `verifyOrgMembership(token, org)` — uses /user/memberships/orgs/{org} which works
 * for the authenticated user without needing to know the login upfront.
 */

// =============================================================================
// Octokit factory (constructor injection for test mockability per Q11)
// =============================================================================

type OctokitFactory = (auth: string) => Octokit;

// Demo kill-switch: in demo mode no GitHub client is ever built.
let _octokitFactory: OctokitFactory = (auth) => {
  assertNotDemo('GitHub (user token)');
  // Every GitHub call has a deadline (lib/outbound.ts).
  return new Octokit({ auth, request: { fetch: timedFetch } });
};

export function setOctokitFactory(f: OctokitFactory): void {
  _octokitFactory = f;
}

// =============================================================================
// App lazy singleton (installation token minting)
// =============================================================================

let _app: App | null = null;

/**
 * `@octokit/app` v16 is ESM-only (no CJS `exports`). A static `import { App }`
 * gets transpiled to a CJS `require()` by `tsx server.ts` in dev → crashes with
 * ERR_PACKAGE_PATH_NOT_EXPORTED. We import the type statically (erased at
 * compile) and load the class via dynamic `import()` here, which resolves the
 * ESM package correctly under both `tsx` (dev) and the esbuild CJS prod bundle.
 * Do NOT revert to a static value import, and do NOT add `"type":"module"` to
 * package.json (that breaks the esbuild prod build — see LM1).
 */
async function getApp(): Promise<App> {
  assertNotDemo('GitHub App');
  if (_app) return _app;
  const appId = process.env.GITHUB_APP_ID;
  const privateKey = process.env.GITHUB_APP_PRIVATE_KEY;
  if (!appId) throw new Error('GITHUB_APP_ID environment variable is not set');
  if (!privateKey) throw new Error('GITHUB_APP_PRIVATE_KEY environment variable is not set');
  const { App } = await import('@octokit/app');
  // Installation clients inherit the same deadline on every request.
  _app = new App({ appId, privateKey, Octokit: Octokit.defaults({ request: { fetch: timedFetch } }) });
  return _app;
}

// =============================================================================
// OAuth flow primitives (user-to-server tokens)
// =============================================================================

interface OAuthTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
}

/**
 * Exchanges a GitHub OAuth `code` (from the authorize redirect) for a user access token
 * + refresh token via POST https://github.com/login/oauth/access_token.
 *
 * Per D-NEW-3 the `refresh_token` is always treated as present (defensive — robust to
 * either state of the App's "Expire user tokens" toggle). If GitHub ever returns no
 * `refresh_token`, we throw — that would indicate a misconfigured App rather than a
 * recoverable runtime state.
 */
export async function exchangeCodeForToken(code: string): Promise<OAuthTokenResponse> {
  assertNotDemo('GitHub OAuth');
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET;
  if (!clientId) throw new Error('GITHUB_OAUTH_CLIENT_ID environment variable is not set');
  if (!clientSecret) throw new Error('GITHUB_OAUTH_CLIENT_SECRET environment variable is not set');

  const res = await timedFetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
  });
  if (!res.ok) {
    throw new Error(`GitHub OAuth token exchange failed: HTTP ${res.status}`);
  }
  const data = (await res.json()) as Partial<OAuthTokenResponse> & {
    error?: string;
    error_description?: string;
  };
  if (data.error || !data.access_token) {
    throw new Error(
      `GitHub OAuth token exchange returned error: ${data.error ?? 'unknown'} — ${data.error_description ?? 'no access_token'}`,
    );
  }
  if (!data.refresh_token) {
    throw new Error(
      "GitHub OAuth token exchange returned no refresh_token — D-NEW-3 requires it. Check the App's 'Expire user authorization tokens' setting.",
    );
  }
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
    refresh_token_expires_in: data.refresh_token_expires_in,
  };
}

/**
 * Refreshes a user-to-server access token using a stored refresh token.
 * Used by `withFreshToken<T>` (D-NEW-3) on 401-from-GitHub.
 */
export async function refreshUserToken(
  refreshToken: string,
): Promise<{ access_token: string; refresh_token: string; expires_in: number }> {
  assertNotDemo('GitHub OAuth');
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET;
  if (!clientId) throw new Error('GITHUB_OAUTH_CLIENT_ID environment variable is not set');
  if (!clientSecret) throw new Error('GITHUB_OAUTH_CLIENT_SECRET environment variable is not set');

  const res = await timedFetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
  if (!res.ok) {
    throw new Error(`GitHub OAuth token refresh failed: HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (data.error || !data.access_token || !data.refresh_token) {
    throw new Error(
      `GitHub OAuth token refresh returned error: ${data.error ?? 'unknown'} — ${data.error_description ?? 'missing token in response'}`,
    );
  }
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in ?? 0,
  };
}

/**
 * GET /user — returns the authenticated user's profile.
 * Stable identity: `id` is immutable; `login` (username) can change.
 */
export async function getAuthenticatedUser(accessToken: string): Promise<{
  id: number;
  login: string;
  email: string | null;
  name: string | null;
  avatar_url: string | null;
}> {
  const octokit = _octokitFactory(accessToken);
  const res = await octokit.request('GET /user');
  const u = res.data;
  return {
    id: u.id,
    login: u.login,
    email: u.email ?? null,
    name: u.name ?? null,
    avatar_url: u.avatar_url ?? null,
  };
}

// =============================================================================
// D-NEW-2: Org-membership gate
// =============================================================================

/**
 * Verifies the authenticated user is a member of the given GitHub organization.
 *
 * Uses GET /user/memberships/orgs/{org} (preferred over /orgs/{org}/members/{login}
 * because /user/memberships works for the authenticated user without needing to know
 * the login upfront).
 *
 * Returns `true` when the membership state is 'active'; `false` on 404 (not a member)
 * or any non-active membership state (pending, etc.).
 *
 * Used by Plan 10-03 callback to gate sign-in to members of the configured org only.
 * (Replaces pre-revision `checkOrgMembership` per D-NEW-2.)
 */
export async function verifyOrgMembership(
  accessToken: string,
  org: string = process.env.GITHUB_ORG_SLUG ?? 'example-org',
): Promise<boolean> {
  const octokit = _octokitFactory(accessToken);
  try {
    const res = await octokit.request('GET /user/memberships/orgs/{org}', { org });
    return res.data?.state === 'active';
  } catch (err) {
    if (is404(err)) return false;
    throw err;
  }
}

// =============================================================================
// D-NEW-4: Primary verified email
// =============================================================================

/**
 * Returns the GitHub user's primary verified email, or null if none exists.
 * OAuth scope must include `user:email`. Plan 10-03 callback rejects sign-in
 * with `oauth_signin_failed_no_verified_email` if this returns null.
 */
export async function getPrimaryVerifiedEmail(accessToken: string): Promise<string | null> {
  const octokit = _octokitFactory(accessToken);
  const res = await octokit.request('GET /user/emails');
  const emails = res.data as Array<{ email: string; primary: boolean; verified: boolean }>;
  if (!Array.isArray(emails) || emails.length === 0) return null;
  const match = emails.find((e) => e.primary && e.verified);
  return match?.email ?? null;
}

// =============================================================================
// D-NEW-1: OAuth Account resolution helper (v1-claim branch retired)
// =============================================================================

/**
 * Discriminated-union result from `findOrClaimV1Account`. Exactly one of `is_new`
 * or `is_existing_v2` is `true`.
 *
 * Historical note: pre-`b55a6d0` this union also carried a `was_claim: true`
 * variant for the D-NEW-1 v1-claim flow. That branch is retired as of v2.1 —
 * see `.planning/todos/pending/2026-05-24-v21-deprecate-v1-claim-flow.md`. The
 * 2026-05-24 v1 sweep deleted every Account with `github_id: null`, making the
 * email-match-with-null-github_id query unreachable in production. The function
 * still keeps its `findOrClaimV1Account` name because too many docs / audits /
 * tests reference it by that identifier; renaming is deferred.
 */
export type FindOrClaimResult =
  | { account: AccountDocument; is_new: true; is_existing_v2: false }
  | { account: AccountDocument; is_new: false; is_existing_v2: true };

/**
 * Resolves an OAuth-authenticated user to an Account: returns the existing v2
 * Account if `github_id` is already on file, otherwise creates a brand-new v2
 * Account with first-user-becomes-host logic.
 *
 * Lookup priority:
 *   1. `Account.findOne({ github_id })` — returning v2 user; update github_login,
 *      github_avatar_url, and both encrypted tokens; return is_existing_v2.
 *   2. else `Account.create({...new v2 OAuth-only Account...})` — first OAuth
 *      sign-in; first-user-becomes-host (per 10-RESEARCH Q11 item 2 +
 *      pre-revision plan).
 *
 * The v1-claim branch (was_claim: true, email-match on github_id:null) was
 * removed in v2.1 cleanup — see header comment on `FindOrClaimResult`.
 */
export async function findOrClaimV1Account(input: {
  github_id: number;
  github_login: string;
  email: string;
  avatar_url: string | null;
  access_token_enc: string;
  refresh_token_enc: string;
}): Promise<FindOrClaimResult> {
  const { github_id, github_login, email, access_token_enc, refresh_token_enc } = input;
  // The picture GitHub answers with is a GitHub avatar URL; anything else (a
  // malformed API answer) is dropped rather than stored, so sign-in never
  // stores a picture the profile save would refuse (lib/avatar-url.ts).
  const avatar_url = isGitHubAvatarUrl(input.avatar_url) ? input.avatar_url : null;

  // 1. Returning v2 user — github_id is the immutable identity primary.
  const existingV2 = await Account.findOne({ github_id }).exec();
  if (existingV2) {
    existingV2.set({
      github_login,
      github_avatar_url: avatar_url,
      github_oauth_token_enc: access_token_enc,
      github_oauth_refresh_token_enc: refresh_token_enc,
    });
    // Only the fields set here are validated: a field stored before its
    // current limit (a name of 65-100 characters, say) must never stop a
    // returning member from signing in.
    await existingV2.save({ validateModifiedOnly: true });
    return { account: existingV2, is_new: false, is_existing_v2: true };
  }

  // 2. New v2 Account — first OAuth sign-in for this user.
  //    First-user-becomes-host: if no Account has role:'host', this one becomes
  //    host and is active at once. Everyone after waits for a host's approval
  //    (status 'pending'; Team Management → Pending → Approve/Deny), as v1 did.
  //    The move to GitHub sign-in had created every new account 'active', which
  //    left the host-approval flow unreachable. Returning accounts (step 1) keep
  //    whatever status they have.
  const existingHost = await Account.findOne({ role: 'host' }).exec();
  const role: 'host' | 'member' = existingHost ? 'member' : 'host';
  const status: 'active' | 'pending' = role === 'host' ? 'active' : 'pending';

  const newAccount = await Account.create({
    // The login normalized, with `-2`, `-3`, … if another account's name has
    // the same key (lib/account-names.ts), so sign-up never fails over a name.
    name: await pickSignUpName(github_login, github_id),
    email,
    status,
    role,
    password_hash: null,
    // A random color away from the team's hues (v2.0.10 row 2c,
    // lib/member-color.ts), instead of the model's blue for everyone.
    tag_color: await pickNewMemberColor(),
    avatar_url,
    github_id,
    github_login,
    github_avatar_url: avatar_url,
    github_oauth_token_enc: access_token_enc,
    github_oauth_refresh_token_enc: refresh_token_enc,
    password_retired_at: null,
  });

  return { account: newAccount, is_new: true, is_existing_v2: false };
}

// =============================================================================
// D-NEW-3: Refresh-token wrapper (resolves HIGH-2)
// =============================================================================

/**
 * Wraps a GitHub API call with automatic 401-refresh handling per D-NEW-3.
 *
 * 1. Decrypts the account's stored access token and invokes `op(accessToken)`.
 * 2. If `op` throws a 401-shaped error, calls `refreshUserToken` with the stored
 *    refresh token, persists new encrypted access + refresh tokens to the Account
 *    doc, emits an `oauth_token_refresh` audit event, and retries `op` once with
 *    the fresh access token.
 * 3. If the refresh itself fails (e.g., refresh token also expired), throws a
 *    descriptive error. Phase 11/12 surface this as "Please reconnect GitHub" UX.
 *
 * Used by Phase 11/12 read+write paths. Plan 10-03 callback does NOT use this
 * (callback has a fresh token from the OAuth exchange).
 *
 * **Circular-dep note:** audit.ts imports nothing from this module, so a static
 * `import { recordAudit } from './audit'` is safe; if a future refactor introduces
 * a cycle, switch this to a dynamic `await import('./audit')`.
 */
export async function withFreshToken<T>(
  account: Pick<AccountDocument, '_id'>,
  op: (accessToken: string) => Promise<T>,
): Promise<T> {
  // The tokens are select:false on Account, so they are never on `account`
  // itself: lib/github-tokens.ts loads them by id for this call only.
  const stored = await loadGitHubTokens(account);
  if (!stored?.access_token_enc) throw new GitHubNotConnectedError();
  const accessToken = decryptToken(stored.access_token_enc);
  try {
    return await op(accessToken);
  } catch (err) {
    if (!is401(err)) throw err;
    if (!stored.refresh_token_enc) {
      throw new Error(
        'GitHub OAuth refresh failed: no refresh token is stored, so the user must reconnect GitHub',
      );
    }
    const refreshToken = decryptToken(stored.refresh_token_enc);
    let fresh: { access_token: string; refresh_token: string };
    try {
      fresh = await refreshUserToken(refreshToken);
    } catch (refreshErr) {
      const msg = refreshErr instanceof Error ? refreshErr.message : String(refreshErr);
      // Audit the refresh failure (best-effort; recordAudit never throws per D-NEW-7).
      const { recordAudit } = await import('./audit');
      await recordAudit({
        account_id: (account as unknown as { _id: mongoose.Types.ObjectId })._id,
        action: 'oauth_token_refresh',
        success: false,
        error_message: msg,
      });
      throw new Error(
        `GitHub OAuth refresh failed — user must reconnect GitHub (Phase 11/12 UX): ${msg}`,
      );
    }
    // Store the rotated pair; the per-request cache in github-tokens.ts picks
    // it up, so a later call in the same request doesn't reuse the old token.
    await storeGitHubTokens(account, {
      access_token_enc: encryptToken(fresh.access_token),
      refresh_token_enc: encryptToken(fresh.refresh_token),
    });
    const { recordAudit } = await import('./audit');
    await recordAudit({
      account_id: (account as unknown as { _id: mongoose.Types.ObjectId })._id,
      action: 'oauth_token_refresh',
      success: true,
    });
    return await op(fresh.access_token);
  }
}

/** Thrown by withFreshToken when the account has no stored GitHub token. */
export class GitHubNotConnectedError extends Error {
  constructor() {
    super('GitHub is not connected for this account: sign in with GitHub again');
    this.name = 'GitHubNotConnectedError';
  }
}

// =============================================================================
// Installation token + repo-access + signed-commit + branch protection
// =============================================================================

/**
 * GET /repos/{owner}/{name} via the user's access token — checks whether the user can
 * read the repo. Returns `{ access: false, default_branch: null }` on 404/403.
 */
export async function checkRepoAccess(
  accessToken: string,
  owner: string,
  name: string,
): Promise<{ access: boolean; default_branch: string | null; can_push?: boolean }> {
  const octokit = _octokitFactory(accessToken);
  try {
    const res = await octokit.request('GET /repos/{owner}/{repo}', { owner, repo: name });
    // `permissions` is the signed-in user's own access to this repository.
    // Routes that make the App write to the repo require push, not just read.
    const perms = (res.data as { permissions?: { admin?: boolean; maintain?: boolean; push?: boolean } }).permissions;
    return {
      access: true,
      default_branch: res.data.default_branch ?? null,
      can_push: Boolean(perms?.push || perms?.maintain || perms?.admin),
    };
  } catch (err) {
    if (is404(err) || is403(err)) return { access: false, default_branch: null };
    throw err;
  }
}

/**
 * Returns an Octokit instance authed as the GitHub App installation
 * (the installation on the configured org). Used for signed commits + branch-protection reads.
 */
export async function getInstallationOctokit(): Promise<Octokit> {
  const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
  if (!installationId) {
    throw new Error('GITHUB_APP_INSTALLATION_ID environment variable is not set');
  }
  const app = await getApp();
  const installationOctokit = await app.getInstallationOctokit(Number(installationId));
  // `getInstallationOctokit` returns Octokit type already; cast for return signature.
  return installationOctokit as unknown as Octokit;
}

/**
 * GET /repos/{owner}/{name}/installation via installation Octokit. Returns true when
 * the App is installed on the repo AND the installation id matches our locked
 * GITHUB_APP_INSTALLATION_ID; false on 404.
 */
export async function checkAppInstalledOnRepo(owner: string, name: string): Promise<boolean> {
  const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
  if (!installationId) {
    throw new Error('GITHUB_APP_INSTALLATION_ID environment variable is not set');
  }
  const octokit = await getInstallationOctokit();
  try {
    const res = await octokit.request('GET /repos/{owner}/{repo}/installation', {
      owner,
      repo: name,
    });
    return String((res.data as { id: number }).id) === installationId;
  } catch (err) {
    if (is404(err)) return false;
    throw err;
  }
}

/**
 * GET /repos/{owner}/{name}/branches/{branch}/protection via installation Octokit.
 * Returns null on 404 (no protection configured).
 *
 * Field shape mirrors the GitHub Branch Protection API:
 * https://docs.github.com/en/rest/branches/branch-protection
 */
export async function getBranchProtection(
  owner: string,
  name: string,
  branch: string,
): Promise<{
  required_pull_request_reviews: {
    dismiss_stale_reviews: boolean;
    required_approving_review_count: number;
  } | null;
  required_signatures: { enabled: boolean } | null;
  required_status_checks: { contexts: string[] } | null;
  enforce_admins: { enabled: boolean } | null;
} | null> {
  const octokit = await getInstallationOctokit();
  try {
    const res = await octokit.request(
      'GET /repos/{owner}/{repo}/branches/{branch}/protection',
      { owner, repo: name, branch },
    );
    const d = res.data as {
      required_pull_request_reviews?: {
        dismiss_stale_reviews?: boolean;
        required_approving_review_count?: number;
      };
      required_signatures?: { enabled?: boolean };
      required_status_checks?: { contexts?: string[] };
      enforce_admins?: { enabled?: boolean };
    };
    return {
      required_pull_request_reviews: d.required_pull_request_reviews
        ? {
            dismiss_stale_reviews: d.required_pull_request_reviews.dismiss_stale_reviews ?? false,
            required_approving_review_count:
              d.required_pull_request_reviews.required_approving_review_count ?? 0,
          }
        : null,
      required_signatures: d.required_signatures
        ? { enabled: d.required_signatures.enabled ?? false }
        : null,
      required_status_checks: d.required_status_checks
        ? { contexts: d.required_status_checks.contexts ?? [] }
        : null,
      enforce_admins: d.enforce_admins ? { enabled: d.enforce_admins.enabled ?? false } : null,
    };
  } catch (err) {
    if (is404(err)) return null;
    throw err;
  }
}

/**
 * PUT /repos/{owner}/{name}/contents/{path} via installation Octokit. GitHub auto-signs
 * the commit with the App's GPG key (per D-16; see 10-RESEARCH Q2).
 *
 * Committer identity:
 *   name:  "team-sync[bot]"
 *   email: `${GITHUB_APP_ID}+teamsync-app[bot]@users.noreply.github.com`
 *
 * Use this exact email pattern — git rejects mismatched emails on signed-commit
 * verification per the GitHub App bot-identity contract.
 */
export async function putRepoFileContents(input: {
  owner: string;
  name: string;
  path: string;
  content: string;
  message: string;
  branch: string;
  sha?: string;
}): Promise<{ sha: string; commit_sha: string }> {
  const appId = process.env.GITHUB_APP_ID;
  if (!appId) throw new Error('GITHUB_APP_ID environment variable is not set');
  const committerEmail = `${appId}+teamsync-app[bot]@users.noreply.github.com`;

  const octokit = await getInstallationOctokit();
  const res = await octokit.request('PUT /repos/{owner}/{repo}/contents/{path}', {
    owner: input.owner,
    repo: input.name,
    path: input.path,
    message: input.message,
    content: Buffer.from(input.content, 'utf8').toString('base64'),
    branch: input.branch,
    sha: input.sha,
    committer: { name: 'team-sync[bot]', email: committerEmail },
  });
  const data = res.data as { content?: { sha?: string }; commit?: { sha?: string } };
  return {
    sha: data.content?.sha ?? '',
    commit_sha: data.commit?.sha ?? '',
  };
}

// =============================================================================
// D-NEW-6 support (Plan 10-05): fetch repo file content for 3-way merge
// =============================================================================

/**
 * GET /repos/{owner}/{name}/contents/{path}?ref={branch} via installation Octokit.
 * Used by Plan 10-05 wizard preview endpoint to populate the 3-way merge UI.
 *
 * Returns null on 404 (file does not exist — wizard action becomes 'create').
 * On 200: decodes the base64 content and returns `{ content, sha }`.
 */
export async function getRepoFileContent(input: {
  owner: string;
  name: string;
  path: string;
  branch: string;
}): Promise<{ content: string; sha: string } | null> {
  const octokit = await getInstallationOctokit();
  try {
    const res = await octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
      owner: input.owner,
      repo: input.name,
      path: input.path,
      ref: input.branch,
    });
    const data = res.data as { content?: string; sha?: string; encoding?: string };
    // #34: only short-circuit on missing sha. Empty content (e.g., .gitkeep)
    // is valid — we still need the sha so MERGE actions can supply it.
    if (typeof data.sha !== 'string') return null;
    // GitHub returns base64-encoded content with possible newlines.
    // Empty files come back as content === '' which is valid; decode safely.
    const decoded = data.content ? Buffer.from(data.content, 'base64').toString('utf8') : '';
    return { content: decoded, sha: data.sha };
  } catch (err) {
    if (is404(err)) return null;
    throw err;
  }
}

// =============================================================================
// Phase 16 (Plan 16-02): import-flow repo metadata + depth-1 tree helpers
// =============================================================================

/**
 * GET /repos/{owner}/{repo} via the installation Octokit. Used by Plan 16-02
 * `/api/github/import/preview` to fetch repo metadata (description, default
 * branch, visibility) AFTER the install-gate has already confirmed the App is
 * installed on the repo (per D-03 install-gate-FIRST ordering).
 *
 * Returns `null` on 404 (treat as "repo not found" — surfaces as `repo_not_found`
 * in the probe response). Other errors propagate.
 *
 * Auth choice: installation Octokit (NOT user OAuth) — symmetric with the
 * preview route's design, since the install-gate confirmed App access.
 */
export async function getRepoMetadata(
  owner: string,
  name: string,
): Promise<{
  owner: string;
  name: string;
  default_branch: string;
  description: string | null;
  private: boolean;
} | null> {
  const octokit = await getInstallationOctokit();
  try {
    const res = await octokit.request('GET /repos/{owner}/{repo}', {
      owner,
      repo: name,
    });
    const d = res.data as {
      default_branch?: string;
      description?: string | null;
      private?: boolean;
    };
    return {
      owner,
      name,
      default_branch: d.default_branch ?? 'main',
      description: d.description ?? null,
      private: d.private ?? false,
    };
  } catch (err) {
    if (is404(err)) return null;
    throw err;
  }
}

/**
 * GET /repos/{owner}/{repo}/git/trees/{tree_sha} via the installation Octokit
 * **without** `recursive=1`. Used by Plan 16-02 `/api/github/import/preview`
 * to feed `detectSections` heuristics (D-09 + D-09a).
 *
 * **EXPLICIT NO-RECURSIVE NOTE:** This helper is intentionally depth-1 only.
 * The existing recursive variant lives in `code/src/lib/github/client.ts`
 * (`getTree`). Do NOT add `recursive: 1` here — depth-1 is the documented
 * difference and the basis for the heuristic-detection performance contract
 * (RESEARCH Q1: bounded tree, no truncation risk, ~50 entries at the 99th
 * percentile).
 *
 * On a missing branch (404) the call throws — caller's responsibility to
 * surface as 404 in the probe response.
 */
export async function getRepoTreeDepth1(args: {
  owner: string;
  name: string;
  branch: string;
}): Promise<{ entries: Array<{ path: string; type: 'blob' | 'tree' }> }> {
  const octokit = await getInstallationOctokit();
  const res = await octokit.request(
    'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
    {
      owner: args.owner,
      repo: args.name,
      tree_sha: args.branch,
    },
  );
  const data = res.data as {
    tree?: Array<{ path?: string; type?: string }>;
  };
  return {
    entries: (data.tree ?? []).map((e) => ({
      path: e.path ?? '',
      type: (e.type === 'tree' ? 'tree' : 'blob') as 'blob' | 'tree',
    })),
  };
}

// =============================================================================
// Error-shape helpers
// =============================================================================

function is401(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status: number }).status === 401;
  }
  return false;
}

function is403(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status: number }).status === 403;
  }
  return false;
}

function is404(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status: number }).status === 404;
  }
  return false;
}
