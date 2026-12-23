// @vitest-environment jsdom
/**
 * Focused tests for the Phase 20 (Plan 20-03) TIMELINE tab augment in
 * ProjectDetailClient. NOT a full-page snapshot — only the new TIMELINE branch +
 * the D-PP-20-05 row deep-link are exercised. The heavy child surfaces
 * (TimelineView, InboxPanel, ProjectRepoView, TodoSection, etc.) are mocked so
 * the test stays scoped to ProjectDetailClient's own tab/deep-link logic.
 *
 * Cases:
 *   1. v2 project: clicking the TIMELINE tab renders the (mocked) TimelineView.
 *   2. non-v2 project: the TIMELINE tab shows the "enable Timeline" empty state.
 *   3. Deep-link (D-PP-20-05): a TimelineView onSelectIssue callback switches
 *      activeTab to INBOX and seeds InboxPanel's initialSelectedIssue.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ProjectDetailClient from './ProjectDetailClient';
import type { ProjectListItem } from '@/types/project';

// next/navigation: ProjectDetailClient calls useRouter() + useSearchParams() +
// usePathname() at the top level (the latter two drive the ?tab= persistence).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/projects/p1',
}));

// --- Mock the heavy child surfaces so we only test tab/deep-link wiring. ---

// TimelineView: render a marker + a button that fires onSelectIssue(123).
vi.mock('./timeline/TimelineView', () => ({
  default: (props: { onSelectIssue: (n: number) => void }) => {
    const React = require('react');
    return React.createElement(
      'div',
      { 'data-testid': 'mock-timeline-view' },
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'timeline-row',
          onClick: () => props.onSelectIssue(123),
        },
        'select row 123',
      ),
    );
  },
}));

// InboxPanel: surface the initialSelectedIssue prop so the deep-link is observable.
vi.mock('./inbox/InboxPanel', () => ({
  default: (props: { initialSelectedIssue?: number }) => {
    const React = require('react');
    return React.createElement(
      'div',
      { 'data-testid': 'mock-inbox-panel' },
      `inbox initialSelectedIssue=${props.initialSelectedIssue ?? 'none'}`,
    );
  },
}));

// Other heavy children — render nothing of interest.
vi.mock('./repo/ProjectRepoView', () => ({ ProjectRepoView: () => null }));
vi.mock('./TodoSection', () => ({ default: () => null }));
vi.mock('./ThreadList', () => ({ default: () => null }));
vi.mock('./HeartbeatGraph', () => ({ default: () => null }));
vi.mock('./ProjectModal', () => ({ default: () => null }));
vi.mock('./DeleteProjectModal', () => ({ default: () => null }));
vi.mock('./FollowModal', () => ({ default: () => null }));
vi.mock('./MigrateRepoWizard', () => ({ default: () => null }));

function makeProject(overrides: Partial<ProjectListItem> = {}): ProjectListItem {
  return {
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
    ...overrides,
  } as unknown as ProjectListItem;
}

const v2Repo = [{ owner: 'acme', name: 'widgets', default_branch: 'main' }];

const baseProps = {
  availableTags: [],
  currentUserId: 'u1',
  initialWorkingOnToday: [],
  initialThreads: [],
  accounts: [],
  initialActivity: [],
};

describe('ProjectDetailClient — TIMELINE tab (Plan 20-03)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [], total: 0 }) }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // NOTE (perf, 2026-07-02): TimelineView/InboxPanel are now `next/dynamic`
  // chunks — they mount a microtask after tab activation, so these assertions
  // use the async `findBy*` queries instead of the sync `getBy*` ones.
  it('v2 project: TIMELINE tab renders TimelineView', async () => {
    render(
      <ProjectDetailClient
        {...baseProps}
        initialProject={makeProject({ github_repos: v2Repo as never })}
        currentUserLogin="alice"
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /timeline/i }));
    expect(await screen.findByTestId('mock-timeline-view')).toBeTruthy();
  });

  it('non-v2 project: TIMELINE tab shows enable-Timeline empty state', async () => {
    render(
      <ProjectDetailClient
        {...baseProps}
        initialProject={makeProject({ github_repos: [] as never })}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /timeline/i }));
    expect(await screen.findByText(/Link a GitHub repo to enable Timeline/i)).toBeTruthy();
  });

  it('deep-link: selecting a timeline row switches to INBOX + seeds initialSelectedIssue', async () => {
    render(
      <ProjectDetailClient
        {...baseProps}
        initialProject={makeProject({ github_repos: v2Repo as never })}
        currentUserLogin="alice"
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /timeline/i }));
    fireEvent.click(await screen.findByTestId('timeline-row'));
    // The InboxPanel should now be mounted (active tab switched) with the
    // selected issue threaded through as initialSelectedIssue.
    const panel = await screen.findByTestId('mock-inbox-panel');
    expect(panel.textContent).toContain('initialSelectedIssue=123');
  });
});
