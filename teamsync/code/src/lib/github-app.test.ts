import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
// Imported under test (placeholder structure; concrete implementations land in Phase 11/12
// when the tests are wired):
//   import {
//     exchangeCodeForToken, refreshUserToken, getAuthenticatedUser,
//     verifyOrgMembership, getPrimaryVerifiedEmail, findOrClaimV1Account,
//     withFreshToken, checkRepoAccess, getInstallationOctokit,
//     checkAppInstalledOnRepo, getBranchProtection, putRepoFileContents,
//     getRepoFileContent, setOctokitFactory,
//   } from './github-app';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  // MongoMemoryServer is required because findOrClaimV1Account + withFreshToken
  // mutate the Account collection.
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  // OAuth + App env scaffold — concrete values are not real secrets; tests will
  // inject Octokit stubs via setOctokitFactory so HTTP is never actually called.
  process.env.GITHUB_APP_ID = '1000001';
  process.env.GITHUB_APP_PRIVATE_KEY =
    '-----BEGIN RSA PRIVATE KEY-----\nFAKEKEY\n-----END RSA PRIVATE KEY-----';
  process.env.GITHUB_APP_INSTALLATION_ID = '2000002';
  process.env.GITHUB_OAUTH_CLIENT_ID = 'Iv1.test-client-id';
  process.env.GITHUB_OAUTH_CLIENT_SECRET = 'test-client-secret';
  process.env.GITHUB_ORG_SLUG = 'example-org';
  // Encryption key for withFreshToken (re-encrypts refreshed tokens via encryption.ts).
  process.env.GITHUB_OAUTH_ENC_KEY =
    'f332642c09a7206cd713243a92c4a928cabb3e677ddaa00418762a756c9b55ef';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.GITHUB_APP_ID;
  delete process.env.GITHUB_APP_PRIVATE_KEY;
  delete process.env.GITHUB_APP_INSTALLATION_ID;
  delete process.env.GITHUB_OAUTH_CLIENT_ID;
  delete process.env.GITHUB_OAUTH_CLIENT_SECRET;
  delete process.env.GITHUB_ORG_SLUG;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

describe('github-app: OAuth flow', () => {
  it.todo('exchangeCodeForToken POSTs the OAuth token endpoint with code + client_id + client_secret');
  it.todo(
    'exchangeCodeForToken returns access_token + refresh_token + expires_in (refresh_token always present per D-NEW-3)',
  );
  it.todo('refreshUserToken POSTs with grant_type=refresh_token');
  it.todo('getAuthenticatedUser GETs /user and returns id, login, email, name, avatar_url');
});

describe('github-app: verifyOrgMembership (D-NEW-2)', () => {
  it.todo(
    "verifyOrgMembership returns true when /user/memberships/orgs/{org} state is 'active'",
  );
  it.todo('verifyOrgMembership returns false on 404 response (user not a member)');
  it.todo("verifyOrgMembership defaults org to 'example-org' when not specified");
});

describe('github-app: getPrimaryVerifiedEmail (D-NEW-4)', () => {
  it.todo('getPrimaryVerifiedEmail returns the email where primary===true AND verified===true');
  it.todo('getPrimaryVerifiedEmail returns null when no verified primary email exists');
  it.todo('getPrimaryVerifiedEmail returns null when /user/emails returns empty array');
});

describe('github-app: findOrClaimV1Account (D-NEW-1; was_claim retired in v2.1)', () => {
  it.todo(
    'findOrClaimV1Account returns { is_existing_v2: true } when Account with github_id already exists; updates github_login + avatar_url + tokens',
  );
  it.todo(
    'findOrClaimV1Account returns { is_new: true } when no github_id match; creates a new Account with first-user-becomes-host logic',
  );
  it.todo("findOrClaimV1Account creates new Account with role='host' when no prior host exists");
  it.todo("findOrClaimV1Account creates new Account with role='member' when a host already exists");
  // was_claim branch removed in v2.1 — see
  // .planning/todos/pending/2026-05-24-v21-deprecate-v1-claim-flow.md
});

describe('github-app: withFreshToken (D-NEW-3)', () => {
  // The tokens are select:false on Account: withFreshToken loads them by id
  // (lib/github-tokens.ts), so the account handed in carries only its _id.
  let accountId: mongoose.Types.ObjectId;

  async function seedTokens(access: string, refresh: string): Promise<{ _id: mongoose.Types.ObjectId }> {
    const { encryptToken } = await import('./encryption');
    const Account = (await import('@/models/Account')).default;
    await Account.updateOne(
      { _id: accountId },
      { $set: { github_oauth_token_enc: encryptToken(access), github_oauth_refresh_token_enc: encryptToken(refresh) } },
    );
    return { _id: accountId };
  }

  function stubRefreshEndpoint(body: Record<string, unknown>) {
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  beforeAll(async () => {
    const { connectDB } = await import('./db');
    await connectDB();
    const Account = (await import('@/models/Account')).default;
    const account = await Account.create({ name: 'Fresh Token', email: 'fresh-token@example.com', status: 'active' });
    accountId = account._id as mongoose.Types.ObjectId;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('withFreshToken decrypts and uses the stored access token on first call (no 401)', async () => {
    const { withFreshToken } = await import('./github-app');
    const account = await seedTokens('gho_first_access', 'ghr_first_refresh');
    const op = vi.fn(async (token: string) => `used ${token}`);
    expect(await withFreshToken(account, op)).toBe('used gho_first_access');
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('withFreshToken refreshes on 401 + persists new encrypted tokens + retries op', async () => {
    const { withFreshToken } = await import('./github-app');
    const { decryptToken } = await import('./encryption');
    const account = await seedTokens('gho_expired_access', 'ghr_current_refresh');
    const fetchMock = stubRefreshEndpoint({ access_token: 'gho_rotated_access', refresh_token: 'ghr_rotated_refresh', expires_in: 28800 });
    const op = vi.fn(async (token: string) => {
      if (token === 'gho_expired_access') throw Object.assign(new Error('Bad credentials'), { status: 401 });
      return token;
    });

    expect(await withFreshToken(account, op)).toBe('gho_rotated_access');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'ghr_current_refresh',
    });

    const Account = (await import('@/models/Account')).default;
    const stored = await Account.findById(accountId)
      .select({ github_oauth_token_enc: 1, github_oauth_refresh_token_enc: 1 })
      .lean<{ github_oauth_token_enc: string; github_oauth_refresh_token_enc: string }>();
    expect(decryptToken(stored!.github_oauth_token_enc)).toBe('gho_rotated_access');
    expect(decryptToken(stored!.github_oauth_refresh_token_enc)).toBe('ghr_rotated_refresh');

    // A later call in the same request (same account object) goes straight to
    // the rotated token; it must not retry the spent refresh token.
    const second = vi.fn(async (token: string) => token);
    expect(await withFreshToken(account, second)).toBe('gho_rotated_access');
    expect(second).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('withFreshToken throws descriptive error if refresh itself returns 401 (refresh token expired)', async () => {
    const { withFreshToken } = await import('./github-app');
    const account = await seedTokens('gho_expired_again', 'ghr_expired_refresh');
    stubRefreshEndpoint({ error: 'bad_refresh_token', error_description: 'The refresh token passed is incorrect or expired.' });
    await expect(
      withFreshToken(account, async () => {
        throw Object.assign(new Error('Bad credentials'), { status: 401 });
      }),
    ).rejects.toThrow(/must reconnect GitHub/);
  });

  it('withFreshToken emits oauth_token_refresh audit event with success:true on successful refresh', async () => {
    const { withFreshToken } = await import('./github-app');
    const AuditLog = (await import('@/models/AuditLog')).default;
    const account = await seedTokens('gho_expired_audit', 'ghr_audit_refresh');
    stubRefreshEndpoint({ access_token: 'gho_audit_access', refresh_token: 'ghr_audit_refresh_2' });
    const before = await AuditLog.countDocuments({ account_id: accountId, action: 'oauth_token_refresh', success: true });
    await withFreshToken(account, async (token) => {
      if (token === 'gho_expired_audit') throw Object.assign(new Error('Bad credentials'), { status: 401 });
      return token;
    });
    expect(await AuditLog.countDocuments({ account_id: accountId, action: 'oauth_token_refresh', success: true })).toBe(before + 1);
  });

  it('withFreshToken refuses an account with no stored token', async () => {
    const { withFreshToken, GitHubNotConnectedError } = await import('./github-app');
    const Account = (await import('@/models/Account')).default;
    const bare = await Account.create({ name: 'No Token', email: 'no-token@example.com', status: 'active' });
    const op = vi.fn();
    await expect(withFreshToken({ _id: bare._id as mongoose.Types.ObjectId }, op)).rejects.toBeInstanceOf(GitHubNotConnectedError);
    expect(op).not.toHaveBeenCalled();
  });
});

describe('github-app: installation / repo / branch protection', () => {
  it.todo('checkRepoAccess returns access:true + default_branch on 200');
  it.todo('checkRepoAccess returns access:false on 404');
  it.todo('checkRepoAccess returns access:false on 403');
  it.todo('checkAppInstalledOnRepo returns true when installation.id matches GITHUB_APP_INSTALLATION_ID');
  it.todo('checkAppInstalledOnRepo returns false on 404');
  it.todo('getBranchProtection returns null on 404 (no protection configured)');
  it.todo(
    'getBranchProtection parses required_signatures + required_pull_request_reviews + required_status_checks',
  );
  it.todo(
    'putRepoFileContents uses committer.email of pattern {APP_ID}+teamsync-app[bot]@users.noreply.github.com',
  );
  it.todo('putRepoFileContents returns { sha, commit_sha } from the response');
  it.todo('getRepoFileContent returns { content, sha } with base64-decoded content on 200');
  it.todo('getRepoFileContent returns null on 404');
  it.todo('setOctokitFactory swaps the underlying factory used by subsequent calls');
});
