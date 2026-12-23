// @vitest-environment jsdom
/**
 * The project page's link entry points (v2.0.10 row 8, C2; the build plan's
 * acceptance hook 3):
 *   - `?tab=inbox&issue=N` opens the Inbox tab with that issue open, and the
 *     open issue is kept in the URL;
 *   - `?tab=repo&file=<path>` opens the Repo tab at that file; an issue's
 *     context file does the same, in place;
 *   - each value is checked against its allowlist first (an issue number in
 *     range; a safe path the URL rule takes), and a link on the page to the
 *     page itself is followed.
 * InboxPanel and RepoTabContent are mocked to show the props they get.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react';
import ProjectDetailClient from './ProjectDetailClient';
import type { ProjectListItem } from '@/types/project';
import type { RepoTabData } from './repo/RepoTabContent';

const nav = vi.hoisted(() => ({ search: new URLSearchParams() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => nav.search,
  usePathname: () => '/projects/p1',
}));

vi.mock('./inbox/InboxPanel', () => ({
  default: (props: {
    initialSelectedIssue?: number;
    onOpenRepoFile?: (p: string) => void;
    onSelectedIssueChange?: (n: number | null) => void;
  }) => {
    const React = require('react');
    return React.createElement(
      'div',
      { 'data-testid': 'mock-inbox', 'data-issue': props.initialSelectedIssue ?? '' },
      React.createElement('button', { onClick: () => props.onOpenRepoFile?.('docs/a b.md') }, 'open file'),
      React.createElement('button', { onClick: () => props.onSelectedIssueChange?.(5) }, 'open 5'),
      React.createElement('button', { onClick: () => props.onSelectedIssueChange?.(null) }, 'back'),
    );
  },
}));
vi.mock('./repo/RepoTabContent', () => ({
  default: (props: { openRequest?: { path: string; seq: number } | null }) => {
    const React = require('react');
    return React.createElement('div', {
      'data-testid': 'mock-repo',
      'data-file': props.openRequest?.path ?? '',
      'data-seq': props.openRequest?.seq ?? 0,
    });
  },
}));
vi.mock('./timeline/TimelineView', () => ({ default: () => null }));
vi.mock('./repo/ProjectRepoView', () => ({ ProjectRepoView: () => null }));
vi.mock('./TodoSection', () => ({ default: () => null }));
vi.mock('./ThreadList', () => ({ default: () => null }));
vi.mock('./HeartbeatGraph', () => ({ default: () => null }));
vi.mock('./ProjectModal', () => ({ default: () => null }));
vi.mock('./DeleteProjectModal', () => ({ default: () => null }));
vi.mock('./FollowModal', () => ({ default: () => null }));
vi.mock('./MigrateRepoWizard', () => ({ default: () => null }));

const project = {
  _id: 'p1',
  title: 'Test Project',
  description: '',
  status: 'active',
  tracking_mode: 'manual',
  tags: [],
  paths: [],
  contributors: [],
  created_at: new Date().toISOString(),
  github_repos: [{ owner: 'acme', name: 'widgets', default_branch: 'main' }],
  classification: 'coding',
  todos: [],
  section_claims: [],
} as unknown as ProjectListItem;

const repoData: RepoTabData = { repoStructure: null, repoStructureError: null, repoAccess: null };

function page() {
  return (
    <ProjectDetailClient
      initialProject={project}
      availableTags={[]}
      currentUserId="u1"
      initialWorkingOnToday={[]}
      initialThreads={[]}
      accounts={[]}
      initialActivity={[]}
      currentUserLogin="alice"
      repoDataPromise={Promise.resolve(repoData)}
    />
  );
}

let replaceStateSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  nav.search = new URLSearchParams();
  replaceStateSpy = vi.spyOn(window.history, 'replaceState');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('?tab=inbox&issue=N (acceptance hook 3)', () => {
  it('opens the Inbox tab with that issue open', async () => {
    nav.search = new URLSearchParams('tab=inbox&issue=42');
    render(page());
    expect((await screen.findByTestId('mock-inbox')).dataset.issue).toBe('42');
  });

  it.each(['0', '-3', 'abc', '1e3', '07', '2147483648', ''])('ignores issue=%s (outside the allowlist)', async (raw) => {
    nav.search = new URLSearchParams(`tab=inbox&issue=${raw}`);
    render(page());
    expect((await screen.findByTestId('mock-inbox')).dataset.issue).toBe('');
  });

  it('keeps the open issue in the URL, and drops it on going back to the list', async () => {
    nav.search = new URLSearchParams('tab=inbox');
    render(page());
    fireEvent.click(await screen.findByText('open 5'));
    expect(replaceStateSpy).toHaveBeenLastCalledWith(null, '', '/projects/p1?tab=inbox&issue=5');
    nav.search = new URLSearchParams('tab=inbox&issue=5');
    fireEvent.click(screen.getByText('back'));
    expect(replaceStateSpy).toHaveBeenLastCalledWith(null, '', '/projects/p1?tab=inbox');
  });

  it('leaving the Inbox tab drops ?issue=', async () => {
    nav.search = new URLSearchParams('tab=inbox&issue=42');
    render(page());
    await screen.findByTestId('mock-inbox');
    fireEvent.click(screen.getByRole('tab', { name: /threads/i }));
    expect(replaceStateSpy).toHaveBeenLastCalledWith(null, '', '/projects/p1?tab=threads');
  });
});

describe('?tab=repo&file=<path> (row 8, C2: "Repo tab at that file")', () => {
  it('opens the Repo tab at that file', async () => {
    nav.search = new URLSearchParams('tab=repo&file=docs/a.md');
    render(page());
    const repo = await screen.findByTestId('mock-repo');
    expect(repo.dataset.file).toBe('docs/a.md');
    expect(repo.dataset.seq).toBe('1');
  });

  it.each(['../secret', '/etc/passwd', 'a\\b', 'a<b>.md', 'f'.repeat(257)])('ignores file=%s (outside the allowlist)', async (raw) => {
    nav.search = new URLSearchParams({ tab: 'repo', file: raw });
    render(page());
    expect((await screen.findByTestId('mock-repo')).dataset.file).toBe('');
  });

  it('an issue’s context file opens the Repo tab at the file, in place, and the URL follows', async () => {
    nav.search = new URLSearchParams('tab=inbox&issue=42');
    render(page());
    fireEvent.click(await screen.findByText('open file'));
    const repo = await screen.findByTestId('mock-repo');
    expect(repo.dataset.file).toBe('docs/a b.md');
    expect(replaceStateSpy).toHaveBeenLastCalledWith(null, '', '/projects/p1?tab=repo&file=docs%2Fa+b.md');
  });

  it('a link on the page to this page (the URL changes, the page stays) is followed', async () => {
    nav.search = new URLSearchParams('tab=threads');
    const { rerender } = render(page());
    nav.search = new URLSearchParams('tab=repo&file=docs/b.md');
    await act(async () => rerender(page()));
    const repo = await screen.findByTestId('mock-repo');
    expect(repo.dataset.file).toBe('docs/b.md');
    nav.search = new URLSearchParams('tab=repo&file=docs/c.md');
    await act(async () => rerender(page()));
    expect(screen.getByTestId('mock-repo').dataset.file).toBe('docs/c.md');
    expect(screen.getByTestId('mock-repo').dataset.seq).toBe('2');
  });
});
