/**
 * SurfaceCard: the shared raised card for list items. The cross-project inbox
 * ("My Inbox"), the project Inbox tab and the notifications (drawer and the
 * /inbox page) all render their items in this card, so they share one shape:
 * a surface one step off its background, a 1px border, 8px corners, 12/16px
 * padding, a soft drop shadow and, optionally, a 3px accent edge on the left.
 *
 * Also exported from here, so every list uses the same values:
 *   - the surface tokens (per background context and tone);
 *   - the per-repo accent set and `accentFor(key)`, which picks one of them
 *     deterministically from a name (a repo keeps its color everywhere);
 *   - `AccentChip`, the tinted heading/project chip;
 *   - the pill tokens and class for labels, due dates and similar small tags;
 *   - `CARD_STACK_CLASS`, the spacing between cards in a list.
 *
 * Palette (globals.css): page #121212 (--midnight), #232323 (--charcoal),
 * #2E2E2E (--ash), #383838 (--smoke), text #EFECE7 (--ivory), muted #A39C8F
 * (--stone). Status colors already in the inbox: open #70AD47, overdue
 * #D08770, errors #E08B7E. The repo accents below keep clear of them: no
 * orange or salmon, and the one green (sage) is a grayed green, well off the
 * saturated open dot, so an accent does not read as a status.
 *
 * WCAG 2.x contrast, normal text needs >= 4.5:1. Every text-on-surface pair
 * these lists use, against its actual (composited) background:
 *
 *   surface (bg / hover)            ivory #EFECE7     stone #A39C8F
 *   page.quiet   #1A1A1A / #1F1F1F  14.77 / 13.99     6.39 / 6.05
 *   page.base    #232323 / #282828  13.34 / 12.51     5.77 / 5.41
 *   page.bright  #2B2B2B / #2F2F2F  12.02 / 11.36     5.20 / 4.92
 *   panel.quiet  #1C1C1C / #202020  14.46 / 13.83     6.26 / 5.98
 *   panel.base   #2A2A2A / #2E2E2E  12.18 / 11.52     5.27 / 4.99
 *   panel.bright #323232 / #343434  10.88 / 10.65     4.71 / 4.57
 *
 *   pill #2E2E2E: stone 4.99, overdue #D08770 4.77, ivory 11.52
 *   avatar: ivory on #3A3A3A 9.65 (unread), stone on #262626 5.56 (read)
 *
 *   accent chip: ink text on the accent tinted 16% over whatever is beneath
 *   it. On the page (#121212, repo headings) 8.00-8.46. Worst case over any
 *   card surface or hover above (notification project chips): 5.22 (mauve on
 *   panel.bright hover). Per accent, min over all those surfaces:
 *     steel 5.24, teal 5.38, ochre 5.46, mauve 5.22, rose 5.24, sage 5.40.
 *   Accent edges (non-text, needs 3:1) vs the inbox card #232323:
 *     steel 5.90, teal 6.36, ochre 6.75, mauve 5.41, rose 5.89, sage 6.55.
 *   Unread edge ivory vs page.bright 12.02, vs panel.bright 10.88.
 */

import type {
  ComponentPropsWithoutRef,
  CSSProperties,
  ElementType,
  HTMLAttributes,
  ReactNode,
} from 'react';

// ── Surfaces ────────────────────────────────────────────────────────────────

/** How prominent a card is: quiet (receded, e.g. read), base, bright (e.g. unread). */
export type SurfaceTone = 'quiet' | 'base' | 'bright';

/**
 * What the card sits on: `page` (#121212, the app background) or `panel`
 * (#232323, e.g. the notification drawer). A card is one step off its own
 * background, so the same tone needs a lighter value on a panel.
 */
export type SurfaceContext = 'page' | 'panel';

interface SurfaceToken {
  bg: string;
  hoverBg: string;
  border: string;
  hoverBorder: string;
}

/** Contrast ratios for these values are in the file header. */
export const SURFACE_TOKENS: Record<SurfaceContext, Record<SurfaceTone, SurfaceToken>> = {
  page: {
    quiet: { bg: '#1A1A1A', hoverBg: '#1F1F1F', border: '#262626', hoverBorder: '#303030' },
    base: { bg: '#232323', hoverBg: '#282828', border: '#2E2E2E', hoverBorder: '#3A3A3A' },
    bright: { bg: '#2B2B2B', hoverBg: '#2F2F2F', border: '#383838', hoverBorder: '#444444' },
  },
  panel: {
    quiet: { bg: '#1C1C1C', hoverBg: '#202020', border: '#2A2A2A', hoverBorder: '#343434' },
    base: { bg: '#2A2A2A', hoverBg: '#2E2E2E', border: '#383838', hoverBorder: '#444444' },
    bright: { bg: '#323232', hoverBg: '#343434', border: '#404040', hoverBorder: '#4A4A4A' },
  },
};

const SHADOWS: Record<SurfaceTone, string> = {
  // A read/receded card stays flat.
  quiet: 'none',
  base: 'inset 0 1px 0 rgba(255,255,255,0.03), 0 1px 2px rgba(0,0,0,0.45), 0 6px 16px -8px rgba(0,0,0,0.6)',
  bright:
    'inset 0 1px 0 rgba(255,255,255,0.05), 0 1px 2px rgba(0,0,0,0.5), 0 8px 20px -8px rgba(0,0,0,0.7)',
};

/** Text colors used on the cards (see the contrast table above). */
export const CARD_TEXT = {
  primary: '#EFECE7',
  muted: '#A39C8F',
  overdue: '#D08770',
} as const;

/** The edge that marks an unread notification. */
export const UNREAD_EDGE = '#EFECE7';

/** Vertical spacing between the cards of one list (8px). */
export const CARD_STACK_CLASS = 'flex flex-col gap-2';

/**
 * A repo group's heading, holding its AccentChip. A fixed 24px line: as an
 * inline box the chip sat on the text baseline, and the heading was 25px tall
 * in Inter and 24px in its fallback, so each group moved 1px when the font
 * arrived (the font switch, round 4).
 */
export const GROUP_HEADING_CLASS = 'mb-2 flex h-6 items-center';

/** Spacing between groups of cards, e.g. one repo's items and the next (24px). */
export const CARD_GROUPS_CLASS = 'flex flex-col gap-6';

// Background and border come from CSS variables so the hover state can change
// them with plain utility classes, whatever element the card renders as.
const CARD_CLASS = [
  'relative rounded-lg border px-4 py-3',
  'bg-[color:var(--card-bg)] hover:bg-[color:var(--card-bg-hover)]',
  'border-[color:var(--card-border)] hover:border-[color:var(--card-border-hover)]',
  'transition-colors duration-150',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EFECE7]',
].join(' ');

type SurfaceCardOwnProps<E extends ElementType> = {
  /** Element to render, e.g. 'a' or 'button' when the card is the click target. */
  as?: E;
  tone?: SurfaceTone;
  context?: SurfaceContext;
  /** Color of the 3px left edge; none when omitted. */
  accent?: string | null;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
};

export type SurfaceCardProps<E extends ElementType = 'div'> = SurfaceCardOwnProps<E> &
  Omit<ComponentPropsWithoutRef<E>, keyof SurfaceCardOwnProps<E>>;

/**
 * The card. Renders as `as` (default `div`) and passes every other prop
 * through, so a link or button keeps its own href, handlers and aria. Marked
 * `data-surface-card` with `data-tone`, `data-context` and `data-accent`.
 */
export default function SurfaceCard<E extends ElementType = 'div'>({
  as,
  tone = 'base',
  context = 'page',
  accent,
  className,
  style,
  children,
  ...rest
}: SurfaceCardProps<E>) {
  const Tag: ElementType = as ?? 'div';
  const token = SURFACE_TOKENS[context][tone];
  // The accent edge is an inset shadow, so it follows the rounded corners.
  const shadows = [
    accent ? `inset 3px 0 0 0 ${accent}` : null,
    SHADOWS[tone] === 'none' ? null : SHADOWS[tone],
  ]
    .filter(Boolean)
    .join(', ');

  const cardStyle = {
    '--card-bg': token.bg,
    '--card-bg-hover': token.hoverBg,
    '--card-border': token.border,
    '--card-border-hover': token.hoverBorder,
    boxShadow: shadows || 'none',
    ...style,
  } as CSSProperties;

  return (
    <Tag
      data-surface-card=""
      data-tone={tone}
      data-context={context}
      data-accent={accent || undefined}
      className={className ? `${CARD_CLASS} ${className}` : CARD_CLASS}
      style={cardStyle}
      {...rest}
    >
      {children}
    </Tag>
  );
}

// ── Accents ─────────────────────────────────────────────────────────────────

export interface Accent {
  name: string;
  /** The accent itself: left edges and the chip's dot. */
  edge: string;
  /** Text on the tinted chip: the accent mixed 55/45 with ivory. */
  ink: string;
  /** Chip background: the accent at 16% over whatever is beneath. */
  tint: string;
  /** Chip outline: the accent at 35%. */
  ring: string;
}

/**
 * Six muted accents, spread around the hue wheel, that sit with the warm
 * neutral palette. Contrast for each is in the file header.
 */
export const REPO_ACCENTS: readonly Accent[] = [
  { name: 'steel', edge: '#6FA3D6', ink: '#A9C4DE', tint: 'rgba(111,163,214,0.16)', ring: 'rgba(111,163,214,0.35)' },
  { name: 'teal', edge: '#5FB3A8', ink: '#A0CDC4', tint: 'rgba(95,179,168,0.16)', ring: 'rgba(95,179,168,0.35)' },
  { name: 'ochre', edge: '#C9A55C', ink: '#DAC59B', tint: 'rgba(201,165,92,0.16)', ring: 'rgba(201,165,92,0.35)' },
  { name: 'mauve', edge: '#A98BC9', ink: '#C9B7D7', tint: 'rgba(169,139,201,0.16)', ring: 'rgba(169,139,201,0.35)' },
  { name: 'rose', edge: '#CF8BA3', ink: '#DDB7C2', tint: 'rgba(207,139,163,0.16)', ring: 'rgba(207,139,163,0.35)' },
  { name: 'sage', edge: '#93B07E', ink: '#BCCBAD', tint: 'rgba(147,176,126,0.16)', ring: 'rgba(147,176,126,0.35)' },
];

/**
 * The accent for a name (a repo `owner/name`, or a project title): FNV-1a over
 * the trimmed, lower-cased name, modulo the set. Deterministic, so the same
 * repo gets the same accent in every list and on every visit; case-insensitive,
 * so `Acme/Widgets` and `acme/widgets` match.
 */
export function accentFor(key: string): Accent {
  const s = key.trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return REPO_ACCENTS[hash % REPO_ACCENTS.length];
}

/**
 * The accents for a list of groups shown one after another: each keeps its
 * own accentFor() color, except that a group whose color would match the
 * group just above it takes the next accent in the set, so neighbors always
 * differ (six colors can't keep every repo apart, and two neighbors in one
 * color read as one group).
 */
export function accentsForList(keys: readonly string[]): Accent[] {
  const out: Accent[] = [];
  for (const key of keys) {
    let index = REPO_ACCENTS.indexOf(accentFor(key));
    const previous = out.length > 0 ? REPO_ACCENTS.indexOf(out[out.length - 1]) : -1;
    if (index === previous) index = (index + 1) % REPO_ACCENTS.length;
    out.push(REPO_ACCENTS[index]);
  }
  return out;
}

/**
 * A tinted chip naming a repo or project in its accent: tinted background,
 * a 1px accent ring, a dot in the accent, and the name in the accent's ink.
 * The name is the chip's own text, so `getByText(name)` finds the chip.
 */
export function AccentChip({
  accent,
  size = 'md',
  children,
  className,
  style,
  ...rest
}: {
  accent: Accent;
  /** `md` (11px) for a group heading, `sm` (10px) inside a card. */
  size?: 'sm' | 'md';
  children: ReactNode;
} & HTMLAttributes<HTMLSpanElement>) {
  const sizeClass = size === 'sm' ? 'text-[10px]/[14px]' : 'text-[11px]/[16px]';
  // The pill rule (v2.0.10 row 7, C7): square, trimmed to the capitals, at
  // py-0.5's height. A block box (not flex), so the name stays the chip's own
  // text and is still trimmed; the dot sits on the capitals' middle.
  return (
    <span
      data-accent-chip=""
      data-accent={accent.edge}
      className={`inline-block max-w-full btn-trim btn-pad-0.5 font-semibold uppercase tracking-widest ${sizeClass}${className ? ` ${className}` : ''}`}
      style={{
        backgroundColor: accent.tint,
        color: accent.ink,
        boxShadow: `inset 0 0 0 1px ${accent.ring}`,
        ...style,
      }}
      {...rest}
    >
      <span
        aria-hidden="true"
        className="inline-block h-1.5 w-1.5 mr-1.5 rounded-full align-[calc((1cap-0.375rem)/2)]"
        style={{ backgroundColor: accent.edge }}
      />
      {children}
    </span>
  );
}

// ── Pills ───────────────────────────────────────────────────────────────────

/**
 * Shape shared by every pill (labels, due dates): a 1px border, and the pill
 * rule (v2.0.10 row 7, C7): square, trimmed to the capitals, at py-0.5's
 * height. A block box, so the text is trimmed and stays the pill's own.
 */
export const PILL_CLASS =
  'inline-block border btn-trim btn-pad-0.5 leading-4 whitespace-nowrap';

/**
 * Pill colors. The fill is fixed (#2E2E2E), so the text contrast holds on any
 * card: stone 4.99, overdue 4.77. A label pill keeps the label's own color as
 * its border.
 */
export const PILL_TOKENS = {
  neutral: { bg: '#2E2E2E', fg: '#A39C8F', border: '#383838' },
  overdue: { bg: '#2E2E2E', fg: '#D08770', border: 'rgba(208,135,112,0.55)' },
  /** "+ due date": outline only, stone text on the card itself (5.77 / 5.41 hover). */
  add: { bg: 'transparent', fg: '#A39C8F', border: '#4A4A4A' },
} as const;
