/**
 * The project card's and the table row's layout, shared by the live card
 * (ProjectCard, ProjectRow) and the Projects skeleton (v2.0.10 batch 6, row
 * 10: "built from each page's own layout"). The live components fill the
 * slots with their data and controls; the skeleton fills them with masked
 * placeholders, so every block sits where the content will.
 *
 * Pure: no hooks, no `'use client'` (the loading.tsx skeleton renders it on
 * the server). The TODAY check (DrawCheck) is a client component of its own.
 *
 * Buttons and pills follow the pill rule (row 7, C7: `btn-trim` with the
 * `btn-pad-N` of the block padding they had; globals.css). A flex button's
 * label is a <span>, so its text is trimmed too.
 */
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import DrawCheck from '../ui/DrawCheck';

// ─── The card ────────────────────────────────────────────────────────────

/** The card's frame; a project you're on today gets the green left edge. */
export function projectCardClass(today: boolean): string {
  return today
    ? 'h-full bg-[#232323] border border-[#2E2E2E] border-l-[3px] border-l-[#4ade80] flex flex-col transition-colors'
    : 'h-full bg-[#232323] border border-[#2E2E2E] flex flex-col hover:border-[#383838] transition-colors';
}

export const CARD_BODY_CLASS = 'p-4 flex flex-col gap-3 flex-1';

export const CARD_TITLE_CLASS = 'font-semibold text-[#EFECE7] text-sm leading-snug truncate min-w-0';

/**
 * The description reserves two lines on every card, clamped and ending in …
 * (V4, round 4), so wrapping in the fallback font can't change a card's
 * height and the grid's rows line up. 2 × text-xs's 16 px.
 */
export const CARD_DESCRIPTION_CLASS =
  'text-xs text-[#A39C8F] [overflow-wrap:anywhere] line-clamp-2 min-h-8';

export const CARD_TAG_CLASS =
  'text-xs border border-[rgba(222,222,222,0.4)] bg-transparent text-[#A39C8F] btn-trim btn-pad-0.5 tracking-widest';

export const TRACKING_MODE_LABELS: Record<string, string> = {
  auto: 'Auto',
  manual: 'Manual',
  hybrid: 'Hybrid',
};

export const TRACKING_MODE_CLASSES: Record<string, string> = {
  auto: 'border border-[#EFECE7]/30 text-[#EFECE7] bg-transparent text-xs uppercase tracking-widest',
  manual: 'border border-[#A39C8F]/30 text-[#A39C8F] bg-transparent text-xs uppercase tracking-widest',
  hybrid: 'border border-[#DEDEDE]/30 text-[#DEDEDE] bg-transparent text-xs uppercase tracking-widest',
};
export const TRACKING_MODE_FALLBACK_CLASS =
  'border border-[#2E2E2E] text-[#A39C8F] bg-transparent text-xs uppercase tracking-widest';
export const MODE_BADGE_CLASS = 'whitespace-nowrap btn-trim btn-pad-0.5 flex-shrink-0';

/** The card's action bar (ProjectActionButtons' ActionBar). */
export const ACTION_BAR_CLASS = 'flex items-stretch border-t border-[#2E2E2E]';
/** The pin and follow icon buttons at the start of the action bar. */
export const CARD_ICON_BUTTON_CLASS = 'w-8 h-8 flex items-center justify-center';

/** The action bar's default button styles (ProjectActionButtons). */
export const ACTION_TEXT_BUTTON_CLASS =
  'flex-1 flex items-center justify-center btn-trim btn-pad-2.5 text-xs text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors uppercase tracking-widest border-r border-[#2E2E2E] last:border-r-0';
export function actionTodayButtonClass(isToday: boolean): string {
  return `flex-1 flex items-center justify-center btn-trim btn-pad-2.5 text-xs transition-colors uppercase tracking-widest border-r border-[#2E2E2E] last:border-r-0 ${
    isToday ? 'text-[#EFECE7] bg-[#2E2E2E] hover:bg-[#383838]' : 'text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E]'
  }`;
}
export const ACTION_ICON_BUTTON_CLASS =
  'flex-1 flex items-center justify-center px-3 py-2.5 text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors border-r border-[#2E2E2E] last:border-r-0';
export const ACTION_DELETE_BUTTON_CLASS =
  'flex-1 flex items-center justify-center px-3 py-2.5 text-[#EF4444] hover:text-red-300 hover:bg-[#2E2E2E] transition-colors border-r border-[#2E2E2E] last:border-r-0';

/**
 * The inside of the TODAY button (row 7, B5; the button carries `btn-trim`):
 * the check and the word, trimmed to its capitals. Off, the check has no
 * width and the word sits in the middle; on, the check's box widens over
 * 150 ms and then the check draws (350 ms). Its geometry is in globals.css
 * (`.today-check`).
 *
 * `animate`: the widening plays only once the button has been pressed
 * (TodayButton sets it). Until then the face shows its state settled, so a
 * check already on at load is wide and drawn, and nothing eases while the
 * fonts swap in.
 */
export function TodayFace({ isToday, animate = false }: { isToday: boolean; animate?: boolean }) {
  return (
    <span className="today-face">
      <span
        className="today-check"
        data-on={isToday ? '' : undefined}
        data-animate={animate ? '' : undefined}
        aria-hidden="true"
      >
        <DrawCheck drawn={isToday} delay="var(--motion-base)" />
      </span>
      <span className="cap-trim">Today</span>
    </span>
  );
}

/**
 * The card badges' shape: the pill rule (row 7, C7) at py-0.5's height,
 * pinned to it (h-(--btn-h): one line plus the padding twice). Unpinned, the
 * trimmed capitals plus their padding came to 20.39 px in the fallback font
 * and 20 px in Inter, so the title row, and everything under it on the card
 * (the GitHub-backed badge among them), moved when the fonts swapped in.
 */
const CARD_BADGE_CLASS =
  'overflow-hidden inline-block text-xs uppercase tracking-widest font-semibold whitespace-nowrap btn-trim btn-pad-0.5 h-(--btn-h)';

/**
 * The card's NEW and TODAY badges. Both are always drawn, collapsed to no
 * width when they don't apply, so the title row keeps their height (the
 * skeleton draws them collapsed too). Shown, a badge's padding is the pill
 * rule's (`btn-trim`); collapsed, its sides are 0, and the width, the sides
 * and the opacity ease between the two over 150 ms. A collapsed badge is
 * hidden from assistive technology, so a card no longer reads "New Today"
 * when it is neither.
 *
 * `animate`: the easing runs only once a badge has changed after the card
 * first drew (ProjectCard sets it). The state the page loads with shows
 * settled, and nothing eases while the fonts swap in (the padding follows
 * the capitals' height), so no card moves on load.
 */
export function CardBadges({
  isNew,
  isToday,
  animate = false,
}: {
  isNew: boolean;
  isToday: boolean;
  animate?: boolean;
}) {
  const collapse = (on: boolean): CSSProperties => ({
    ...(animate
      ? {
          transition: [
            `max-width var(--motion-base) var(--motion-ease-css-in-out)`,
            `opacity var(--motion-base) var(--motion-ease-css-in-out)`,
            `padding var(--motion-base) var(--motion-ease-css-in-out)`,
          ].join(', '),
        }
      : {}),
    maxWidth: on ? '6rem' : '0px',
    opacity: on ? 1 : 0,
    // Shown: the class's sides. Collapsed: none.
    ...(on ? {} : { paddingLeft: '0px', paddingRight: '0px' }),
  });
  return (
    <>
      <span
        style={collapse(isNew)}
        aria-hidden={isNew ? undefined : true}
        data-testid="new-badge"
        className={`${CARD_BADGE_CLASS} bg-[#1886B9] text-[#EFECE7]`}
      >
        New
      </span>
      <span
        style={collapse(isToday)}
        aria-hidden={isToday ? undefined : true}
        data-testid="today-badge"
        className={`${CARD_BADGE_CLASS} bg-[#14532d] text-[#4ade80]`}
      >
        Today
      </span>
    </>
  );
}

/** The archive box glyph (ArchiveIconButton). */
export function ArchiveGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="21 8 21 21 3 21 3 8" />
      <rect x="1" y="3" width="22" height="5" />
      <line x1="10" y1="12" x2="14" y2="12" />
    </svg>
  );
}

/** The outline glyphs of the card's pin and follow buttons. */
export function PinGlyph({ filled }: { filled: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      {filled ? (
        <path d="M8 1L10 6H15L11 9.5L12.5 15L8 12L3.5 15L5 9.5L1 6H6L8 1Z" fill="currentColor" />
      ) : (
        <path d="M8 1L10 6H15L11 9.5L12.5 15L8 12L3.5 15L5 9.5L1 6H6L8 1Z" stroke="currentColor" strokeWidth="1.2" fill="none" />
      )}
    </svg>
  );
}
export function FollowGlyph({ filled }: { filled: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

/**
 * The card's layout. `href` makes the body a link (the live card); the
 * skeleton leaves it out. `skel` is the `data-skel` key the card and its
 * skeleton share.
 */
export function ProjectCardLayout({
  today,
  href,
  skel,
  title,
  badges,
  description,
  tags,
  completion,
  workers,
  mode,
  activity,
  actions,
  after,
}: {
  today: boolean;
  href?: string;
  skel?: string;
  title: ReactNode;
  badges?: ReactNode;
  description: ReactNode;
  tags?: ReactNode;
  completion?: ReactNode;
  workers: ReactNode;
  mode: ReactNode;
  activity: ReactNode;
  actions: ReactNode;
  after?: ReactNode;
}) {
  const body = (
    <>
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        {title}
        <div className="flex items-center gap-1 flex-shrink-0">{badges}</div>
      </div>

      {/* Description: two lines reserved (V4) */}
      {description}

      {/* Tags */}
      {tags}

      {/* Completion */}
      {completion}

      {/* Bottom cluster: pinned to the bottom, stacked (v2.0.7 card polish):
          the active workers, then the mode and GitHub tags, then activity. */}
      <div className="flex flex-col gap-2 mt-auto">
        {/* Active workers: a fixed 24px height, so toggling "today" never
            shifts the card. */}
        <div className="flex items-center gap-1 h-6">{workers}</div>
        <div className="flex flex-wrap items-center gap-2">{mode}</div>
        <div className="flex items-center gap-2">{activity}</div>
      </div>
    </>
  );
  return (
    <div className={projectCardClass(today)} data-skel={skel}>
      {href ? (
        <Link href={href} className={CARD_BODY_CLASS}>
          {body}
        </Link>
      ) : (
        <div className={CARD_BODY_CLASS}>{body}</div>
      )}
      {actions}
      {after}
    </div>
  );
}

/** The tags row (shown only when the project has tags). */
export const CARD_TAGS_ROW_CLASS = 'flex flex-wrap gap-1';

/** The completion block's label row and bar. */
export function CardCompletion({
  label,
  counts,
  bar,
}: {
  label: ReactNode;
  counts: ReactNode;
  bar: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center justify-between mb-1">
        {label}
        {counts}
      </div>
      <div className="h-1.5 w-full bg-[#2E2E2E] overflow-hidden">{bar}</div>
    </>
  );
}
export const CARD_COMPLETION_LABEL_CLASS = 'text-xs uppercase tracking-widest text-[#A39C8F]';
export const CARD_COMPLETION_COUNTS_CLASS = 'text-xs text-[#A39C8F] tabular-nums';

// ─── The table row ───────────────────────────────────────────────────────

/** The table's row and cells (ProjectRow); below md each row is a compact two-column block. */
export const ROW_CLASS =
  'border-b border-[#2E2E2E] hover:bg-[#232323] transition-colors group max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto]';
export const ROW_TITLE_CELL_CLASS =
  'relative px-4 py-2.5 border-r border-[#2E2E2E] max-w-0 overflow-hidden max-md:col-span-2 max-md:max-w-none max-md:border-r-0';
export const ROW_TITLE_LINK_CLASS = 'text-sm font-medium text-[#EFECE7] hover:text-[#DEDEDE] truncate block transition-colors';
export const ROW_TAGS_CELL_CLASS = 'border-r border-[#2E2E2E] px-3 py-2.5 max-md:hidden';
export const ROW_MODE_CELL_CLASS =
  'px-3 py-2.5 border-r border-[#2E2E2E] whitespace-nowrap min-w-44 max-md:min-w-0 max-md:border-r-0 max-md:px-4 max-md:pt-0';
export const ROW_MODE_INNER_CLASS = 'flex items-center justify-center gap-2 max-md:justify-start';
export const ROW_MODE_LABEL_CLASS = 'text-xs text-[#A39C8F] uppercase tracking-widest';
export const ROW_ACTIVITY_CELL_CLASS = 'px-3 py-2.5 border-r border-[#2E2E2E] text-center max-md:hidden';
export const ROW_ACTIVE_CELL_CLASS =
  'px-3 py-2.5 border-r border-[#2E2E2E] max-md:border-r-0 max-md:px-4 max-md:pt-0 max-md:flex max-md:items-center max-md:justify-end';
export const ROW_ACTIONS_CELL_CLASS =
  'p-0 h-px max-md:col-span-2 max-md:h-10 max-md:border-t max-md:border-[#2E2E2E]';
export const ROW_ACTION_SLOT_CLASS = 'flex-1 h-full max-md:empty:hidden';
export const ROW_TEXT_BUTTON_CLASS =
  'h-full w-full flex items-center justify-center btn-trim btn-pad-2 text-xs text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors uppercase tracking-widest border border-[#2E2E2E] hover:border-[#A39C8F]';
export function rowTodayButtonClass(isToday: boolean): string {
  return `h-full w-full flex items-center justify-center btn-trim btn-pad-2 text-xs transition-colors uppercase tracking-widest border ${
    isToday
      ? 'text-[#EFECE7] bg-[#2E2E2E] hover:bg-[#383838] border-[#A39C8F]'
      : 'text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E] border-[#2E2E2E] hover:border-[#A39C8F]'
  }`;
}
export const ROW_ICON_BUTTON_CLASS =
  'h-full w-full flex items-center justify-center px-3 text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors border border-[#2E2E2E] hover:border-[#A39C8F]';
export const ROW_DELETE_BUTTON_CLASS =
  'h-full w-full flex items-center justify-center px-3 text-[#EF4444] hover:text-red-300 hover:bg-[#2E2E2E] transition-colors border border-[#2E2E2E] hover:border-red-400/50';
