// @vitest-environment jsdom
/**
 * The cross-project inbox cards (v2.0.10 row 8): "they should instead lead to
 * the TeamSync equivalent if possible, resorting to a GitHub link if its the
 * only option". A card opens the issue in TeamSync, in this tab (the project's
 * Inbox tab with that issue open), once the lazy check after the page has drawn
 * finds the project; every repo on the page goes into one lookup. In the demo
 * copy a card never points at GitHub. `inbox-card` is the release check's hook.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react';
import { REPO_LOOKUP_URL, resetLinkChecksForTests } from '@/components/links/link-checks';
import { DEMO_TOAST_EVENT } from '@/components/demo/demo-client';
import { DEMO_LINK_TOAST } from '@/lib/demo';

vi.mock('@/hooks/useMyInbox', () => ({ useMyInbox: vi.fn() }));

import { useMyInbox } from '@/hooks/useMyInbox';
import CrossProjectInbox from './CrossProjectInbox';

const mockedUseMyInbox = useMyInbox as unknown as ReturnType<typeof vi.fn>;
const ID = '0123456789abcdef01234567';

function issue(owner: string, repo: string, n: number, title: string) {
  return {
    id: n,
    title,
    html_url: `https://github.com/${owner}/${repo}/issues/${n}`,
    repository_url: `https://api.github.com/repos/${owner}/${repo}`,
    updated_at: '2026-12-20T12:00:00Z',
    labels: [],
  };
}

let paints: Array<() => void> = [];
let idles: Array<() => void> = [];
let fetchMock: ReturnType<typeof vi.fn>;
let toasts: string[] = [];
const onToast = (e: Event) => toasts.push((e as CustomEvent<string>).detail);
const settle = () => new Promise((r) => setTimeout(r, 0));

async function drawAndIdle() {
  await act(async () => {
    for (let i = 0; i < 2; i++) {
      const p = paints;
      paints = [];
      p.forEach((f) => f());
      await settle();
      const q = idles;
      idles = [];
      q.forEach((f) => f());
      await settle();
    }
  });
}

function show(items: ReturnType<typeof issue>[]) {
  mockedUseMyInbox.mockReturnValue({
    data: { items, total_count: items.length, truncated: false, source: 'fresh' },
    loading: false,
    error: null,
    refresh: vi.fn(),
  });
}

beforeEach(() => {
  paints = [];
  idles = [];
  toasts = [];
  resetLinkChecksForTests({ afterPaint: (f) => paints.push(f), whenIdle: (f) => idles.push(f) });
  fetchMock = vi.fn((url: string) => {
    const u = new URL(url, 'http://localhost');
    const answer = u.searchParams
      .getAll('repo')
      .map((r) => (r.toLowerCase().endsWith('/web') ? { ref: 'web-app', id: ID, default_branch: 'main' } : null));
    return Promise.resolve({ ok: true, json: async () => ({ projects: answer }) });
  });
  vi.stubGlobal('fetch', fetchMock);
  window.addEventListener(DEMO_TOAST_EVENT, onToast);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.removeEventListener(DEMO_TOAST_EVENT, onToast);
  delete document.documentElement.dataset.demo;
  resetLinkChecksForTests();
});

describe('cross-project inbox cards (row 8)', () => {
  it('open the issue in TeamSync, in this tab, once the check after the paint finds its project', async () => {
    show([issue('acme', 'web', 4, 'In a project'), issue('acme', 'other', 9, 'No project')]);
    render(<CrossProjectInbox />);
    const card = () => screen.getByText('In a project').closest('[data-testid="inbox-card"]')!;
    // Before the check: the GitHub fallback, as before.
    expect(card().getAttribute('href')).toBe('https://github.com/acme/web/issues/4');
    expect(fetchMock).not.toHaveBeenCalled();

    await drawAndIdle();
    expect(card().getAttribute('href')).toBe('/projects/web-app?tab=inbox&issue=4');
    expect(card().getAttribute('target')).toBeNull();
    expect((card() as HTMLElement).dataset.link).toBe('teamsync');

    const other = screen.getByText('No project').closest('[data-testid="inbox-card"]')!;
    expect(other.getAttribute('href')).toBe('https://github.com/acme/other/issues/9');
    expect(other.getAttribute('target')).toBe('_blank');
    expect(other.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('asks about every repo on the page in one request', async () => {
    show([issue('acme', 'web', 1, 'a'), issue('acme', 'web', 2, 'b'), issue('acme', 'other', 3, 'c')]);
    render(<CrossProjectInbox />);
    await drawAndIdle();
    const lookups = fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith(REPO_LOOKUP_URL));
    expect(lookups).toEqual([`${REPO_LOOKUP_URL}?repo=acme%2Fweb&repo=acme%2Fother`]);
  });

  it('in the demo copy: never a GitHub link; a card with no TeamSync page shows Q9’s toast', async () => {
    document.documentElement.dataset.demo = '1';
    show([issue('teamsync-sample-co', 'web', 4, 'Sample'), issue('teamsync-sample-co', 'gone', 5, 'Missing')]);
    const { container } = render(<CrossProjectInbox />);
    const githubHrefs = () => [...container.querySelectorAll('a[href*="github.com"]')];
    expect(githubHrefs()).toEqual([]);
    await drawAndIdle();
    expect(githubHrefs()).toEqual([]);
    expect(screen.getByText('Sample').closest('[data-testid="inbox-card"]')!.getAttribute('href')).toBe(
      '/projects/web-app?tab=inbox&issue=4',
    );
    const missing = screen.getByText('Missing').closest('[data-testid="inbox-card"]') as HTMLElement;
    expect(missing.tagName).toBe('DIV');
    expect(missing.dataset.link).toBe('demo-text');
    fireEvent.click(missing);
    await act(settle);
    expect(toasts).toEqual([DEMO_LINK_TOAST]);
  });
});
