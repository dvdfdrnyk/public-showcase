/**
 * Unit tests for Plan 18-05 `lib/modules/share.ts` (share-publicly flow) +
 * `lib/modules/seed.ts` (canonical-repo empty-repo-safe seed).
 *
 * Strategy: mock the Phase 17 inbox lib-gate (`createIssue` / `updateIssue`),
 * the Phase 12 write lib-gate (`commitAndPush`), the App-identity Octokit
 * (`getInstallationOctokit`), and the Account model at the module boundary.
 * Each test asserts on the SHAPE of the call payloads (owner/name/path/title/
 * assignees/labels/state), not on real network behavior — mirrors the Phase 17
 * `issues.test.ts` mocking pattern.
 *
 * Coverage (Plan 18-05 Task 1 <behavior>):
 *   - Test 1: shareContentPublicly → createIssue with owner 'example-org',
 *             name 'teamsync-modules', title 'Share publicly: …', assignees =
 *             resolved host logins, labels include 'share-publicly'.
 *   - Test 2: resolveHostAssignees → both logins when 2 host accounts exist.
 *   - Test 3: zero hosts → no_admin_configured failure surfaced.
 *   - Test 4: acceptShareRequest → commitAndPush to 'example-org/teamsync-modules'
 *             at the sub-folder path, then updateIssue state:'closed'.
 *   - Test 5: denyShareRequest → updateIssue state:'closed', NO commitAndPush.
 *   - Test 6: seedModulesRepo → README PUT (no sha) FIRST, then guides/resources
 *             sub-folder files (Pitfall 5 empty-repo branch-init ordering).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockCreateIssue,
  mockUpdateIssue,
  mockCommitAndPush,
  mockGetInstallationOctokit,
  mockOctokitRequest,
  mockAccountFind,
} = vi.hoisted(() => {
  const mockCreateIssue = vi.fn();
  const mockUpdateIssue = vi.fn();
  const mockCommitAndPush = vi.fn();
  const mockOctokitRequest = vi.fn();
  const mockGetInstallationOctokit = vi.fn(async () => ({ request: mockOctokitRequest }));
  const mockAccountFind = vi.fn();
  return {
    mockCreateIssue,
    mockUpdateIssue,
    mockCommitAndPush,
    mockGetInstallationOctokit,
    mockOctokitRequest,
    mockAccountFind,
  };
});

vi.mock('@/lib/inbox/issues', () => ({
  createIssue: mockCreateIssue,
  updateIssue: mockUpdateIssue,
}));

vi.mock('@/lib/github/write', () => ({
  commitAndPush: mockCommitAndPush,
}));

vi.mock('@/lib/github-app', () => ({
  getInstallationOctokit: mockGetInstallationOctokit,
}));

vi.mock('@/models/Account', () => ({
  default: { find: mockAccountFind },
}));

import {
  shareContentPublicly,
  resolveHostAssignees,
  acceptShareRequest,
  denyShareRequest,
  NoAdminConfiguredError,
} from './share';
import { seedModulesRepo } from './seed';
import type { AccountDocument } from '@/models/Account';

const fakeAccount = {
  _id: 'member-objectid-sentinel',
  github_login: 'member-user',
  role: 'member',
} as unknown as AccountDocument;

const fakeAdmin = {
  _id: 'admin-objectid-sentinel',
  github_login: 'host-user',
  role: 'host',
} as unknown as AccountDocument;

/** Return a `.lean()`-able query stub for Account.find(...). */
function findResult(rows: Array<{ github_login: string }>) {
  return { lean: vi.fn(async () => rows) };
}

beforeEach(() => {
  mockCreateIssue.mockReset();
  mockUpdateIssue.mockReset();
  mockCommitAndPush.mockReset();
  mockOctokitRequest.mockReset();
  mockGetInstallationOctokit.mockClear();
  mockAccountFind.mockReset();
});

describe('share.resolveHostAssignees', () => {
  it('Test 2: returns both logins when 2 host accounts exist', async () => {
    mockAccountFind.mockReturnValueOnce(
      findResult([{ github_login: 'host-one' }, { github_login: 'host-two' }]),
    );
    const logins = await resolveHostAssignees();
    expect(mockAccountFind).toHaveBeenCalledWith({ role: 'host' });
    expect(logins).toEqual(['host-one', 'host-two']);
  });

  it('Test 3: surfaces no_admin_configured when zero host accounts exist', async () => {
    mockAccountFind.mockReturnValueOnce(findResult([]));
    await expect(resolveHostAssignees()).rejects.toBeInstanceOf(NoAdminConfiguredError);
  });
});

describe('share.shareContentPublicly', () => {
  it('Test 1: creates the inbox item on the canonical repo, host-assigned, share-publicly labeled', async () => {
    mockAccountFind.mockReturnValueOnce(
      findResult([{ github_login: 'host-one' }, { github_login: 'host-two' }]),
    );
    mockCreateIssue.mockResolvedValueOnce({
      issue_number: 42,
      html_url: 'https://github.com/example-org/teamsync-modules/issues/42',
      node_id: 'NODE',
      id: 999,
    });

    const result = await shareContentPublicly({
      account: fakeAccount,
      moduleId: 'org.example.guides',
      contentTitle: 'Onboarding 101',
      contentBody: 'How to onboard a new teammate.',
      targetSubfolder: 'guides',
    });

    expect(mockCreateIssue).toHaveBeenCalledTimes(1);
    const args = mockCreateIssue.mock.calls[0][0];
    expect(args.owner).toBe('example-org');
    expect(args.name).toBe('teamsync-modules');
    expect(args.title).toMatch(/^Share publicly: Onboarding 101/);
    expect(args.assignees).toEqual(['host-one', 'host-two']);
    expect(args.labels).toContain('share-publicly');
    expect(args.labels).toContain('org.example.guides');
    expect(result).toEqual({
      issue_number: 42,
      html_url: 'https://github.com/example-org/teamsync-modules/issues/42',
    });
  });
});

describe('share.acceptShareRequest', () => {
  it('Test 4: commits to the canonical sub-folder then closes the inbox item', async () => {
    mockCommitAndPush.mockResolvedValueOnce({ commit_sha: 'abc', content_sha: 'def' });
    mockUpdateIssue.mockResolvedValueOnce({ issue_number: 42, state: 'closed' });

    await acceptShareRequest({
      adminAccount: fakeAdmin,
      inboxNumber: 42,
      targetPath: 'guides/onboarding-101.md',
      content: '# Onboarding 101\n',
      commitMessage: 'Add guides/onboarding-101.md via share-publicly',
    });

    expect(mockCommitAndPush).toHaveBeenCalledTimes(1);
    const commitArgs = mockCommitAndPush.mock.calls[0][0];
    expect(commitArgs.owner).toBe('example-org');
    expect(commitArgs.name).toBe('teamsync-modules');
    expect(commitArgs.path).toBe('guides/onboarding-101.md');
    // App-identity octokit must be passed (OD-5) — the installation Octokit stub.
    expect(mockGetInstallationOctokit).toHaveBeenCalled();
    expect(commitArgs.octokit).toBeDefined();

    expect(mockUpdateIssue).toHaveBeenCalledTimes(1);
    const closeArgs = mockUpdateIssue.mock.calls[0][0];
    expect(closeArgs.issueNumber).toBe(42);
    expect(closeArgs.state).toBe('closed');
  });
});

describe('share.denyShareRequest', () => {
  it('Test 5: closes the inbox item with a reason and does NOT commit', async () => {
    mockUpdateIssue.mockResolvedValueOnce({ issue_number: 42, state: 'closed' });

    await denyShareRequest({
      adminAccount: fakeAdmin,
      inboxNumber: 42,
      reason: 'Duplicate of an existing guide.',
    });

    expect(mockCommitAndPush).not.toHaveBeenCalled();
    expect(mockUpdateIssue).toHaveBeenCalledTimes(1);
    const closeArgs = mockUpdateIssue.mock.calls[0][0];
    expect(closeArgs.issueNumber).toBe(42);
    expect(closeArgs.state).toBe('closed');
    // The reason should be carried into the closing body.
    expect(String(closeArgs.body ?? '')).toContain('Duplicate of an existing guide.');
  });
});

describe('seed.seedModulesRepo', () => {
  it('Test 6: issues the README create FIRST (no sha) then the sub-folder files (Pitfall 5)', async () => {
    // Every PUT succeeds; capture the order of `path` arguments.
    mockOctokitRequest.mockImplementation(async (_route: string, params: { path: string }) => ({
      data: { commit: { sha: 'sha' }, content: { sha: 'csha' } },
      _path: params.path,
    }));

    const result = await seedModulesRepo({ adminAccount: fakeAdmin });

    expect(mockGetInstallationOctokit).toHaveBeenCalled();
    const putCalls = mockOctokitRequest.mock.calls.filter(
      ([route]) => typeof route === 'string' && route.includes('PUT'),
    );
    const paths = putCalls.map(([, params]) => (params as { path: string }).path);

    // README must be the FIRST committed file (creates the default branch).
    expect(paths[0]).toBe('README.md');
    // The README create must carry NO sha (empty-repo first commit).
    const readmeParams = putCalls[0][1] as { sha?: string };
    expect(readmeParams.sha).toBeUndefined();

    // Sub-folder scaffolding present AFTER the README.
    expect(paths).toContain('guides/module.yml');
    expect(paths).toContain('guides/index.md');
    expect(paths).toContain('resources/module.yml');
    expect(paths).toContain('resources/index.md');
    const readmeIdx = paths.indexOf('README.md');
    expect(paths.indexOf('guides/module.yml')).toBeGreaterThan(readmeIdx);
    expect(paths.indexOf('resources/module.yml')).toBeGreaterThan(readmeIdx);

    expect(result.committed).toContain('README.md');
  });
});
