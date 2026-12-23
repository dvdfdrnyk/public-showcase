import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The demo copy's task store answers like GitHub: a title or body over
 * GitHub's own limits (TEXT.issueTitle, TEXT.issueBody) is refused with a 422
 * and nothing is stored, so a demo task can't grow past what a real one could.
 */

const h = vi.hoisted(() => ({
  create: vi.fn(),
  updateOne: vi.fn(),
  /** The copy's accounts, for the disc colors (v2.0.10 row 2c). */
  accounts: [] as Array<{ github_login: string; tag_color: string }>,
  accountsFail: false,
}));

vi.mock('@/lib/demo-base', () => ({
  baseRepo: async (owner: string, name: string) =>
    owner === 'acme' && name === 'docs'
      ? { owner, name, default_branch: 'main', labels: [], captured_at: new Date('2026-12-01T00:00:00Z'), source_url: 'https://github.com/acme/docs' }
      : null,
  baseRepos: async () => [],
  baseIssues: async () => [
    { number: 1, title: 'Seed', body: 'Seed body', state: 'open', state_reason: null, labels: [], assignees: [], user: 'seed', created_at: new Date('2026-11-30T00:00:00Z'), updated_at: new Date('2026-11-30T00:00:00Z'), closed_at: null, html_url: 'https://github.com/acme/docs/issues/1', comments: [], sub_issues: [] },
    { number: 2, title: 'By the visitor', body: '', state: 'open', state_reason: null, labels: [], assignees: ['teamsync-demo-visitor', 'mira-okafor-demo'], user: 'teamsync-demo-visitor', created_at: new Date('2026-11-30T00:00:00Z'), updated_at: new Date('2026-11-30T00:00:00Z'), closed_at: null, html_url: 'https://github.com/acme/docs/issues/2', comments: [], sub_issues: [] },
  ],
  baseFile: async () => null,
  baseFiles: async () => [],
  demoBaseVersion: async () => 'v1',
}));
vi.mock('@/models/RepoChange', () => ({
  default: {
    find: () => ({ lean: async () => [] }),
    create: h.create,
    updateOne: h.updateOne,
  },
}));

vi.mock('@/models/Account', () => ({
  default: {
    find: () => ({
      lean: async () => {
        if (h.accountsFail) throw new Error('refused');
        return h.accounts;
      },
    }),
  },
}));

import { demoIssuesRequest } from './demo-github';
import { TEXT } from './limits';

beforeEach(() => vi.clearAllMocks());

describe('demoIssuesRequest: GitHub\'s title and body limits', () => {
  it('refuses a new task whose title or body is over the limit (422), storing nothing', async () => {
    for (const params of [
      { title: 't'.repeat(TEXT.issueTitle + 1), body: '' },
      { title: 'ok', body: 'b'.repeat(TEXT.issueBody + 1) },
    ]) {
      await expect(demoIssuesRequest('POST /repos/{owner}/{repo}/issues', { owner: 'acme', repo: 'docs', ...params })).rejects.toMatchObject({ status: 422 });
    }
    expect(h.create).not.toHaveBeenCalled();
  });

  it('refuses an edit that takes the body over TEXT.issueBody, and stores one at the limit', async () => {
    const patch = (body: string) =>
      demoIssuesRequest('PATCH /repos/{owner}/{repo}/issues/{issue_number}', { owner: 'acme', repo: 'docs', issue_number: 1, body });
    await expect(patch('b'.repeat(TEXT.issueBody + 1))).rejects.toMatchObject({ status: 422 });
    expect(h.updateOne).not.toHaveBeenCalled();
    await patch('b'.repeat(TEXT.issueBody));
    expect(h.updateOne).toHaveBeenCalledTimes(1);
  });
});

describe('the demo task discs take the copy\'s colors (v2.0.10 row 2c)', () => {
  const disc = (url: string) => decodeURIComponent(url.replace('data:image/svg+xml;utf8,', ''));
  async function issueTwo() {
    const { data } = await demoIssuesRequest('GET /repos/{owner}/{repo}/issues/{issue_number}', { owner: 'acme', repo: 'docs', issue_number: 2 });
    return data as { user: { avatar_url: string }; assignees: Array<{ login: string; avatar_url: string }> };
  }

  it("the visitor's disc is the copy's color; the others keep theirs; initials by contrast", async () => {
    h.accounts = [{ github_login: 'teamsync-demo-visitor', tag_color: '#3EB489' }];
    h.accountsFail = false;
    const issue = await issueTwo();
    expect(disc(issue.user.avatar_url)).toContain('fill="#3EB489"');
    expect(disc(issue.user.avatar_url)).toContain('fill="#121212"');
    const mira = issue.assignees.find((a) => a.login === 'mira-okafor-demo')!;
    expect(disc(mira.avatar_url)).toContain('fill="#F59E0B"');
  });

  it('keeps the fixture color when the copy has none, or the lookup fails, and never puts a non-hex value in the SVG', async () => {
    h.accounts = [{ github_login: 'teamsync-demo-visitor', tag_color: 'red"/><script>' }];
    h.accountsFail = false;
    expect(disc((await issueTwo()).user.avatar_url)).toContain('fill="#A39C8F"');
    h.accountsFail = true;
    expect(disc((await issueTwo()).user.avatar_url)).toContain('fill="#A39C8F"');
  });
});
