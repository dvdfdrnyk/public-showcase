// @vitest-environment jsdom
/**
 * SurfaceCard: the shared card for the inbox lists and the notifications.
 *
 *   - the card itself: element, pass-through props, tone/context tokens, edge;
 *   - accentFor: deterministic, case-insensitive, always one of the set;
 *   - the token contrast: every text-on-surface pair the lists use keeps
 *     WCAG 4.5:1, computed here from the exported tokens, so a token change
 *     that breaks it fails this test;
 *   - the shared card is what both inbox lists and the notification list
 *     render each item in.
 *
 * No jest-dom matchers in this repo: plain truthy/equality assertions.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/useMyInbox', () => ({ useMyInbox: vi.fn() }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: vi.fn() }));

import SurfaceCard, {
  AccentChip,
  accentFor,
  CARD_TEXT,
  PILL_TOKENS,
  REPO_ACCENTS,
  SURFACE_TOKENS,
  UNREAD_EDGE,
  type SurfaceContext,
  type SurfaceTone,
} from './SurfaceCard';
import { useMyInbox } from '@/hooks/useMyInbox';
import { useNotifications } from '@/hooks/useNotifications';
import CrossProjectInbox from '@/components/inbox/CrossProjectInbox';
import InboxItemList from '@/components/inbox/InboxItemList';
import NotificationList from '@/components/NotificationList';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ── WCAG contrast helpers ───────────────────────────────────────────────────

type RGB = [number, number, number];

function parseColor(c: string): { rgb: RGB; a: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const h = hex[1];
    return { rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB, a: 1 };
  }
  const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(c.replace(/\s/g, ''));
  if (rgba) {
    return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], a: Number(rgba[4]) };
  }
  throw new Error(`unparsed color ${c}`);
}

/** `fg` (possibly translucent) composited over the opaque `bg`. */
function over(fg: string, bg: string): RGB {
  const f = parseColor(fg);
  const b = parseColor(bg).rgb;
  return f.rgb.map((v, i) => v * f.a + b[i] * (1 - f.a)) as RGB;
}

function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const CONTEXTS: SurfaceContext[] = ['page', 'panel'];
const TONES: SurfaceTone[] = ['quiet', 'base', 'bright'];
const ALL_SURFACES = CONTEXTS.flatMap((c) =>
  TONES.flatMap((t) => [SURFACE_TOKENS[c][t].bg, SURFACE_TOKENS[c][t].hoverBg]),
);
const PAGE_BG = '#121212';

// ── The card ────────────────────────────────────────────────────────────────

describe('SurfaceCard', () => {
  it('renders as the given element and passes its props through', () => {
    // preventDefault: jsdom does not implement following a link.
    const onClick = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <SurfaceCard as="a" href="https://example.test/x" onClick={onClick} aria-label="go">
        Link card
      </SurfaceCard>,
    );
    const card = screen.getByText('Link card');
    expect(card.tagName).toBe('A');
    expect(card.getAttribute('href')).toBe('https://example.test/x');
    expect(card.getAttribute('aria-label')).toBe('go');
    expect(card.hasAttribute('data-surface-card')).toBe(true);
    fireEvent.click(card);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is rounded, bordered and padded, and sets the tone/context surface', () => {
    render(
      <SurfaceCard tone="bright" context="panel">
        Card
      </SurfaceCard>,
    );
    const card = screen.getByText('Card');
    expect(card.tagName).toBe('DIV');
    expect(card.className).toContain('rounded-lg');
    expect(card.className).toContain('border');
    expect(card.className).toContain('px-4');
    expect(card.getAttribute('data-tone')).toBe('bright');
    expect(card.getAttribute('data-context')).toBe('panel');
    expect(card.style.getPropertyValue('--card-bg')).toBe(SURFACE_TOKENS.panel.bright.bg);
    expect(card.style.getPropertyValue('--card-border')).toBe(SURFACE_TOKENS.panel.bright.border);
  });

  it('draws the accent as a left edge only when one is given', () => {
    render(
      <>
        <SurfaceCard accent="#6FA3D6">Edged</SurfaceCard>
        <SurfaceCard>Plain</SurfaceCard>
      </>,
    );
    const edged = screen.getByText('Edged');
    const plain = screen.getByText('Plain');
    expect(edged.getAttribute('data-accent')).toBe('#6FA3D6');
    expect(edged.style.boxShadow).toContain('inset 3px 0 0 0 #6FA3D6');
    expect(plain.hasAttribute('data-accent')).toBe(false);
    expect(plain.style.boxShadow).not.toContain('inset 3px');
  });

  it('AccentChip names the repo in its accent', () => {
    const accent = accentFor('acme/widgets');
    render(<AccentChip accent={accent}>acme/widgets</AccentChip>);
    const chip = screen.getByText('acme/widgets');
    expect(chip.getAttribute('data-accent')).toBe(accent.edge);
    // The pill rule (v2.0.10 row 7, C7): square, trimmed to the capitals.
    expect(chip.className).toContain('btn-trim');
    expect(chip.className).not.toContain('rounded-full');
  });
});

describe('accentFor', () => {
  it('gives a repo the same accent every time, whatever the case', () => {
    const a = accentFor('acme/repo-a');
    expect(accentFor('acme/repo-a')).toBe(a);
    expect(accentFor('ACME/Repo-A')).toBe(a);
    expect(accentFor('  acme/repo-a ')).toBe(a);
    expect(REPO_ACCENTS).toContain(a);
  });

  it('spreads names over more than one accent', () => {
    const names = ['acme/repo-a', 'acme/repo-b', 'acme/widgets', 'org/api', 'org/web', 'org/mobile', 'x/y', 'team/sync'];
    const used = new Set(names.map((n) => accentFor(n).name));
    expect(used.size).toBeGreaterThan(2);
  });

  it('has six distinct accents', () => {
    expect(REPO_ACCENTS).toHaveLength(6);
    expect(new Set(REPO_ACCENTS.map((a) => a.edge)).size).toBe(6);
  });
});

// ── Contrast of the tokens (WCAG normal text >= 4.5:1) ──────────────────────

describe('token contrast', () => {
  it('card text (ivory, stone) keeps 4.5:1 on every surface and hover', () => {
    for (const bg of ALL_SURFACES) {
      for (const fg of [CARD_TEXT.primary, CARD_TEXT.muted]) {
        expect(contrast(over(fg, bg), over(bg, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('pill text keeps 4.5:1 on the pill fill, and the outline pill on the inbox card', () => {
    expect(contrast(over(PILL_TOKENS.neutral.fg, PILL_TOKENS.neutral.bg), over(PILL_TOKENS.neutral.bg, PAGE_BG))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(over(PILL_TOKENS.overdue.fg, PILL_TOKENS.overdue.bg), over(PILL_TOKENS.overdue.bg, PAGE_BG))).toBeGreaterThanOrEqual(4.5);
    for (const bg of [SURFACE_TOKENS.page.base.bg, SURFACE_TOKENS.page.base.hoverBg]) {
      expect(contrast(over(PILL_TOKENS.add.fg, bg), over(bg, bg))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('accent chip ink keeps 4.5:1 on its tint over the page and over every card surface', () => {
    for (const accent of REPO_ACCENTS) {
      for (const beneath of [PAGE_BG, ...ALL_SURFACES]) {
        const chipBg = over(accent.tint, beneath);
        expect(contrast(over(accent.ink, beneath), chipBg), `${accent.name} over ${beneath}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('accent and unread edges keep 3:1 against the card they mark', () => {
    for (const accent of REPO_ACCENTS) {
      const bg = SURFACE_TOKENS.page.base.bg;
      expect(contrast(over(accent.edge, bg), over(bg, bg))).toBeGreaterThanOrEqual(3);
    }
    for (const c of CONTEXTS) {
      const bg = SURFACE_TOKENS[c].bright.bg;
      expect(contrast(over(UNREAD_EDGE, bg), over(bg, bg))).toBeGreaterThanOrEqual(3);
    }
  });
});

// ── The same card in both lists ─────────────────────────────────────────────

describe('the shared card is used by both lists', () => {
  it('My Inbox, the project Inbox tab and the notifications render each item in a SurfaceCard', () => {
    (useMyInbox as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      data: {
        items: [
          {
            id: 1,
            title: 'Cross item',
            html_url: 'https://github.com/acme/widgets/issues/1',
            repository_url: 'https://api.github.com/repos/acme/widgets',
            updated_at: '2026-05-25T12:00:00Z',
            labels: [],
          },
        ],
        total_count: 1,
        truncated: false,
        source: 'fresh',
      },
      loading: false,
      error: null,
      refresh: vi.fn(),
    });
    (useNotifications as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      notifications: [
        {
          _id: 'n1',
          type: 'thread_reply',
          title: 'Ada Brightwater replied to a thread in Onboarding Redesign',
          body: '',
          read: false,
          dismissed: false,
          action_url: null,
          created_at: new Date().toISOString(),
          actor_id: null,
          project_id: null,
        },
      ],
      tab: 'all',
      setTab: vi.fn(),
      markRead: vi.fn(),
      dismiss: vi.fn(),
      markAllRead: vi.fn(),
      isLoading: false,
    });

    render(
      <>
        <CrossProjectInbox />
        <InboxItemList
          repo="acme/widgets"
          onSelect={vi.fn()}
          items={[
            {
              issue_number: 7,
              state: 'open',
              title: 'Project item',
              html_url: 'https://github.com/acme/widgets/issues/7',
              id: 7,
              labels: [],
              assignees: [],
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              closed_at: null,
            },
          ]}
        />
        <NotificationList accountId="acc-1" />
      </>,
    );

    const cards = [
      screen.getByText('Cross item').closest('[data-surface-card]'),
      screen.getByText('Project item').closest('[data-surface-card]'),
      screen.getByText('Ada Brightwater replied to a thread in Onboarding Redesign').closest('[data-surface-card]'),
    ] as HTMLElement[];
    for (const card of cards) expect(card).toBeTruthy();

    // One shape: the same base classes on all three.
    const base = (el: HTMLElement) =>
      el.className.split(' ').filter((c) => ['rounded-lg', 'border', 'px-4', 'py-3'].includes(c)).sort().join(' ');
    expect(base(cards[0])).toBe('border px-4 py-3 rounded-lg');
    expect(base(cards[1])).toBe(base(cards[0]));
    expect(base(cards[2])).toBe(base(cards[0]));

    // And the same repo, in either inbox list, has the same accent.
    expect(cards[0].getAttribute('data-accent')).toBe(accentFor('acme/widgets').edge);
    expect(cards[1].getAttribute('data-accent')).toBe(cards[0].getAttribute('data-accent'));
  });
});

describe('accents for a list of groups', () => {
  it('keeps each repo’s own accent, but never gives two neighboring groups the same one', async () => {
    const { accentsForList, accentFor } = await import('./SurfaceCard');
    // The demo's sample repos: six accents can't keep seven names apart, and
    // these two pairs share one under accentFor.
    const repos = ['onboarding-redesign', 'design-tokens', 'harbor-mobile', 'public-api-docs', 'support-triage-playbook', 'billing-service', 'warehouse-migration'].map(
      (n) => `teamsync-sample-co/${n}`,
    );
    expect(accentFor(repos[0])).toBe(accentFor(repos[1]));
    expect(accentFor(repos[3])).toBe(accentFor(repos[4]));
    const accents = accentsForList(repos);
    for (let i = 1; i < accents.length; i++) expect(accents[i], repos[i]).not.toBe(accents[i - 1]);
    // The first of a pair, and any group with no clash above it, keeps its own.
    expect(accents[0]).toBe(accentFor(repos[0]));
    expect(accents[2]).toBe(accentFor(repos[2]));
    expect(accentsForList(['a/one'])).toEqual([accentFor('a/one')]);
  });
});
