// @vitest-environment jsdom
/**
 * Tests for CrossProjectInbox.tsx (Plan 17-06 Task 1).
 *
 * The cross-project "My Inbox" section embedded ABOVE v1 NotificationList on
 * the /inbox page (D-PP-08). Lists open issues assigned to the user from
 * /api/inbox/search, grouped by repo, with a truncation notice (D-PP-01/LM7).
 *
 * We mock the `useMyInbox` hook at the module boundary so the component's
 * loading/error/empty/grouping/truncation branches are exercised
 * deterministically without touching `fetch`. Mirrors the vi.mock pattern
 * used elsewhere in the suite.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent } from '@testing-library/react';

// Mock the hook the component consumes. The factory returns a vi.fn so each
// test can set the return value via mockReturnValue.
vi.mock('@/hooks/useMyInbox', () => ({
  useMyInbox: vi.fn(),
}));

import { useMyInbox } from '@/hooks/useMyInbox';
import CrossProjectInbox from './CrossProjectInbox';
import { accentFor } from '@/components/ui/SurfaceCard';

const mockedUseMyInbox = useMyInbox as unknown as ReturnType<typeof vi.fn>;

/** Build a GitHub Search API issue item with the fields the component reads. */
function issue(overrides: Record<string, unknown> = {}) {
  return {
    id: Math.random(),
    title: 'Some issue title',
    html_url: 'https://github.com/acme/repo-a/issues/1',
    repository_url: 'https://api.github.com/repos/acme/repo-a',
    updated_at: '2026-05-25T12:00:00Z',
    labels: [],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CrossProjectInbox', () => {
  it('renders loading state initially', () => {
    mockedUseMyInbox.mockReturnValue({
      data: null,
      loading: true,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    // Row 10 (v2.0.10): the issue cards' skeleton, not a "Loading…" line; its
    // data is masked and the heading stays readable.
    const skeleton = screen.getByTestId('inbox-issues-skeleton');
    expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton.querySelectorAll('[data-surface-card]').length).toBeGreaterThan(0);
    expect(skeleton.querySelectorAll('.sk-mask').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Loading/i)).toBeNull();
    expect(screen.getByText('Issues assigned to me')).toBeTruthy();
  });

  it('renders 3 items grouped by repo', () => {
    mockedUseMyInbox.mockReturnValue({
      data: {
        items: [
          issue({
            title: 'A-one',
            repository_url: 'https://api.github.com/repos/acme/repo-a',
            html_url: 'https://github.com/acme/repo-a/issues/1',
          }),
          issue({
            title: 'A-two',
            repository_url: 'https://api.github.com/repos/acme/repo-a',
            html_url: 'https://github.com/acme/repo-a/issues/2',
          }),
          issue({
            title: 'B-one',
            repository_url: 'https://api.github.com/repos/acme/repo-b',
            html_url: 'https://github.com/acme/repo-b/issues/9',
          }),
        ],
        total_count: 3,
        truncated: false,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);

    // Two repo group headers
    expect(screen.getByText('acme/repo-a')).toBeTruthy();
    expect(screen.getByText('acme/repo-b')).toBeTruthy();

    // repo-a group contains its 2 items
    const repoAHeader = screen.getByText('acme/repo-a');
    const repoAGroup = repoAHeader.closest('[data-repo-group]') as HTMLElement;
    expect(within(repoAGroup).getByText('A-one')).toBeTruthy();
    expect(within(repoAGroup).getByText('A-two')).toBeTruthy();

    // repo-b group contains its 1 item
    const repoBHeader = screen.getByText('acme/repo-b');
    const repoBGroup = repoBHeader.closest('[data-repo-group]') as HTMLElement;
    expect(within(repoBGroup).getByText('B-one')).toBeTruthy();
  });

  it('renders truncated notice', () => {
    mockedUseMyInbox.mockReturnValue({
      data: {
        items: Array.from({ length: 100 }, (_, i) =>
          issue({ title: `issue-${i}`, html_url: `https://github.com/acme/repo-a/issues/${i}` }),
        ),
        total_count: 150,
        truncated: true,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    expect(screen.getByText(/Showing newest 100 of 150/i)).toBeTruthy();
  });

  it('renders empty state', () => {
    mockedUseMyInbox.mockReturnValue({
      data: { items: [], total_count: 0, truncated: false, source: 'fresh' },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    expect(screen.getByText(/No issues assigned to you/i)).toBeTruthy();
  });

  it('renders error state', () => {
    mockedUseMyInbox.mockReturnValue({
      data: null,
      loading: false,
      error: 'session_expired',
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    expect(screen.getByText(/Session expired — sign in again/i)).toBeTruthy();
  });

  it('says the account has no GitHub connection, not that the session expired (the demo account)', () => {
    mockedUseMyInbox.mockReturnValue({ data: null, loading: false, error: 'no_github', refresh: vi.fn() });
    render(<CrossProjectInbox />);
    expect(screen.queryByText(/Session expired/i)).toBeNull();
    expect(screen.getByText(/no GitHub connection/i)).toBeTruthy();
  });

  it('renders due-date badges (E-08): future = Due, past = Overdue', () => {
    mockedUseMyInbox.mockReturnValue({
      data: {
        items: [
          issue({ title: 'FutureDue', due_date: '2999-07-10' }),
          issue({
            title: 'PastDue',
            html_url: 'https://github.com/acme/repo-a/issues/2',
            due_date: '2020-01-01',
          }),
        ],
        total_count: 2,
        truncated: false,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy();
    expect(screen.getByText(/Overdue Jan 1, 2020/)).toBeTruthy();
  });

  it('does not render a due badge for items without one (backward-compat)', () => {
    mockedUseMyInbox.mockReturnValue({
      data: {
        items: [issue({ title: 'NoDue' })],
        total_count: 1,
        truncated: false,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    expect(screen.getByText('NoDue')).toBeTruthy();
    expect(screen.queryByText(/Due /)).toBeNull();
    expect(screen.queryByText(/Overdue/)).toBeNull();
  });

  it('sort-by-due-date reorders items within a repo group (E-08)', () => {
    mockedUseMyInbox.mockReturnValue({
      data: {
        items: [
          issue({
            title: 'Later',
            html_url: 'https://github.com/acme/repo-a/issues/1',
            due_date: '2999-12-31',
          }),
          issue({
            title: 'Sooner',
            html_url: 'https://github.com/acme/repo-a/issues/2',
            due_date: '2999-01-01',
          }),
        ],
        total_count: 2,
        truncated: false,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    fireEvent.click(screen.getByRole('button', { name: /sort:/i }));

    const sooner = screen.getByText('Sooner');
    const later = screen.getByText('Later');
    expect(
      sooner.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  describe('cards and repo accents', () => {
    function threeItemsTwoRepos() {
      mockedUseMyInbox.mockReturnValue({
        data: {
          items: [
            issue({
              title: 'A-one',
              repository_url: 'https://api.github.com/repos/acme/repo-a',
              html_url: 'https://github.com/acme/repo-a/issues/1',
              labels: [{ name: 'bug' }],
              due_date: '2020-01-01',
            }),
            issue({
              title: 'A-two',
              repository_url: 'https://api.github.com/repos/acme/repo-a',
              html_url: 'https://github.com/acme/repo-a/issues/2',
            }),
            issue({
              title: 'B-one',
              repository_url: 'https://api.github.com/repos/acme/repo-b',
              html_url: 'https://github.com/acme/repo-b/issues/9',
            }),
          ],
          total_count: 3,
          truncated: false,
          source: 'fresh',
        },
        loading: false,
        error: null,
        refresh: vi.fn(),
      });
    }

    it('renders each item inside its own card, which is the link', () => {
      threeItemsTwoRepos();
      render(<CrossProjectInbox />);
      for (const [title, href] of [
        ['A-one', 'https://github.com/acme/repo-a/issues/1'],
        ['A-two', 'https://github.com/acme/repo-a/issues/2'],
        ['B-one', 'https://github.com/acme/repo-b/issues/9'],
      ]) {
        const card = screen.getByText(title).closest('[data-surface-card]') as HTMLElement;
        expect(card).toBeTruthy();
        // The card is the click target: the same new-tab link as before.
        expect(card.tagName).toBe('A');
        expect(card.getAttribute('href')).toBe(href);
        expect(card.getAttribute('target')).toBe('_blank');
        expect(card.getAttribute('rel')).toBe('noopener noreferrer');
      }
      // Three items, three distinct cards.
      expect(document.querySelectorAll('[data-surface-card]').length).toBe(3);
    });

    it("groups the cards under their repo's heading, in that repo's accent", () => {
      threeItemsTwoRepos();
      render(<CrossProjectInbox />);

      for (const [slug, titles] of [
        ['acme/repo-a', ['A-one', 'A-two']],
        ['acme/repo-b', ['B-one']],
      ] as const) {
        const accent = accentFor(slug).edge;
        const heading = screen.getByText(slug);
        const group = heading.closest('[data-repo-group]') as HTMLElement;
        expect(group.getAttribute('data-repo-group')).toBe(slug);
        // The heading chip and the group carry the repo's accent…
        expect(heading.closest('[data-accent-chip]')?.getAttribute('data-accent')).toBe(accent);
        expect(group.getAttribute('data-accent')).toBe(accent);
        // …and so does every card in the group, on its left edge.
        const cards = Array.from(group.querySelectorAll('[data-surface-card]')) as HTMLElement[];
        expect(cards.map((c) => within(c).getByText(/-(one|two)$/).textContent)).toEqual([...titles]);
        for (const card of cards) {
          expect(card.getAttribute('data-accent')).toBe(accent);
          expect(card.style.boxShadow).toContain(`inset 3px 0 0 0 ${accent}`);
        }
      }
    });

    it('gives the same repo the same accent on every render', () => {
      threeItemsTwoRepos();
      const first = render(<CrossProjectInbox />);
      const accentA = screen.getByText('acme/repo-a').closest('[data-repo-group]')?.getAttribute('data-accent');
      first.unmount();

      // Different order and other repos around it: repo-a keeps its accent.
      mockedUseMyInbox.mockReturnValue({
        data: {
          items: [
            issue({ title: 'Z', repository_url: 'https://api.github.com/repos/zeta/other', html_url: 'https://github.com/zeta/other/issues/1' }),
            issue({ title: 'A', repository_url: 'https://api.github.com/repos/acme/repo-a', html_url: 'https://github.com/acme/repo-a/issues/5' }),
          ],
          total_count: 2,
          truncated: false,
          source: 'fresh',
        },
        loading: false,
        error: null,
        refresh: vi.fn(),
      });
      render(<CrossProjectInbox />);
      expect(screen.getByText('acme/repo-a').closest('[data-repo-group]')?.getAttribute('data-accent')).toBe(accentA);
      expect(accentA).toBe(accentFor('acme/repo-a').edge);
    });

    it('keeps the due date and labels as legible pills inside the card', () => {
      threeItemsTwoRepos();
      render(<CrossProjectInbox />);
      const card = screen.getByText('A-one').closest('[data-surface-card]') as HTMLElement;
      // The pill rule (v2.0.10 row 7, C7): square, trimmed to the capitals.
      const due = within(card).getByText(/Overdue Jan 1, 2020/);
      expect(due.className).toContain('btn-trim');
      expect(due.className).not.toContain('rounded-full');
      const label = within(card).getByText('bug');
      expect(label.className).toContain('btn-trim');
      expect(label.className).not.toContain('rounded-full');
    });
  });

  it('renders click-to-open link per item', () => {
    mockedUseMyInbox.mockReturnValue({
      data: {
        items: [
          issue({
            title: 'Linkable',
            html_url: 'https://github.com/acme/repo-a/issues/42',
            repository_url: 'https://api.github.com/repos/acme/repo-a',
          }),
        ],
        total_count: 1,
        truncated: false,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    render(<CrossProjectInbox />);
    const link = screen.getByText('Linkable').closest('a') as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe('https://github.com/acme/repo-a/issues/42');
  });
});
