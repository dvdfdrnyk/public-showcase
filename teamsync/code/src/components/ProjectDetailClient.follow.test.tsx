// @vitest-environment jsdom
/**
 * C4 (v2.0.10): the project page's unfollow says "Unfollowed …" only when the
 * request saved (res.ok). A refused one shows the existing error text, and
 * the demo copy's refusal leaves the message to the demo toast. Heavy
 * children are mocked, as in ProjectDetailClient.tab.test.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ProjectDetailClient from './ProjectDetailClient';
import type { ProjectListItem } from '@/types/project';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/projects/p1',
}));
vi.mock('./timeline/TimelineView', () => ({ default: () => null }));
vi.mock('./inbox/InboxPanel', () => ({ default: () => null }));
vi.mock('./repo/ProjectRepoView', () => ({ ProjectRepoView: () => null }));
vi.mock('./repo/RepoTabContent', () => ({ default: () => null }));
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
  github_repos: [],
  todos: [],
  section_claims: [],
} as unknown as ProjectListItem;

let unfollowAnswer: () => Response = () => new Response('{}', { status: 200 });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/notifications/preferences') && init?.method === 'PATCH') return unfollowAnswer();
      return Response.json({ items: [], total: 0 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  render(
    <ProjectDetailClient
      availableTags={[]}
      currentUserId="u1"
      initialWorkingOnToday={[]}
      initialThreads={[]}
      accounts={[]}
      initialActivity={[]}
      initialProject={project}
      isFollowing
    />,
  );
}

const toastTexts = () => screen.queryAllByTestId('app-toast').map((t) => t.textContent ?? '');

describe('ProjectDetailClient: unfollow toasts (C4)', () => {
  it('a saved unfollow says so and flips the button', async () => {
    unfollowAnswer = () => new Response('{}', { status: 200 });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow project' }));
    await waitFor(() => expect(toastTexts().some((t) => t.includes('Unfollowed Test Project'))).toBe(true));
    expect(screen.getByRole('button', { name: 'Follow project' })).toBeTruthy();
  });

  it('a refused unfollow shows the error and keeps following', async () => {
    unfollowAnswer = () => new Response('{}', { status: 500 });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow project' }));
    await waitFor(() => expect(toastTexts().some((t) => t.includes('Could not unfollow. Please try again.'))).toBe(true));
    expect(toastTexts().some((t) => t.includes('Unfollowed'))).toBe(false);
    expect(screen.getByRole('button', { name: 'Unfollow project' })).toBeTruthy();
  });

  it("the demo copy's refusal shows no app toast", async () => {
    unfollowAnswer = () => new Response('{}', { status: 403, headers: { 'x-demo-blocked': 'github' } });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow project' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/accounts/u1/notifications/preferences', expect.anything()));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(toastTexts()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Unfollow project' })).toBeTruthy();
  });
});
