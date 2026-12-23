// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, cleanup, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { AccountListItem, ProjectListItem } from '@/types/project';
import { Mask, RouteGhost, RouteSkeleton, SkeletonBody } from './Skeleton';
import { DigestSkeleton, MemorySkeleton, ModuleSkeleton, SettingsSkeleton } from './PageSkeletons';
import ProjectsSkeleton, { PROJECTS_SKELETON_CARDS, PROJECTS_SKELETON_ROWS } from '@/components/projects/ProjectsSkeleton';
import TeamSkeleton from '@/components/team/TeamSkeleton';
import InboxSkeleton, { IssueGroupsSkeleton, NotificationCardsSkeleton } from '@/components/inbox/InboxSkeleton';
import ProjectDetailSkeleton, { TabPanelSkeleton } from '@/components/project/ProjectDetailSkeleton';
import { PROJECT_TABS } from '@/components/project/detail-pieces';
import { SKELETON_FIT_SCRIPT, SK_FIT_ATTR, SK_FIT_STYLE_ID } from '@/lib/skeleton';

/**
 * Row 10's skeletons (v2.0.10 batch 6): "built from each page's own layout,
 * with the text masked" (V3: data masked, static labels readable), and the
 * release check's hooks: each skeleton root's data-testid ends in
 * "skeleton", and each skeleton block and its content share a data-skel key.
 *
 * jsdom has no layout, so the pairing is checked by class: a block and the
 * content it stands for, and every box around them up to the page, carry
 * the same classes. Positions were measured in the browser (320–1200 px).
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/actions/view-preference', () => ({ setViewPreference: vi.fn(async () => {}) }));
vi.mock('@/components/ProjectModal', () => ({ default: () => null }));
vi.mock('@/components/DeleteProjectModal', () => ({ default: () => null }));
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

afterEach(() => cleanup());

// The pages' modules load once, up front, so a busy machine's cold import
// isn't charged to the first test's 5 s.
beforeAll(async () => {
  await import('@/components/ProjectsPageClient');
  await import('@/components/TeamPage');
}, 60_000);

const ROOTS: Array<[string, ReactElement]> = [
  ['projects-skeleton', <ProjectsSkeleton key="p" />],
  ['team-skeleton', <TeamSkeleton key="t" />],
  ['inbox-skeleton', <InboxSkeleton key="i" />],
  ['project-skeleton', <ProjectDetailSkeleton key="d" />],
  ['digest-skeleton', <DigestSkeleton key="g" />],
  ['settings-skeleton', <SettingsSkeleton key="s" />],
  ['memory-skeleton', <MemorySkeleton key="m" />],
  ['module-skeleton', <ModuleSkeleton key="o" />],
];

describe('every skeleton root', () => {
  it.each(ROOTS)('%s: a test id ending in "skeleton", hidden from assistive tech, inert, fading in (B6b)', (id, el) => {
    const { getByTestId } = render(el);
    const root = getByTestId(id);
    expect(id.endsWith('skeleton')).toBe(true);
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.hasAttribute('inert')).toBe(true);
    expect(root.classList.contains('sk-root')).toBe(true);
  });

  it('the ghost copy and a skeleton drawn under it do not fade in; the ghost is not a "…skeleton" id', () => {
    const { getByTestId } = render(<ProjectsSkeleton variant="ghost" />);
    expect(getByTestId('projects-skeleton-ghost').classList.contains('sk-root')).toBe(false);
    cleanup();
    const under = render(
      <SkeletonBody testId="x-skeleton" variant="under">
        <span />
      </SkeletonBody>,
    );
    expect(under.getByTestId('x-skeleton').classList.contains('sk-root')).toBe(false);
  });

  it('masks data with a shimmer bar that keeps the placeholder’s size', () => {
    const { container } = render(<Mask className="text-xs">Placeholder</Mask>);
    const mask = container.firstElementChild!;
    expect(mask.className).toBe('sk-mask text-xs');
    expect(mask.textContent).toBe('Placeholder');
  });
});

describe('the route skeleton and its ghost', () => {
  it('a loading.tsx marks the skeleton as drawn: an inline script after it, and a client marker', () => {
    const { container } = render(
      <RouteSkeleton route="projects">
        <ProjectsSkeleton />
      </RouteSkeleton>,
    );
    const wrapper = container.querySelector('[data-sk-route="projects"]')!;
    const script = wrapper.nextElementSibling!;
    expect(script.tagName).toBe('SCRIPT');
    expect(script.textContent).toContain('data-sk-shown');
    expect(script.textContent).toContain('"projects"');
  });

  it('the page draws the ghost over its content, hidden unless the route’s skeleton was drawn (globals.css)', () => {
    const { container, getByText } = render(
      <RouteGhost route="team" skeleton={<TeamSkeleton variant="ghost" />}>
        <p>content</p>
      </RouteGhost>,
    );
    const ghost = container.querySelector('.sk-ghost')!;
    expect(ghost.getAttribute('data-sk-ghost')).toBe('team');
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.hasAttribute('inert')).toBe(true);
    expect(ghost.parentElement!.className).toBe('relative');
    expect(getByText('content').parentElement).toBe(ghost.parentElement);
  });
});

/** The element and the classes of every box around it, up to (not including) `stop`. */
function classChain(el: Element, stop: Element): string[] {
  const chain: string[] = [];
  for (let node: Element | null = el; node && node !== stop; node = node.parentElement) {
    chain.push(node.getAttribute('class') ?? '');
  }
  return chain;
}

/** The skeleton's and the page's elements with this data-skel key. */
function pair(skeletonRoot: Element, contentRoot: Element, key: string) {
  const sk = skeletonRoot.querySelector(`[data-skel="${key}"]`);
  const content = [...contentRoot.querySelectorAll(`[data-skel="${key}"]`)].find((e) => !e.closest('[data-skeleton]'));
  expect(sk, `skeleton block ${key}`).not.toBeNull();
  expect(content, `content block ${key}`).toBeTruthy();
  return { sk: sk!, content: content! };
}

const PROJECT = {
  _id: 'p1',
  slug: 'harbor-mobile-2',
  title: 'Harbor Mobile 2.0',
  description: 'Rebuild of the technician app.',
  status: 'active',
  tracking_mode: 'manual',
  paths: [],
  tags: [{ slug: 'mobile', label: 'mobile' }],
  active_workers: [],
  contributors: [],
  activity_score: 1,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
  sparkline_data: [0, 1, 0, 2, 0, 1, 0],
  sort_tier: 1,
  completion: { completed: 1, total: 2, percent: 50 },
} as unknown as ProjectListItem;

async function renderProjects(mode: 'grid' | 'list' | 'table') {
  const { default: ProjectsPageClient } = await import('@/components/ProjectsPageClient');
  const page = render(
    <ProjectsPageClient
      initialProjects={[PROJECT, { ...PROJECT, _id: 'p2', slug: 'p2', title: 'Second', description: '' }]}
      availableTags={[]}
      accounts={[]}
      currentUserId="a1"
      initialViewMode={mode}
    />,
  );
  const skeleton = render(<ProjectsSkeleton />);
  return { page: page.container, skeleton: skeleton.getByTestId('projects-skeleton') };
}

describe('the Projects skeleton is the page’s own layout', () => {
  it('draws all three views, each in its .sk-view-* box (the head script picks one), with enough to fill the screen', async () => {
    const { skeleton } = await renderProjects('grid');
    const grid = skeleton.querySelector('.sk-view-grid')!;
    const list = skeleton.querySelector('.sk-view-list')!;
    const table = skeleton.querySelector('.sk-view-table')!;
    expect(grid.querySelectorAll('[data-skel^="card-"][data-skel$="-title"]')).toHaveLength(PROJECTS_SKELETON_CARDS);
    expect(list.querySelectorAll('[data-skel^="card-"][data-skel$="-title"]')).toHaveLength(PROJECTS_SKELETON_CARDS);
    expect(table.querySelectorAll('tbody tr')).toHaveLength(PROJECTS_SKELETON_ROWS);
    expect(PROJECTS_SKELETON_CARDS % 6).toBe(0); // fills 1, 2 and 3 columns evenly
  });

  it.each(['grid', 'list'] as const)('%s: the header, search, sort row and cards carry the page’s classes', async (mode) => {
    const { page, skeleton } = await renderProjects(mode);
    const view = skeleton.querySelector(`.sk-view-${mode}`)!;
    for (const key of [
      'projects-title',
      'new-project-button',
      'view-mode-selector',
      'projects-search',
      'projects-sort',
      'projects-window',
    ]) {
      const { sk, content } = pair(skeleton, page, key);
      expect(classChain(sk, skeleton).slice(0, -1), key).toEqual(classChain(content, page).slice(0, -1));
    }
    for (const key of ['card-0', 'card-0-title', 'card-0-description', 'card-1-description']) {
      const { sk, content } = pair(view, page, key);
      // Up to the card grid or list (the skeleton's view box and the page's
      // animated card wrappers sit above it).
      const skCard = sk.closest('[data-skel^="card-"]:not([data-skel*="-t"]):not([data-skel*="-d"])')!;
      const contentCard = content.closest('[data-skel^="card-"]:not([data-skel*="-t"]):not([data-skel*="-d"])')!;
      expect(classChain(sk, skCard.parentElement!), key).toEqual(classChain(content, contentCard.parentElement!));
      expect(skCard.parentElement!.parentElement!.className).toBe(contentCard.parentElement!.parentElement!.className);
    }
  });

  it('table: the table, its head and its rows carry the page’s classes', async () => {
    const { page, skeleton } = await renderProjects('table');
    const { sk, content } = pair(skeleton, page, 'projects-table');
    expect(sk.className).toBe(content.className);
    expect(sk.querySelector('thead')!.outerHTML).toBe(content.querySelector('thead')!.outerHTML);
    const skRow = pair(sk, content, 'row-0');
    expect(skRow.sk.className).toBe(skRow.content.className);
    const cells = (row: Element) => [...row.children].map((td) => td.className);
    expect(cells(skRow.sk)).toEqual(cells(skRow.content));
  });

  it('every card reserves two lines for its description, clamped (V4), with the release check’s hook', async () => {
    const { page, skeleton } = await renderProjects('grid');
    const descriptions = within(page).getAllByTestId('card-description');
    expect(descriptions).toHaveLength(2); // the second project has none, and still reserves them
    for (const el of [...descriptions, skeleton.querySelector('[data-skel="card-0-description"]')!]) {
      expect(el.className).toContain('line-clamp-2');
      expect(el.className).toContain('min-h-8');
    }
  });

  it('masks data and leaves the static labels readable (V3)', async () => {
    const { skeleton } = await renderProjects('grid');
    const s = within(skeleton);
    for (const label of ['New Project', 'Grid', 'Table', 'List', 'Sort:', 'Activity', '7d']) {
      expect(s.getAllByText(label)[0].closest('.sk-mask'), label).toBeNull();
    }
    expect(s.getAllByText('Completion')[0].closest('.sk-mask')).toBeNull();
    expect(s.getAllByText('Edit')[0].closest('.sk-mask')).toBeNull();
    const title = skeleton.querySelector('[data-skel="card-0-title"]')!;
    expect(title.querySelector('.sk-mask')).not.toBeNull();
    expect(skeleton.querySelector('[data-skel="card-0-description"] .sk-mask')).not.toBeNull();
  });

  it('the header wraps by width, never by font: below 480 px New Project and the selector share the second line', async () => {
    const { page } = await renderProjects('grid');
    const header = within(page).getByTestId('projects-header');
    const group = within(page).getByTestId('new-project-button').parentElement!;
    expect(header.className).toContain('max-md:flex-wrap');
    // The rules are in globals.css (globals-css.loading.test.ts checks them).
    expect(group.className).toBe('projects-header-actions');
    expect(within(page).getByTestId('view-mode-selector').className).toContain('projects-view-selector');
  });
});

describe('the Team skeleton is the page’s own layout', () => {
  it('pairs the title, the Settings link and the member cards', async () => {
    const { default: TeamPage } = await import('@/components/TeamPage');
    const me = { _id: 'a1', name: 'Ada Lovelace', working_on_today: [], tag_color: '#3B82F6' } as unknown as AccountListItem;
    const other = { _id: 'a2', name: 'Grace Hopper', working_on_today: ['p1'] } as unknown as AccountListItem;
    const page = render(<TeamPage accounts={[other, me]} projects={[PROJECT]} currentUserId="a1" />).container;
    const skeleton = render(<TeamSkeleton />).getByTestId('team-skeleton');
    for (const key of ['team-title', 'team-settings-link', 'member-0', 'member-1']) {
      const { sk, content } = pair(skeleton, page, key);
      expect(classChain(sk, skeleton).slice(0, -1), key).toEqual(classChain(content, page).slice(0, -1));
    }
    // The current user's card comes first, with its ring, as on the page.
    expect(skeleton.querySelector('[data-skel="member-0"]')!.className).toContain('ring-2');
  });
});

describe('the project page skeleton: the Tasks tab pairs with TodoSection', () => {
  it('TodoSection carries the tasks and task-N keys; a group row and a task row keep the same right end', async () => {
    const { default: TodoSection } = await import('@/components/TodoSection');
    const at = '2026-12-01T00:00:00.000Z';
    const sub = { _id: 's1', text: 'Step', completed: false, completed_at: null, created_at: at };
    // The demo's shape: a group of groups, then a task, on a page with claims.
    const todos = [
      { _id: 't1', text: 'Offline job list', completed: false, completed_at: null, created_at: at, subtodos: [], children: [{ _id: 'c1', text: 'Cache', subtodos: [sub] }] },
      { _id: 't2', text: 'Revisit dark mode after launch', completed: false, completed_at: null, created_at: at, subtodos: [] },
    ];
    const claimContext = { currentUserId: 'a1', accounts: [], claims: [], onClaim: vi.fn(), onUnclaim: vi.fn(), onClaimSingle: vi.fn() };
    const page = render(<TodoSection projectId="p1" initialTodos={todos} claimContext={claimContext} />).container;
    expect(page.querySelector('[data-skel="tasks"]')).not.toBeNull();
    const group = page.querySelector('[data-skel="task-0"]')!;
    const task = page.querySelector('[data-skel="task-1"]')!;
    expect(page.querySelector('[data-skel="task-2"]')).toBeNull();

    const skeleton = render(<ProjectDetailSkeleton tab="tasks" />).getByTestId('project-skeleton');
    const skGroup = skeleton.querySelector('[data-skel="task-0"]')!;
    const skTask = skeleton.querySelector('[data-skel="task-5"]')!;
    // The right end: the claim button's place, then the hover actions, 24 px each.
    const slots = (row: Element) => row.firstElementChild!.lastElementChild!.querySelectorAll('.w-6.h-6').length;
    expect(slots(skGroup)).toBe(slots(group));
    expect(slots(skTask)).toBe(slots(task));
    // A group has no checkbox; a task has one.
    expect(skGroup.querySelector('.w-5.h-5')).toBeNull();
    expect(skTask.querySelector('.w-5.h-5')).not.toBeNull();
  });
});

describe('the project page skeleton', () => {
  it.each(PROJECT_TABS)('draws the %s tab open, with its own shape', (tab) => {
    const { getByTestId } = render(<ProjectDetailSkeleton tab={tab} />);
    const root = getByTestId('project-skeleton');
    const lit = [...root.querySelectorAll('[role="tablist"], .flex.border-b button')].find(
      (b) => (b as HTMLElement).style.borderBottom.includes('rgb(239, 236, 231)'),
    ) as HTMLElement;
    expect(lit.textContent).toBe(tab.toUpperCase());
    for (const key of ['project-back', 'project-title', 'project-meta', 'project-actions', 'project-heartbeat', 'project-tabs']) {
      expect(root.querySelector(`[data-skel="${key}"]`), key).not.toBeNull();
    }
    expect(root.querySelector('[data-skel="project-title"] .sk-mask')).not.toBeNull();
    cleanup();
    const panel = render(<TabPanelSkeleton tab={tab} />).getByTestId(`project-${tab}-skeleton`);
    expect(panel.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('D2 (v2.0.11): skeleton items past the fold are not drawn', () => {
  const keys = (root: ParentNode) => Array.from(root.querySelectorAll(`[${SK_FIT_ATTR}]`)).map((el) => el.getAttribute(SK_FIT_ATTR));

  it.each(ROOTS)('%s: the fit runs where it is parsed (an inline script) and when it mounts (before paint)', (id, el) => {
    const { getByTestId } = render(el);
    const scripts = Array.from(getByTestId(id).querySelectorAll('script')).map((s) => s.textContent);
    expect(scripts).toContain(SKELETON_FIT_SCRIPT);
    // The mount's run left its <style> in <head>.
    expect(document.getElementById(SK_FIT_STYLE_ID)?.parentElement).toBe(document.head);
  });

  it('Projects: every grid card, list card and table row has its own key', () => {
    const { container } = render(<ProjectsSkeleton />);
    const all = keys(container);
    const cards = Array.from({ length: PROJECTS_SKELETON_CARDS }, (_, i) => i);
    const rows = Array.from({ length: PROJECTS_SKELETON_ROWS }, (_, i) => i);
    expect(all).toEqual([
      ...cards.map((i) => `projects-grid-${i}`),
      ...cards.map((i) => `projects-list-${i}`),
      ...rows.map((i) => `projects-row-${i}`),
    ]);
    expect(container.querySelector('[data-skel="row-0"]')!.getAttribute(SK_FIT_ATTR)).toBe('projects-row-0');
  });

  it('Team: each member card', () => {
    const { container } = render(<TeamSkeleton />);
    expect(keys(container)).toEqual(Array.from({ length: 8 }, (_, i) => `team-member-${i}`));
  });

  it('Inbox: each repo group and issue, then the notifications header and cards, in page order', () => {
    const { container } = render(<InboxSkeleton />);
    const all = keys(container);
    expect(all.filter((k) => k!.startsWith('inbox-issue-'))).toHaveLength(9);
    expect(all.filter((k) => k!.startsWith('inbox-group-'))).toHaveLength(5);
    expect(all.indexOf('inbox-notifications-tabs')).toBeGreaterThan(all.indexOf('inbox-issue-4-1'));
    expect(all.filter((k) => k!.startsWith('inbox-notification-'))).toHaveLength(6);
  });

  it('Inbox: the page’s own loading states have their own keys, so they never override the route skeleton’s', () => {
    const { container } = render(
      <>
        <IssueGroupsSkeleton />
        <NotificationCardsSkeleton />
        <NotificationCardsSkeleton context="panel" />
      </>,
    );
    const all = keys(container);
    expect(all.length).toBe(9 + 5 + 6);
    expect(all.every((k) => k!.startsWith('inbox-page-'))).toBe(true);
  });

  it('the project page: each task, and the new-task card after them', () => {
    const { container } = render(<ProjectDetailSkeleton />);
    expect(keys(container)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `project-task-${i}`).concat('project-task-add'));
  });
});
