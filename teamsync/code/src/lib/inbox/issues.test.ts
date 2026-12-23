/**
 * Unit tests for Plan 17-02 `lib/inbox/issues.ts` — the Phase 17 lib-gate
 * wrapping the GitHub Issues API + sub-issues API.
 *
 * Strategy: mock the Octokit factory + withFreshToken + recordAudit at the
 * module boundary. Each test asserts on the shape of the Octokit `request(...)`
 * payload AND the audit emission, not on real network behavior. Mirrors the
 * pattern in `code/src/app/api/projects/[id]/repo/file/write/route.test.ts`.
 *
 * Coverage (per Plan 17-02 acceptance criteria):
 *   - Test 1: createIssue serializes frontmatter into body
 *   - Test 2: createIssue emits inbox_item_created audit
 *   - Test 3: updateIssue close path merges actual_time into existing frontmatter
 *   - Test 4: updateIssue emits inbox_item_closed on state→closed
 *   - Test 5: linkSubIssue rejects depth-3 (parent already has a parent)
 *   - Test 6: linkSubIssue depth-2 passes sub_issue_id (NUMERIC id, NOT issue number)
 *   - Test 7: every public function wraps withFreshToken (LM8)
 *
 * LM10: `sub_issue_id` is the GitHub numeric Issue node id, NOT the human
 * `number`. Test 6 asserts `typeof sub_issue_id === 'number'` AND that the
 * test passed a numeric id (NOT sub_issue_number) to linkSubIssue.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.hoisted() lifts these declarations alongside the (also-hoisted) vi.mock()
// factory blocks so the factory closures can reference them without
// "Cannot access X before initialization". Standard vitest mocking pattern.
const {
  mockRequest,
  mockMakeGitHubClient,
  mockWithFreshToken,
  mockRecordAudit,
  mockInvalidateIssueLists,
} = vi.hoisted(() => {
  const mockRequest = vi.fn();
  const mockMakeGitHubClient = vi.fn(() => ({ request: mockRequest }));
  const mockWithFreshToken = vi.fn(
    async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
  );
  const mockRecordAudit = vi.fn();
  const mockInvalidateIssueLists = vi.fn();
  return {
    mockRequest,
    mockMakeGitHubClient,
    mockWithFreshToken,
    mockRecordAudit,
    mockInvalidateIssueLists,
  };
});

vi.mock('@/lib/github/client', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/github/client')>('@/lib/github/client');
  return {
    ...actual,
    makeGitHubClient: mockMakeGitHubClient,
  };
});

vi.mock('@/lib/github-app', () => ({
  withFreshToken: mockWithFreshToken,
}));

vi.mock('@/lib/encryption', () => ({
  encryptToken: vi.fn((s: string) => `enc:${s}`),
  decryptToken: vi.fn((s: string) => s.replace(/^enc:/, '')),
}));

vi.mock('@/lib/audit', () => ({
  recordAudit: mockRecordAudit,
}));

// InboxCache read-through (wired into listIssues) + write-path invalidation.
// Pass-through: always invoke the fetcher (cache-miss semantics) so the
// Octokit-payload assertions below keep exercising the real request path
// without a DB.
vi.mock('./cache', () => ({
  getOrFetchIssueList: vi.fn(
    async (args: { fetcher: () => Promise<unknown> }) => ({
      source: 'cache_miss_fetched' as const,
      payload: await args.fetcher(),
      fetched_at: new Date(),
    }),
  ),
  invalidateIssueListsForRepo: mockInvalidateIssueLists,
}));

import {
  createIssue,
  getIssue,
  updateIssue,
  linkSubIssue,
  listIssuesWithFrontmatter,
  DepthExceededError,
} from './issues';
import type { AccountDocument } from '@/models/Account';

// Minimal AccountDocument stub — only `_id` is read by the audit emission;
// `github_oauth_token_enc` is read by withFreshToken which is mocked.
const fakeAccount = {
  _id: 'account-objectid-sentinel',
  github_oauth_token_enc: 'enc:fake-token',
  github_oauth_refresh_token_enc: 'enc:fake-refresh',
} as unknown as AccountDocument;

beforeEach(() => {
  mockRequest.mockReset();
  mockMakeGitHubClient.mockClear();
  mockWithFreshToken.mockClear();
  mockRecordAudit.mockClear();
  mockInvalidateIssueLists.mockClear();
});

describe('issues.createIssue', () => {
  it('Test 1: serializes frontmatter into Issue body', async () => {
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 42,
        html_url: 'https://github.com/acme/docs/issues/42',
        node_id: 'NID_42',
        id: 999_001,
      },
    });

    await createIssue({
      owner: 'acme',
      name: 'docs',
      title: 'Hello',
      body: 'Hello',
      frontmatter: { context_files: ['docs/a.md'] },
      account: fakeAccount,
    });

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [endpoint, payload] = mockRequest.mock.calls[0] as [string, Record<string, unknown>];
    expect(endpoint).toBe('POST /repos/{owner}/{repo}/issues');
    expect(payload.owner).toBe('acme');
    expect(payload.repo).toBe('docs');
    expect(payload.title).toBe('Hello');
    expect(typeof payload.body).toBe('string');
    const body = payload.body as string;
    expect(body.startsWith('---\n')).toBe(true);
    expect(body.includes('context_files:')).toBe(true);
    expect(body.endsWith('\n\nHello')).toBe(true);
  });

  it('Test 2: emits inbox_item_created audit on success', async () => {
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 7,
        html_url: 'https://github.com/acme/docs/issues/7',
        node_id: 'NID_7',
        id: 999_007,
      },
    });

    await createIssue({
      owner: 'acme',
      name: 'docs',
      title: 'T',
      body: 'B',
      account: fakeAccount,
    });

    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    const call = mockRecordAudit.mock.calls[0][0];
    expect(call.action).toBe('inbox_item_created');
    expect(call.inbox_issue_number).toBe(7);
    expect(call.inbox_issue_url).toBe('https://github.com/acme/docs/issues/7');
    expect(call.success).toBe(true);
    expect(call.repo).toEqual({ owner: 'acme', name: 'docs' });
    // Write-through invalidation: a create must drop the repo's cached lists.
    expect(mockInvalidateIssueLists).toHaveBeenCalledWith('acme', 'docs');
  });

  it('Test 2b: writes a unit-suffixed estimate + readable body line (v2.0.6)', async () => {
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 50,
        html_url: 'https://github.com/acme/docs/issues/50',
        node_id: 'NID_50',
        id: 999_050,
      },
    });

    await createIssue({
      owner: 'acme',
      name: 'docs',
      title: 'Est',
      body: 'Do the work',
      frontmatter: { estimated_time: { manual: { low: 2, high: 3, unit: 'hours' } } },
      account: fakeAccount,
    });

    const body = (mockRequest.mock.calls[0][1] as Record<string, unknown>).body as string;
    // YAML frontmatter carries the unit-suffixed values (not a bare number).
    expect(body).toContain('low: 2 hours');
    expect(body).toContain('high: 3 hours');
    // Body prose leads with the human-readable line, then the user's body.
    expect(body).toContain('**Estimated effort:** 2–3 hours');
    expect(body.endsWith('Do the work')).toBe(true);
  });
});

describe('issues.updateIssue', () => {
  it('Test 3: close path with actualTime merges into existing frontmatter', async () => {
    // First call (getIssue) returns body with existing frontmatter.
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 12,
        state: 'open',
        title: 'T',
        body: '---\ncontext_files:\n  - docs/a.md\n---\n\nbody-content',
        html_url: 'https://github.com/acme/docs/issues/12',
        id: 999_012,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    // Second call (PATCH) returns the closed issue.
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 12,
        html_url: 'https://github.com/acme/docs/issues/12',
        state: 'closed',
      },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 12,
      state: 'closed',
      actualTime: { value: 3.5, unit: 'hours' },
      account: fakeAccount,
    });

    // Find the PATCH call.
    const patchCall = mockRequest.mock.calls.find((c) =>
      String(c[0]).startsWith('PATCH /repos/'),
    );
    expect(patchCall).toBeDefined();
    const patchPayload = patchCall![1] as Record<string, unknown>;
    expect(patchPayload.state).toBe('closed');
    const newBody = patchPayload.body as string;
    // Both old + new frontmatter keys must be present.
    expect(newBody.includes('context_files:')).toBe(true);
    expect(newBody.includes('docs/a.md')).toBe(true);
    expect(newBody.includes('actual_time:')).toBe(true);
    expect(newBody.includes('3.5')).toBe(true);
    expect(newBody.includes('hours')).toBe(true);
    // Body proper should still be present.
    expect(newBody.endsWith('body-content')).toBe(true);
  });

  it('Test 4: emits inbox_item_closed when state changes to closed', async () => {
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 13,
        state: 'open',
        title: 'T',
        body: '',
        html_url: 'https://github.com/acme/docs/issues/13',
        id: 999_013,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 13,
        html_url: 'https://github.com/acme/docs/issues/13',
        state: 'closed',
      },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 13,
      state: 'closed',
      account: fakeAccount,
    });

    expect(mockRecordAudit).toHaveBeenCalled();
    const closedCall = mockRecordAudit.mock.calls.find(
      (c) => (c[0] as { action: string }).action === 'inbox_item_closed',
    );
    expect(closedCall).toBeDefined();
    expect((closedCall![0] as { inbox_issue_number: number }).inbox_issue_number).toBe(13);
    // Write-through invalidation: any successful update drops the repo's
    // cached issue_lists (state changes alter list membership).
    expect(mockInvalidateIssueLists).toHaveBeenCalledWith('acme', 'docs');
  });

  // v2.1.x sub-issue rollup write-back (INBOX-05).
  it('Test 4b: pin rollup merges rollup=manual + estimated_time.manual, preserves context_files, emits inbox_item_updated', async () => {
    // GET current body with existing frontmatter (context_files must survive).
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 30,
        state: 'open',
        title: 'Parent',
        body: '---\ncontext_files:\n  - docs/a.md\n---\n\nparent-body',
        html_url: 'https://github.com/acme/docs/issues/30',
        id: 999_030,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    mockRequest.mockResolvedValueOnce({
      data: { number: 30, state: 'open', html_url: 'https://github.com/acme/docs/issues/30' },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 30,
      rollup: 'manual',
      estimatedTime: { value: 12, unit: 'hours' },
      account: fakeAccount,
    });

    const patchCall = mockRequest.mock.calls.find((c) =>
      String(c[0]).startsWith('PATCH /repos/'),
    );
    expect(patchCall).toBeDefined();
    const newBody = (patchCall![1] as Record<string, unknown>).body as string;
    expect(newBody.includes('context_files:')).toBe(true); // preserved
    expect(newBody.includes('docs/a.md')).toBe(true);
    expect(newBody.includes('rollup: manual')).toBe(true);
    expect(newBody.includes('estimated_time:')).toBe(true);
    expect(newBody.includes('manual:')).toBe(true);
    expect(newBody.includes('12')).toBe(true);
    expect(newBody.endsWith('parent-body')).toBe(true);

    // Non-state mutation → inbox_item_updated (NOT closed/reopened).
    const updatedCall = mockRecordAudit.mock.calls.find(
      (c) => (c[0] as { action: string }).action === 'inbox_item_updated',
    );
    expect(updatedCall).toBeDefined();
  });

  it('Test 4c: reset-to-auto sets rollup=auto and estimatedTime=null clears the pinned manual value', async () => {
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 31,
        state: 'open',
        title: 'Parent',
        body: '---\nrollup: manual\nestimated_time:\n  manual:\n    value: 9\n    unit: hours\ncontext_files:\n  - docs/b.md\n---\n\nbody31',
        html_url: 'https://github.com/acme/docs/issues/31',
        id: 999_031,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    mockRequest.mockResolvedValueOnce({
      data: { number: 31, state: 'open', html_url: 'https://github.com/acme/docs/issues/31' },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 31,
      rollup: 'auto',
      estimatedTime: null,
      account: fakeAccount,
    });

    const patchCall = mockRequest.mock.calls.find((c) =>
      String(c[0]).startsWith('PATCH /repos/'),
    );
    const newBody = (patchCall![1] as Record<string, unknown>).body as string;
    expect(newBody.includes('rollup: auto')).toBe(true);
    // The pinned manual value is cleared (no `manual:` key remains).
    expect(newBody.includes('manual:')).toBe(false);
    // Unrelated keys preserved.
    expect(newBody.includes('context_files:')).toBe(true);
    expect(newBody.includes('docs/b.md')).toBe(true);
  });

  it('Test 4d: dueDate set merges due_date and preserves other keys; null clears it', async () => {
    // --- set ---
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 32,
        state: 'open',
        title: 'Task',
        body: '---\ncontext_files:\n  - docs/c.md\n---\n\nbody32',
        html_url: 'https://github.com/acme/docs/issues/32',
        id: 999_032,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    mockRequest.mockResolvedValueOnce({
      data: { number: 32, state: 'open', html_url: 'https://github.com/acme/docs/issues/32' },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 32,
      dueDate: '2026-08-15',
      account: fakeAccount,
    });

    let patchCall = mockRequest.mock.calls.find((c) =>
      String(c[0]).startsWith('PATCH /repos/'),
    );
    let newBody = (patchCall![1] as Record<string, unknown>).body as string;
    expect(newBody.includes('due_date:')).toBe(true);
    expect(newBody.includes('2026-08-15')).toBe(true);
    expect(newBody.includes('context_files:')).toBe(true); // preserved
    expect(newBody.endsWith('body32')).toBe(true);

    // --- clear ---
    mockRequest.mockReset();
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 32,
        state: 'open',
        title: 'Task',
        body: '---\ndue_date: 2026-08-15\ncontext_files:\n  - docs/c.md\n---\n\nbody32',
        html_url: 'https://github.com/acme/docs/issues/32',
        id: 999_032,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    mockRequest.mockResolvedValueOnce({
      data: { number: 32, state: 'open', html_url: 'https://github.com/acme/docs/issues/32' },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 32,
      dueDate: null,
      account: fakeAccount,
    });

    patchCall = mockRequest.mock.calls.find((c) =>
      String(c[0]).startsWith('PATCH /repos/'),
    );
    newBody = (patchCall![1] as Record<string, unknown>).body as string;
    expect(newBody.includes('due_date:')).toBe(false); // cleared
    expect(newBody.includes('context_files:')).toBe(true); // preserved
  });

  it('Test 4e: changing the estimate refreshes the readable body line + suffixed YAML (v2.0.6)', async () => {
    // getIssue → stored body with a stale readable line + a suffixed estimate.
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 40,
        state: 'open',
        title: 'T',
        body: '---\nestimated_time:\n  manual:\n    low: 1 hour\n    high: 2 hours\n---\n\n**Estimated effort:** 1–2 hours\n\nprose',
        html_url: 'https://github.com/acme/docs/issues/40',
        id: 999_040,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
      },
    });
    mockRequest.mockResolvedValueOnce({
      data: { number: 40, state: 'open', html_url: 'https://github.com/acme/docs/issues/40' },
    });

    await updateIssue({
      owner: 'acme',
      name: 'docs',
      issueNumber: 40,
      estimatedTime: { low: 4, high: 6, unit: 'hours' },
      account: fakeAccount,
    });

    const patchCall = mockRequest.mock.calls.find((c) =>
      String(c[0]).startsWith('PATCH /repos/'),
    );
    const newBody = (patchCall![1] as Record<string, unknown>).body as string;
    // YAML re-suffixed to the new value.
    expect(newBody).toContain('low: 4 hours');
    expect(newBody).toContain('high: 6 hours');
    // Readable line refreshed in place (old one replaced, not stacked).
    expect(newBody).toContain('**Estimated effort:** 4–6 hours');
    expect(newBody).not.toContain('1–2 hours');
    expect(newBody.endsWith('prose')).toBe(true);
  });
});

describe('issues.linkSubIssue (LM10 depth guard + numeric sub_issue_id)', () => {
  it('Test 5: depth-3 attempt throws DepthExceededError BEFORE calling POST sub_issues', async () => {
    // Mock GET parent → 200 (parent already has a parent => depth-3 would result).
    mockRequest.mockResolvedValueOnce({
      data: { number: 5, id: 999_005 },
    });

    await expect(
      linkSubIssue({
        owner: 'acme',
        name: 'docs',
        parent_number: 10,
        child_issue_id: 888_888, // numeric id, NOT issue number (LM10)
        account: fakeAccount,
      }),
    ).rejects.toThrow(DepthExceededError);

    // Only the GET /parent call was made; POST /sub_issues never fired.
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0][0]).toBe(
      'GET /repos/{owner}/{repo}/issues/{issue_number}/parent',
    );
  });

  it('Test 6: depth-2 passes sub_issue_id (NUMERIC id, NOT sub_issue_number)', async () => {
    // GET parent → 404 (no grandparent; depth-2 allowed).
    const notFound = Object.assign(new Error('Not Found'), { status: 404 });
    mockRequest.mockRejectedValueOnce(notFound);
    // POST sub_issues → 200 (success).
    mockRequest.mockResolvedValueOnce({ data: {} });

    // child_issue_id MUST be the GitHub numeric Issue id (LM10) — NOT sub_issue_number,
    // NOT the human-readable issue number. We pass 888_888 (an id) here.
    await linkSubIssue({
      owner: 'acme',
      name: 'docs',
      parent_number: 20,
      child_issue_id: 888_888,
      account: fakeAccount,
    });

    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(mockRequest.mock.calls[1][0]).toBe(
      'POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues',
    );
    const postPayload = mockRequest.mock.calls[1][1] as Record<string, unknown>;
    // Per LM10: parameter key MUST be `sub_issue_id` (numeric id), NOT `sub_issue_number`.
    expect(postPayload).toHaveProperty('sub_issue_id');
    expect(postPayload).not.toHaveProperty('sub_issue_number');
    expect(typeof postPayload.sub_issue_id).toBe('number');
    expect(postPayload.sub_issue_id).toBe(888_888);
  });
});

describe('issues.listIssuesWithFrontmatter (Plan 20-01 — frontmatter enrichment)', () => {
  it('Test 1: parses estimate from body (single list call, mixed frontmatter)', async () => {
    // One list call returning 2 issues — one with estimate frontmatter, one without.
    mockRequest.mockResolvedValueOnce({
      data: [
        {
          number: 1,
          state: 'open',
          title: 'Has estimate',
          html_url: 'https://github.com/acme/docs/issues/1',
          id: 111,
          labels: [],
          assignees: [],
          created_at: '2026-05-01T00:00:00Z',
          updated_at: '2026-05-02T00:00:00Z',
          closed_at: null,
          body: '---\nestimated_time:\n  manual:\n    value: 4\n    unit: hours\nrollup: auto\n---\n\nbody-1',
        },
        {
          number: 2,
          state: 'open',
          title: 'No frontmatter',
          html_url: 'https://github.com/acme/docs/issues/2',
          id: 222,
          labels: [],
          assignees: [],
          created_at: '2026-05-03T00:00:00Z',
          updated_at: '2026-05-04T00:00:00Z',
          closed_at: null,
          body: 'just a plain body, no frontmatter',
        },
      ],
    });

    const items = await listIssuesWithFrontmatter({
      owner: 'acme',
      name: 'docs',
      account: fakeAccount,
    });

    expect(items).toHaveLength(2);
    expect(items[0].issue_number).toBe(1);
    expect(items[0].estimated_time).toEqual({ value: 4, unit: 'hours' });
    expect(items[0].rollup).toBe('auto');
    expect(items[1].issue_number).toBe(2);
    expect(items[1].estimated_time).toBeUndefined();
    expect(items[1].rollup).toBeUndefined();
  });

  it('Test 1b: surfaces due_date (E-08) from body frontmatter; absent when no key', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [
        {
          number: 1,
          state: 'open',
          title: 'Has due date',
          html_url: 'https://github.com/acme/docs/issues/1',
          id: 111,
          labels: [],
          assignees: [],
          created_at: '2026-05-01T00:00:00Z',
          updated_at: '2026-05-02T00:00:00Z',
          closed_at: null,
          body: '---\ndue_date: 2026-07-06\ncontext_files:\n  - docs/a.md\n---\n\nb1',
        },
        {
          number: 2,
          state: 'open',
          title: 'No due date',
          html_url: 'https://github.com/acme/docs/issues/2',
          id: 222,
          labels: [],
          assignees: [],
          created_at: '2026-05-03T00:00:00Z',
          updated_at: '2026-05-04T00:00:00Z',
          closed_at: null,
          body: '---\ncontext_files:\n  - docs/b.md\n---\n\nb2',
        },
      ],
    });

    const items = await listIssuesWithFrontmatter({
      owner: 'acme',
      name: 'docs',
      account: fakeAccount,
    });

    expect(items[0].due_date).toBe('2026-07-06');
    expect(items[1].due_date).toBeUndefined();
  });

  it('Test 2: filters PRs out (same guard as listIssues)', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [
        {
          number: 10,
          state: 'open',
          title: 'A real issue',
          html_url: 'https://github.com/acme/docs/issues/10',
          id: 1010,
          labels: [],
          assignees: [],
          created_at: '2026-05-01T00:00:00Z',
          updated_at: '2026-05-02T00:00:00Z',
          closed_at: null,
          body: '',
        },
        {
          number: 11,
          state: 'open',
          title: 'A pull request',
          html_url: 'https://github.com/acme/docs/pull/11',
          id: 1111,
          labels: [],
          assignees: [],
          created_at: '2026-05-01T00:00:00Z',
          updated_at: '2026-05-02T00:00:00Z',
          closed_at: null,
          body: '',
          pull_request: { url: 'https://api.github.com/...' },
        },
      ],
    });

    const items = await listIssuesWithFrontmatter({
      owner: 'acme',
      name: 'docs',
      account: fakeAccount,
    });

    expect(items).toHaveLength(1);
    expect(items[0].issue_number).toBe(10);
  });

  it('Test 3: single Octokit call when body present (no per-item enrichment)', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [
        {
          number: 1,
          state: 'open',
          title: 'T',
          html_url: 'https://github.com/acme/docs/issues/1',
          id: 1,
          labels: [],
          assignees: [],
          created_at: '2026-05-01T00:00:00Z',
          updated_at: '2026-05-02T00:00:00Z',
          closed_at: null,
          body: '---\nestimated_time:\n  manual:\n    value: 2\n    unit: days\n---\n\nb',
        },
      ],
    });

    await listIssuesWithFrontmatter({
      owner: 'acme',
      name: 'docs',
      account: fakeAccount,
    });

    // Exactly one request: the list call. No GET single-issue round-trip.
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0][0]).toBe('GET /repos/{owner}/{repo}/issues');
  });

  it('Test 4: fallback path when body absent (bounded per-item enrichment)', async () => {
    // List call returns items WITHOUT a body field → fallback to per-item getIssue.
    mockRequest.mockResolvedValueOnce({
      data: [
        {
          number: 1,
          state: 'open',
          title: 'T1',
          html_url: 'https://github.com/acme/docs/issues/1',
          id: 1,
          labels: [],
          assignees: [],
          created_at: '2026-05-01T00:00:00Z',
          updated_at: '2026-05-02T00:00:00Z',
          closed_at: null,
          // no body field at all
        },
      ],
    });
    // Per-item getIssue call returns the full issue with body+frontmatter.
    mockRequest.mockResolvedValueOnce({
      data: {
        number: 1,
        state: 'open',
        title: 'T1',
        html_url: 'https://github.com/acme/docs/issues/1',
        id: 1,
        labels: [],
        assignees: [],
        created_at: '2026-05-01T00:00:00Z',
        updated_at: '2026-05-02T00:00:00Z',
        closed_at: null,
        body: '---\nestimated_time:\n  manual:\n    value: 3\n    unit: weeks\nrollup: manual\n---\n\nbody',
      },
    });

    const items = await listIssuesWithFrontmatter({
      owner: 'acme',
      name: 'docs',
      account: fakeAccount,
    });

    expect(items).toHaveLength(1);
    expect(items[0].estimated_time).toEqual({ value: 3, unit: 'weeks' });
    expect(items[0].rollup).toBe('manual');
    // 1 list call + at most items.length per-item getIssue calls (bounded).
    const singleIssueCalls = mockRequest.mock.calls.filter((c) =>
      /GET \/repos\/\{owner\}\/\{repo\}\/issues\/\{issue_number\}$/.test(String(c[0])),
    );
    expect(singleIssueCalls.length).toBeGreaterThanOrEqual(1);
    expect(singleIssueCalls.length).toBeLessThanOrEqual(1); // == items.length
  });
});

describe('issues — withFreshToken wrap on every public function (LM8)', () => {
  it('Test 7: every Octokit instantiation wraps withFreshToken', async () => {
    mockWithFreshToken.mockClear();

    // Stub the request mock to satisfy all five public invocations.
    mockRequest.mockResolvedValue({
      data: {
        number: 1,
        html_url: 'x',
        node_id: 'n',
        id: 1,
        state: 'open',
        title: '',
        body: '',
        labels: [],
        assignees: [],
        created_at: '',
        updated_at: '',
        closed_at: null,
      },
    });

    await createIssue({
      owner: 'a',
      name: 'b',
      title: '',
      body: '',
      account: fakeAccount,
    });
    await getIssue({ owner: 'a', name: 'b', issueNumber: 1, account: fakeAccount });
    await updateIssue({
      owner: 'a',
      name: 'b',
      issueNumber: 1,
      title: 'edit',
      account: fakeAccount,
    });
    // linkSubIssue depth-2 (no grandparent) — needs 404 from parent then 200 from POST.
    const notFound = Object.assign(new Error('NF'), { status: 404 });
    mockRequest.mockRejectedValueOnce(notFound);
    mockRequest.mockResolvedValueOnce({ data: {} });
    await linkSubIssue({
      owner: 'a',
      name: 'b',
      parent_number: 1,
      child_issue_id: 2,
      account: fakeAccount,
    });

    // 4 public-fn invocations → 4 withFreshToken wraps. Each public function in
    // lib/inbox/issues.ts MUST go through withFreshToken exactly once per call.
    expect(mockWithFreshToken).toHaveBeenCalledTimes(4);
  });
});
