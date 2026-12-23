/**
 * Input limits on the project inbox routes (lib/limits.ts, release v2.0.9):
 * issue titles, bodies, labels, assignees, context files, estimates, due
 * dates, the list's ?page / ?per_page, the [issueNumber] param, the sub-issue
 * child id, and the context-files attach cap. The inbox lib-gate is mocked at
 * the module boundary (it has its own tests); the routes and schemas are real.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { makeAuthCookie } from '@/test-utils/auth';
import { COUNT, TEXT, TIME_UNIT_MAX } from '@/lib/limits';

const h = vi.hoisted(() => ({
  listIssues: vi.fn(),
  getIssue: vi.fn(),
  updateIssue: vi.fn(),
  unlinkSubIssue: vi.fn(),
}));

vi.mock('@/lib/inbox/issues', async () => {
  const actual = await vi.importActual<typeof import('@/lib/inbox/issues')>('@/lib/inbox/issues');
  return { ...actual, listIssues: h.listIssues, getIssue: h.getIssue, updateIssue: h.updateIssue, unlinkSubIssue: h.unlinkSubIssue };
});
vi.mock('@/lib/inbox/search', () => ({ invalidateSearchCache: vi.fn() }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn() }));
vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(async (_user: unknown, op: (token: string) => Promise<unknown>) => op('test-access-token')),
  checkRepoAccess: vi.fn(async () => ({ access: true, default_branch: 'main' })),
}));
vi.mock('@/lib/github/access-cache', () => ({
  getCachedAccess: vi.fn(() => ({ access: true, default_branch: 'main' })),
  refreshAccess: vi.fn(),
}));

let mongod: MongoMemoryServer;
let cookie: string;
let projectId: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'inbox-input-limits-secret-at-least-32-characters';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Inbox Limits',
    email: 'inbox-limits@example.com',
    status: 'active',
    github_id: 78,
    github_login: 'inbox-limits',
    github_oauth_token_enc: 'enc:fake',
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  cookie = await makeAuthCookie(String(account._id));
  projectId = String(
    (
      await Project.create({
        title: 'Inbox Limits',
        created_by: account._id,
        classification: 'coding',
        github_repos: [{ owner: 'acme', name: 'docs', default_branch: 'main' }],
      })
    )._id,
  );
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

beforeEach(() => {
  vi.clearAllMocks();
  h.listIssues.mockResolvedValue([]);
  h.updateIssue.mockResolvedValue({});
  h.unlinkSubIssue.mockResolvedValue(undefined);
});

function req(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { Cookie: cookie, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
describe('issue body schemas (create and update)', () => {
  async function schemas() {
    return import('./_shared');
  }
  const base = { title: 'T', body: '' };

  it('title: one line of at most TEXT.issueTitle; body at most TEXT.issueBody', async () => {
    const { CreateIssueBodySchema, UpdateIssueBodySchema } = await schemas();
    expect(CreateIssueBodySchema.safeParse({ ...base, title: 't'.repeat(TEXT.issueTitle) }).success).toBe(true);
    expect(CreateIssueBodySchema.safeParse({ ...base, title: 't'.repeat(TEXT.issueTitle + 1) }).success).toBe(false);
    expect(UpdateIssueBodySchema.safeParse({ title: 't'.repeat(TEXT.issueTitle + 1) }).success).toBe(false);
    for (const title of ['evil\u202etxt', 'line\nbreak', 'tab\there']) {
      expect(CreateIssueBodySchema.safeParse({ ...base, title }).success, JSON.stringify(title)).toBe(false);
      expect(UpdateIssueBodySchema.safeParse({ title }).success).toBe(false);
    }
    expect(CreateIssueBodySchema.safeParse({ ...base, body: 'b'.repeat(TEXT.issueBody) }).success).toBe(true);
    expect(CreateIssueBodySchema.safeParse({ ...base, body: 'b'.repeat(TEXT.issueBody + 1) }).success).toBe(false);
    // The body is markdown: line breaks are fine.
    expect(UpdateIssueBodySchema.safeParse({ body: 'line one\nline two' }).success).toBe(true);
  });

  it('labels: at most COUNT.issueLabels, each one line of at most TEXT.issueLabel', async () => {
    const { CreateIssueBodySchema, UpdateIssueBodySchema } = await schemas();
    const labels = (n: number) => Array.from({ length: n }, (_, i) => `label ${i}`);
    expect(CreateIssueBodySchema.safeParse({ ...base, labels: labels(COUNT.issueLabels) }).success).toBe(true);
    expect(CreateIssueBodySchema.safeParse({ ...base, labels: labels(COUNT.issueLabels + 1) }).success).toBe(false);
    expect(UpdateIssueBodySchema.safeParse({ labels: ['l'.repeat(TEXT.issueLabel)] }).success).toBe(true);
    expect(UpdateIssueBodySchema.safeParse({ labels: ['l'.repeat(TEXT.issueLabel + 1)] }).success).toBe(false);
    for (const label of ['', 'bug\u202e', 'a\nb']) {
      expect(UpdateIssueBodySchema.safeParse({ labels: [label] }).success, JSON.stringify(label)).toBe(false);
    }
    expect(UpdateIssueBodySchema.safeParse({ labels: ['good first issue 🐛'] }).success).toBe(true);
  });

  it('assignees: at most COUNT.issueAssignees GitHub logins', async () => {
    const { CreateIssueBodySchema, UpdateIssueBodySchema } = await schemas();
    const logins = (n: number) => Array.from({ length: n }, (_, i) => `user-${i}`);
    expect(CreateIssueBodySchema.safeParse({ ...base, assignees: logins(COUNT.issueAssignees) }).success).toBe(true);
    expect(CreateIssueBodySchema.safeParse({ ...base, assignees: logins(COUNT.issueAssignees + 1) }).success).toBe(false);
    for (const login of ['-dash', 'double--dash', 'a'.repeat(40), 'has space', '..', 'name\u202e']) {
      expect(UpdateIssueBodySchema.safeParse({ assignees: [login] }).success, login).toBe(false);
    }
    expect(UpdateIssueBodySchema.safeParse({ assignees: ['ada-brightwater-demo', 'a'.repeat(39)] }).success).toBe(true);
  });

  it('context_files: at most COUNT.contextFiles entries of at most TEXT.contextPath, no `..` segment or control characters; spaces and [[wikilinks]] are fine', async () => {
    const { CreateIssueBodySchema, UpdateIssueBodySchema, isContextFileEntry } = await schemas();
    const files = (n: number) => Array.from({ length: n }, (_, i) => `docs/f${i}.md`);
    expect(CreateIssueBodySchema.safeParse({ ...base, frontmatter: { context_files: files(COUNT.contextFiles) } }).success).toBe(true);
    expect(CreateIssueBodySchema.safeParse({ ...base, frontmatter: { context_files: files(COUNT.contextFiles + 1) } }).success).toBe(false);
    expect(UpdateIssueBodySchema.safeParse({ context_files: files(COUNT.contextFiles + 1) }).success).toBe(false);
    expect(isContextFileEntry('p'.repeat(TEXT.contextPath))).toBe(true);
    expect(isContextFileEntry('p'.repeat(TEXT.contextPath + 1))).toBe(false);
    for (const bad of ['../secrets.md', 'docs/../../x.md', '[[../outside]]', 'docs\\..\\x.md', 'evil\u202e.md', 'a\nb.md']) {
      expect(isContextFileEntry(bad), JSON.stringify(bad)).toBe(false);
      expect(UpdateIssueBodySchema.safeParse({ context_files: [bad] }).success).toBe(false);
    }
    for (const good of ['Daily Notes/2026-12-01.md', '[[My Note]]', '[[note#Heading|alias]]', 'docs/a..b.md']) {
      expect(isContextFileEntry(good), good).toBe(true);
    }
  });

  it('estimates and actual time: above 0 and at most TIME_UNIT_MAX[unit]; a range runs low to high', async () => {
    const { CreateIssueBodySchema, UpdateIssueBodySchema } = await schemas();
    const estimate = (manual: unknown) => CreateIssueBodySchema.safeParse({ ...base, frontmatter: { estimated_time: { manual } } }).success;
    for (const [unit, max] of Object.entries(TIME_UNIT_MAX)) {
      expect(estimate({ value: max, unit }), `${max} ${unit}`).toBe(true);
      expect(estimate({ value: max + 1, unit }), `${max + 1} ${unit}`).toBe(false);
      expect(UpdateIssueBodySchema.safeParse({ actual_time: { value: max, unit } }).success).toBe(true);
      expect(UpdateIssueBodySchema.safeParse({ actual_time: { value: max + 0.5, unit } }).success).toBe(false);
    }
    expect(estimate({ value: 0, unit: 'hours' })).toBe(false);
    expect(estimate({ value: -1, unit: 'hours' })).toBe(false);
    expect(estimate({ low: 2, high: 5, unit: 'days' })).toBe(true);
    expect(estimate({ low: 3, high: 3, unit: 'days' })).toBe(true);
    expect(estimate({ low: 5, high: 2, unit: 'days' })).toBe(false);
    expect(estimate({ low: 1, high: TIME_UNIT_MAX.weeks + 1, unit: 'weeks' })).toBe(false);
    expect(UpdateIssueBodySchema.safeParse({ estimated_time: { low: 9, high: 1, unit: 'hours' } }).success).toBe(false);
    expect(UpdateIssueBodySchema.safeParse({ estimated_time: null }).success).toBe(true);
    expect(UpdateIssueBodySchema.safeParse({ actual_time: { value: 0, unit: 'hours' } }).success).toBe(false);
    // The Close Issue dialog's stated range starts at ACTUAL_TIME.min (0.25), and so does the server's.
    for (const unit of ['hours', 'days', 'weeks', 'months'] as const) {
      expect(UpdateIssueBodySchema.safeParse({ actual_time: { value: 0.25, unit } }).success, unit).toBe(true);
      expect(UpdateIssueBodySchema.safeParse({ actual_time: { value: 0.2, unit } }).success, unit).toBe(false);
    }
    expect(UpdateIssueBodySchema.safeParse({ actual_time: { value: 1e308, unit: 'hours' } }).success).toBe(false);
  });

  it('due_date: a real calendar date within RANGE.year', async () => {
    const { CreateIssueBodySchema, UpdateIssueBodySchema } = await schemas();
    for (const due_date of ['2026-02-31', '2026-99-99', '0001-01-01', '2101-01-01', '2026-1-1']) {
      expect(UpdateIssueBodySchema.safeParse({ due_date }).success, due_date).toBe(false);
      expect(CreateIssueBodySchema.safeParse({ ...base, frontmatter: { due_date } }).success).toBe(false);
    }
    expect(UpdateIssueBodySchema.safeParse({ due_date: '2028-02-29' }).success).toBe(true);
    expect(UpdateIssueBodySchema.safeParse({ due_date: null }).success).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('GET /api/projects/:id/inbox: ?page and ?per_page', () => {
  async function list(query: string) {
    const { GET } = await import('./route');
    return GET(req(`http://localhost/api/projects/${projectId}/inbox${query}`, 'GET'), { params: Promise.resolve({ id: projectId }) });
  }

  it('whole numbers within RANGE.page and RANGE.perPage, else 400 (each value is a live GitHub call)', async () => {
    for (const query of ['?page=1001', '?page=0', '?page=1.5', '?page=Infinity', '?page=1e3', '?page=%2012', '?per_page=101', '?per_page=0', '?per_page=50.5', '?per_page=abc']) {
      const res = await list(query);
      expect(res.status, query).toBe(400);
      expect((await res.json()).error).toBe('invalid_query');
    }
    expect(h.listIssues).not.toHaveBeenCalled();
    expect((await list('?page=1000&per_page=100')).status).toBe(200);
    expect(h.listIssues).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1000, per_page: 100 }));
    expect((await list('')).status).toBe(200);
    expect(h.listIssues).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, per_page: 30 }));
  });
});

describe('[issueNumber]: a whole number within RANGE.issueNumber', () => {
  it('refuses 1e3, 0x10, padded, fractional, zero and out-of-range values with 400 invalid_issue_number', async () => {
    const { GET } = await import('./[issueNumber]/route');
    h.getIssue.mockResolvedValue({ issue_number: 5, title: 't', frontmatter: {}, body: '' });
    const get = (issueNumber: string) =>
      GET(req(`http://localhost/api/projects/${projectId}/inbox/${issueNumber}`, 'GET'), {
        params: Promise.resolve({ id: projectId, issueNumber }),
      });
    for (const n of ['1e3', '0x10', ' 12 ', '12.0', '0', '-3', '2147483648', '99999999999999999999']) {
      const res = await get(n);
      expect(res.status, n).toBe(400);
      expect((await res.json()).error).toBe('invalid_issue_number');
    }
    expect(h.getIssue).not.toHaveBeenCalled();
    expect((await get('2147483647')).status).toBe(200);
    expect((await get('5')).status).toBe(200);
  });
});

describe('DELETE .../sub-issues?child_issue_id', () => {
  it('digits only, a safe integer (GitHub issue ids are past 2^31)', async () => {
    const { DELETE } = await import('./[issueNumber]/sub-issues/route');
    const del = (child: string) =>
      DELETE(req(`http://localhost/api/projects/${projectId}/inbox/5/sub-issues?child_issue_id=${encodeURIComponent(child)}`, 'DELETE'), {
        params: Promise.resolve({ id: projectId, issueNumber: '5' }),
      });
    for (const child of ['1e21', '0x10', '1.5', '0', '-1', '9007199254740993', ' 7']) {
      expect((await del(child)).status, child).toBe(400);
    }
    expect(h.unlinkSubIssue).not.toHaveBeenCalled();
    expect((await del('2700000123')).status).toBe(204);
    expect(h.unlinkSubIssue).toHaveBeenCalledWith(expect.objectContaining({ child_issue_id: 2700000123 }));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('POST/DELETE .../context-files', () => {
  function attach(path: unknown) {
    return import('./[issueNumber]/context-files/route').then(({ POST }) =>
      POST(req(`http://localhost/api/projects/${projectId}/inbox/5/context-files`, 'POST', { path }), {
        params: Promise.resolve({ id: projectId, issueNumber: '5' }),
      }),
    );
  }
  function issueWith(contextFiles: string[], body = 'Issue text') {
    h.getIssue.mockResolvedValue({ issue_number: 5, frontmatter: { context_files: contextFiles }, body });
  }

  it(`refuses a new path once the issue holds COUNT.contextFiles; re-attaching one it holds is fine`, async () => {
    const full = Array.from({ length: COUNT.contextFiles }, (_, i) => `docs/f${i}.md`);
    issueWith(full.slice(0, -1));
    expect((await attach('docs/new.md')).status).toBe(200);
    expect(h.updateIssue).toHaveBeenCalledTimes(1);

    h.updateIssue.mockClear();
    issueWith(full);
    const over = await attach('docs/one-more.md');
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual({ error: 'invalid_body', detail: 'An issue can have at most 100 context files.' });
    expect(h.updateIssue).not.toHaveBeenCalled();
    expect((await attach('docs/f3.md')).status).toBe(200);
  });

  it('refuses a path that would take the issue body past TEXT.issueBody', async () => {
    issueWith([], 'x'.repeat(TEXT.issueBody - 10));
    const res = await attach('docs/new.md');
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe('Body must be 65,536 characters or fewer.');
    expect(h.updateIssue).not.toHaveBeenCalled();
  });

  it('a path is at most TEXT.contextPath characters of the attach charset, no `..` segment', async () => {
    issueWith([]);
    expect((await attach('p'.repeat(TEXT.contextPath))).status).toBe(200);
    for (const path of ['p'.repeat(TEXT.contextPath + 1), '../x.md', 'docs/../x.md', 'has space.md', '']) {
      expect((await attach(path)).status, path.slice(0, 20)).toBe(400);
    }
  });

  it('DELETE ?path: the same rules as attaching', async () => {
    const { DELETE } = await import('./[issueNumber]/context-files/route');
    issueWith(['docs/a.md']);
    const del = (path: string) =>
      DELETE(req(`http://localhost/api/projects/${projectId}/inbox/5/context-files?path=${encodeURIComponent(path)}`, 'DELETE'), {
        params: Promise.resolve({ id: projectId, issueNumber: '5' }),
      });
    for (const path of ['p'.repeat(TEXT.contextPath + 1), '../x.md', 'evil\u202e.md']) {
      expect((await del(path)).status, path.slice(0, 20)).toBe(400);
    }
    expect(h.updateIssue).not.toHaveBeenCalled();
    expect((await del('docs/a.md')).status).toBe(200);
  });
});
