// @vitest-environment jsdom
/**
 * Tests for the v2.0.4 additions to ProjectDetailClient:
 *   - parseProjectTab: init-from-?tab= + invalid/absent-param fallback (pure).
 *   - URL persistence: the active tab initializes from ?tab= and a tab switch is
 *     written back via router.replace (shallow, scroll:false).
 *
 * The leaf-only completion metric (E-09) was extracted to `@/lib/completion`
 * (`computeTodoCompletion`) and is now unit-tested there (completion.test.ts) —
 * ProjectDetailClient imports it rather than owning a copy, so those pure-metric
 * cases no longer live here.
 *
 * The heavy child surfaces are mocked (mirrors ProjectDetailClient.timeline.test)
 * so the test stays scoped to ProjectDetailClient's own logic.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ProjectDetailClient, {
  parseProjectTab,
} from './ProjectDetailClient';
import type { ProjectListItem } from '@/types/project';

// Mutable navigation holder (hoisted so the vi.mock factory can close over it).
const nav = vi.hoisted(() => ({
  search: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => nav.search,
  usePathname: () => '/projects/p1',
}));

// TimelineView: marker so we can observe when the TIMELINE tab is active.
vi.mock('./timeline/TimelineView', () => ({
  default: () => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'mock-timeline-view' });
  },
}));

// Other heavy children — render nothing of interest.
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

describe('parseProjectTab', () => {
  it('returns a known tab as-is', () => {
    expect(parseProjectTab('repo')).toBe('repo');
    expect(parseProjectTab('timeline')).toBe('timeline');
    expect(parseProjectTab('changelogs')).toBe('changelogs');
  });
  it('falls back to "tasks" for an unknown value', () => {
    expect(parseProjectTab('bogus')).toBe('tasks');
  });
  it('falls back to "tasks" for null / undefined / empty', () => {
    expect(parseProjectTab(null)).toBe('tasks');
    expect(parseProjectTab(undefined)).toBe('tasks');
    expect(parseProjectTab('')).toBe('tasks');
  });
});

describe('ProjectDetailClient — ?tab= URL persistence (v2.0.4)', () => {
  let replaceStateSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    nav.search = new URLSearchParams();
    replaceStateSpy = vi.spyOn(window.history, 'replaceState');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [], total: 0 }) }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('initializes the active tab from ?tab= (survives refresh / deep-link)', async () => {
    nav.search = new URLSearchParams('tab=timeline');
    render(
      <ProjectDetailClient
        {...baseProps}
        initialProject={makeProject({ github_repos: v2Repo as never })}
        currentUserLogin="alice"
      />,
    );
    expect(await screen.findByTestId('mock-timeline-view')).toBeTruthy();
  });

  it('writes ?tab= to the URL on tab change via a shallow history.replaceState', () => {
    render(
      <ProjectDetailClient
        {...baseProps}
        initialProject={makeProject({ github_repos: v2Repo as never })}
        currentUserLogin="alice"
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /timeline/i }));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/projects/p1?tab=timeline');
  });

  it('drops the ?tab= param when switching back to the default TASKS tab', () => {
    nav.search = new URLSearchParams('tab=timeline');
    render(
      <ProjectDetailClient
        {...baseProps}
        initialProject={makeProject({ github_repos: v2Repo as never })}
        currentUserLogin="alice"
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /tasks/i }));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/projects/p1');
  });
});
