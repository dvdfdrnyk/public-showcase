// @vitest-environment jsdom
/**
 * Focused tests for ProjectCard's split destructive actions (card + list view
 * modes on /projects both render ProjectCard). NOT a full card snapshot —
 * only the ArchiveIconButton / DeleteIconButton wiring: both icon-only
 * buttons carry accessible names, and each routes to its own handler so the
 * two-mode confirm (DeleteProjectModal mode='archive' | 'delete') opens with
 * the user's up-front choice.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ProjectCard from './ProjectCard';
import type { ProjectListItem } from '@/types/project';

const project = {
  _id: 'p1',
  title: 'Fixture Project',
  description: '',
  status: 'active',
  tracking_mode: 'manual',
  sort_tier: 1,
  tags: [],
  paths: [],
  contributors: [],
  created_at: new Date().toISOString(),
  github_repos: [],
} as unknown as ProjectListItem;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ProjectCard — archive/delete icon pair', () => {
  it('renders both icon buttons with accessible names and routes each click to its own handler', () => {
    const onArchive = vi.fn();
    const onDelete = vi.fn();
    render(<ProjectCard project={project} onArchive={onArchive} onDelete={onDelete} />);

    const archiveBtn = screen.getByRole('button', { name: 'Archive project' });
    const deleteBtn = screen.getByRole('button', { name: 'Delete project permanently' });
    // Tooltips mirror the aria-labels
    expect(archiveBtn.getAttribute('title')).toBe('Archive project');
    expect(deleteBtn.getAttribute('title')).toBe('Delete project permanently');

    fireEvent.click(archiveBtn);
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('omits the icon buttons when no handlers are wired', () => {
    render(<ProjectCard project={project} />);
    expect(screen.queryByRole('button', { name: 'Archive project' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete project permanently' })).toBeNull();
  });
});

describe('ProjectCard — completion bar (E-14)', () => {
  it('renders the completion bar with the percent from the server rollup counts', () => {
    render(
      <ProjectCard
        project={
          { ...project, completion: { completed: 3, total: 4, percent: 75 } } as unknown as ProjectListItem
        }
      />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Project completion: 75%' });
    expect(bar.getAttribute('aria-valuenow')).toBe('75');
    // done/total · percent label mirrors the detail-header bar
    expect(screen.getByText('3/4 · 75%')).toBeTruthy();
    // fill width is driven by the percent
    const fill = bar.querySelector('div[style]') as HTMLElement | null;
    expect(fill?.style.width).toBe('75%');
    // E-14 (v2.0.6): fill stays NEUTRAL below 100% (not green)
    expect(fill?.className).toContain('bg-[#A39C8F]/50');
    expect(fill?.className).not.toContain('bg-[#4ade80]');
  });

  it('turns the fill green only at 100% completion (E-14, v2.0.6)', () => {
    render(
      <ProjectCard
        project={
          { ...project, completion: { completed: 4, total: 4, percent: 100 } } as unknown as ProjectListItem
        }
      />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Project completion: 100%' });
    const fill = bar.querySelector('div[style]') as HTMLElement | null;
    expect(fill?.style.width).toBe('100%');
    // green at 100, and the neutral token is gone
    expect(fill?.className).toContain('bg-[#4ade80]');
    expect(fill?.className).not.toContain('bg-[#A39C8F]/50');
  });

  it('renders purely from the server completion counts and ignores any stray todos (lean payload, no client fallback)', () => {
    // E-14 lean-payload follow-up: BOTH the SSR list and the 30s poll now attach
    // `completion`, and the list no longer ships `todos`. The card must read the
    // server counts only — a stray `todos` array (which would compute 2/3 · 67%
    // under the removed fallback) must NOT influence the bar.
    const todos = [
      { completed: true, subtodos: [], children: [] },
      { completed: false, subtodos: [{ completed: true }, { completed: false }], children: [] },
    ];
    render(
      <ProjectCard
        project={
          { ...project, completion: { completed: 1, total: 5, percent: 20 }, todos } as unknown as ProjectListItem
        }
      />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Project completion: 20%' });
    expect(bar.getAttribute('aria-valuenow')).toBe('20');
    expect(screen.getByText('1/5 · 20%')).toBeTruthy();
  });

  it('does NOT compute a bar from todos when the server completion is absent (fallback removed)', () => {
    // Regression guard for the follow-up: with the compute-from-todos fallback
    // gone, a project carrying only `todos` (never happens on the lean payload)
    // shows no bar — the bar is driven exclusively by `completion`.
    const todos = [{ completed: true, subtodos: [], children: [] }];
    render(<ProjectCard project={{ ...project, todos } as unknown as ProjectListItem} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('hides the completion bar when the project has no completable tasks', () => {
    // base fixture has no `completion` → no bar
    render(<ProjectCard project={project} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('ProjectCard — slug-preferred link (v2.0.4)', () => {
  it('links to the project by slug when a slug is present', () => {
    render(<ProjectCard project={{ ...project, slug: '23-street' } as unknown as ProjectListItem} />);
    expect(
      screen.getByRole('link', { name: /Fixture Project/i }).getAttribute('href'),
    ).toBe('/projects/23-street');
  });

  it('falls back to _id in the link when no slug is present', () => {
    render(<ProjectCard project={project} />);
    expect(
      screen.getByRole('link', { name: /Fixture Project/i }).getAttribute('href'),
    ).toBe('/projects/p1');
  });
});

describe('ProjectCard — the follow and unfollow toasts (C4, v2.0.10)', () => {
  function stubFetch(answer: () => Response) {
    const fetchMock = vi.fn(async () => answer());
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('an unfollow that saved shows "Unfollowed …" through the page toast and refreshes', async () => {
    const fetchMock = stubFetch(() => new Response('{}', { status: 200 }));
    const onShowToast = vi.fn();
    const onFollowChange = vi.fn();
    render(<ProjectCard project={project} currentUserId="u1" isFollowing onShowToast={onShowToast} onFollowChange={onFollowChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow project' }));
    await waitFor(() => expect(onShowToast).toHaveBeenCalledWith('Unfollowed Fixture Project'));
    expect(onFollowChange).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/accounts/u1/notifications/preferences', expect.objectContaining({ method: 'PATCH' }));
  });

  it('a refused unfollow never says it worked: the error toast, no refresh', async () => {
    stubFetch(() => new Response('{}', { status: 500 }));
    const onShowToast = vi.fn();
    const onFollowChange = vi.fn();
    render(<ProjectCard project={project} currentUserId="u1" isFollowing onShowToast={onShowToast} onFollowChange={onFollowChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow project' }));
    await waitFor(() => expect(onShowToast).toHaveBeenCalledWith('Could not unfollow. Please try again.'));
    expect(onShowToast).not.toHaveBeenCalledWith('Unfollowed Fixture Project');
    expect(onFollowChange).not.toHaveBeenCalled();
  });

  it("the demo copy's refusal leaves the message to the demo toast", async () => {
    const fetchMock = stubFetch(() => new Response('{}', { status: 403, headers: { 'x-demo-blocked': 'github' } }));
    const onShowToast = vi.fn();
    render(<ProjectCard project={project} currentUserId="u1" isFollowing onShowToast={onShowToast} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow project' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onShowToast).not.toHaveBeenCalled();
  });

  it('a follow saved in the modal shows "Following …"; a failed one shows none', async () => {
    let status = 500;
    stubFetch(() => new Response('{}', { status }));
    const onShowToast = vi.fn();
    render(<ProjectCard project={project} currentUserId="u1" onShowToast={onShowToast} />);
    fireEvent.click(screen.getByRole('button', { name: 'Follow project' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Follow' }).hasAttribute('disabled')).toBe(false));
    expect(onShowToast).not.toHaveBeenCalled();

    status = 200;
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }));
    await waitFor(() => expect(onShowToast).toHaveBeenCalledWith('Following Fixture Project'));
  });
});

describe('ProjectCard — the badges start settled (row 7, v2.0.10)', () => {
  it('no easing on the first draw; a TODAY change eases them', () => {
    const { rerender } = render(<ProjectCard project={project} isWorkingOnToday />);
    expect(screen.getByTestId('today-badge').style.transition).toBe('');
    expect(screen.getByTestId('new-badge').style.transition).toBe('');
    rerender(<ProjectCard project={project} isWorkingOnToday={false} />);
    expect(screen.getByTestId('today-badge').style.transition).toContain('max-width var(--motion-base)');
    expect(screen.getByTestId('new-badge').style.transition).toContain('max-width var(--motion-base)');
  });
});
