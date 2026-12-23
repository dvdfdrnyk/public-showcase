// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import type { ProjectListItem } from '@/types/project';

/**
 * The projects page at phone width (David, 2026-12-20): below md (768px) the
 * grid and the list are one single-column card view, the view selector shows
 * List and Table only and keeps the saved choice, the table is a compact block
 * per project, and the header has its own layout. jsdom applies no media
 * queries: these check the behavior (with matchMedia stubbed) and the classes
 * that split the layouts; the layouts were checked in the browser at 320, 375,
 * 768 and 1280px.
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const setViewPreference = vi.fn(async (_mode: string) => {});
vi.mock('@/lib/actions/view-preference', () => ({ setViewPreference: (mode: string) => setViewPreference(mode) }));
vi.mock('@/components/ProjectModal', () => ({ default: () => null }));
vi.mock('@/components/DeleteProjectModal', () => ({ default: () => null }));

const PROJECT = {
  _id: 'p1',
  slug: 'harbor-mobile-2',
  title: 'Harbor Mobile 2.0',
  description: 'Rebuild of the technician app: offline job lists, photo capture and faster sync.',
  status: 'active',
  tracking_mode: 'hybrid',
  paths: [],
  tags: [{ slug: 'mobile', label: 'mobile' }],
  active_workers: [],
  contributors: [],
  activity_score: 1,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
  sparkline_data: [0, 1, 0, 2, 0, 1, 0],
  sort_tier: 0,
  completion: { completed: 1, total: 2, percent: 50 },
} as unknown as ProjectListItem;

let phone = true;
beforeEach(() => {
  phone = true;
  setViewPreference.mockClear();
  document.cookie = 'project-view-mode=; max-age=0; path=/';
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('max-width: 767.98px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
});
afterEach(() => cleanup());

async function renderPage(initialViewMode: 'grid' | 'table' | 'list') {
  const { default: ProjectsPageClient } = await import('./ProjectsPageClient');
  render(
    <ProjectsPageClient
      initialProjects={[PROJECT]}
      availableTags={[]}
      accounts={[]}
      currentUserId="a1"
      initialViewMode={initialViewMode}
    />,
  );
  const selector = screen.getByTestId('view-mode-selector');
  const button = (name: string) => within(selector).getByRole('button', { name });
  return { selector, button };
}

describe('the projects page at phone width', () => {
  it('shows the grid and the list as one single-column card view', async () => {
    await renderPage('grid');
    const cards = screen.getByTestId('project-cards');
    // One column below md, with the list's spacing; two from md, three from lg, as before.
    expect(cards.className).toContain('grid-cols-1');
    expect(cards.className).toContain('md:grid-cols-2');
    expect(cards.className).toContain('lg:grid-cols-3');
    expect(cards.className).toContain('max-md:gap-3');
    expect(cards.className).not.toContain('sm:grid-cols-2');
    cleanup();
    await renderPage('list');
    expect(screen.getByTestId('project-cards').className).toContain('flex-col gap-3');
  });

  it('offers List and Table there, List lit for either card view', async () => {
    const { button } = await renderPage('grid');
    expect(button('Grid').className).toContain('max-md:hidden');
    expect(button('List').className).toContain('max-md:bg-[#232323]');
    expect(button('List').className).toContain('max-md:flex-1');
    expect(button('Table').className).toContain('max-md:flex-1');
  });

  it('keeps the saved choice: List does nothing while cards already show', async () => {
    const { button } = await renderPage('grid');
    fireEvent.click(button('List'));
    expect(setViewPreference).not.toHaveBeenCalled();
    expect(document.cookie).not.toContain('project-view-mode=list');
    expect(screen.getByTestId('project-cards')).toBeTruthy();
  });

  it('from the table, List brings back the last card view the user picked', async () => {
    const { button } = await renderPage('list');
    fireEvent.click(button('Table'));
    expect(setViewPreference).toHaveBeenLastCalledWith('table');
    fireEvent.click(button('List'));
    expect(setViewPreference).toHaveBeenLastCalledWith('list');
    cleanup();
    setViewPreference.mockClear();
    // (The page restores the view from its cookie on mount; start clean.)
    document.cookie = 'project-view-mode=; max-age=0; path=/';
    // Saved as the table: the card view to come back to is the grid, the default.
    const page = await renderPage('table');
    fireEvent.click(page.button('List'));
    expect(setViewPreference).toHaveBeenLastCalledWith('grid');
  });

  it('on a wide screen the three buttons work as before', async () => {
    phone = false;
    const { button } = await renderPage('grid');
    fireEvent.click(button('List'));
    expect(setViewPreference).toHaveBeenLastCalledWith('list');
    fireEvent.click(button('Grid'));
    expect(setViewPreference).toHaveBeenLastCalledWith('grid');
  });

  it('gives the table a compact block per project: the name across, the tags and activity left out', async () => {
    await renderPage('table');
    const table = screen.getByRole('table');
    expect(table.className).toContain('max-md:block');
    expect(table.querySelector('thead')!.getAttribute('class')).toContain('max-md:hidden');
    const row = table.querySelector('tbody tr')!;
    expect(row.getAttribute('class')).toContain('max-md:grid');
    const cells = [...row.querySelectorAll('td')];
    const [title, tags, , activity, , actions] = cells;
    expect(title.className).toContain('max-md:col-span-2');
    expect(title.className).toContain('max-md:max-w-none');
    expect(tags.className).toContain('max-md:hidden');
    expect(activity.className).toContain('max-md:hidden');
    expect(actions.className).toContain('max-md:col-span-2');
    // The action slots fill the row there: an empty one (no delete for this
    // user) is left out, as in the card footer (David: stretch to fill).
    const slots = [...actions.firstElementChild!.children] as HTMLElement[];
    expect(slots).toHaveLength(4);
    for (const slot of slots) expect(slot.className).toContain('max-md:empty:hidden');
    expect(slots.filter((slot) => slot.childElementCount === 0)).toHaveLength(1);
  });

  it('keeps the title, New Project and the controls each on one line, the selector full width', async () => {
    const { selector } = await renderPage('grid');
    const header = screen.getByRole('heading', { name: 'Projects' }).parentElement!;
    expect(header.className).toContain('max-md:flex-wrap');
    expect(screen.getAllByRole('button', { name: 'New Project' })[0].className).toContain('whitespace-nowrap');
    expect(selector.className).toContain('max-md:w-full');
    expect(screen.getByText('Sort:').parentElement!.className).toContain('whitespace-nowrap');
  });

  it('wraps card descriptions between words, not mid-word', async () => {
    await renderPage('grid');
    const description = screen.getByText(/Rebuild of the technician app/).closest('div')!;
    expect(description.className).not.toContain('break-all');
    expect(description.className).toContain('[overflow-wrap:anywhere]');
  });
});

describe('the project search box', () => {
  it('holds at most TEXT.search (100) characters', async () => {
    await renderPage('grid');
    expect((screen.getByPlaceholderText('Search projects...') as HTMLInputElement).maxLength).toBe(100);
  });
});
