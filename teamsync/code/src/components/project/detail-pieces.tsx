/**
 * The project page's layout pieces, shared by the page (ProjectDetailClient)
 * and its skeleton (v2.0.10 batch 6, row 10): the container, the back
 * button, the header with its buttons column, the heartbeat panel and the
 * tabs. The page fills the header's slots with its data and controls; the
 * skeleton with masked placeholders.
 *
 * Pure: no hooks, no `'use client'`.
 */
import type { ReactNode } from 'react';

// Phase 17 tabs + the F4 TASKS tab (first). TASKS is the leftmost tab and the
// default active tab; its panel is TodoSection, which stays mounted regardless
// of the active tab (see ProjectDetailClient — Bug #16 nav-guard preservation).
// The tuple is the single source of truth for both the ProjectTab type AND the
// ?tab= URL-param validation (parseProjectTab), so the two can never drift.
export const PROJECT_TABS = [
  'tasks',
  'changelogs',
  'overview',
  'repo',
  'threads',
  'inbox',
  'timeline',
] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

/** The tab names, in the bar's order. */
export const PROJECT_TAB_ITEMS: { value: ProjectTab; label: string }[] = [
  { value: 'tasks', label: 'TASKS' },
  { value: 'changelogs', label: 'CHANGELOGS' },
  { value: 'overview', label: 'OVERVIEW' },
  { value: 'repo', label: 'REPO' },
  { value: 'threads', label: 'THREADS' },
  { value: 'inbox', label: 'INBOX' },
  { value: 'timeline', label: 'TIMELINE' },
];

/**
 * Resolve the active tab from the `?tab=` URL param. Falls back to the F4
 * default 'tasks' when the param is absent or not a known tab. Pure + exported
 * for unit testing (init-from-param + invalid-param fallback).
 */
export function parseProjectTab(raw: string | null | undefined): ProjectTab {
  return raw && (PROJECT_TABS as readonly string[]).includes(raw) ? (raw as ProjectTab) : 'tasks';
}

export const PROJECT_PAGE_CLASS = 'max-w-5xl mx-auto px-4 py-6';
/**
 * A block (flex, w-fit), not inline-flex, held at text-xs's 16 px line: as an
 * inline box it sat on the page's text baseline, and Inter's Latin subset has
 * no ←, so the line around it was 1 px taller in one font than in the other
 * (the font switch, round 4). mt-1.5 keeps it where the inline box sat.
 */
export const BACK_BUTTON_CLASS =
  'flex w-fit items-center gap-1 h-4 mt-1.5 text-xs text-[#A39C8F] hover:text-[#EFECE7] mb-6 uppercase tracking-widest transition-colors';
/** The back button's label: a static label, readable in the skeleton too. */
export const BACK_LABEL = '← Back to Projects';
export const PROJECT_TITLE_CLASS =
  'font-[family-name:var(--font-display)] text-2xl text-[#EFECE7] tracking-wide break-words';
export const PROJECT_META_CLASS = 'flex items-center gap-2 text-xs text-[#A39C8F] mt-1.5 flex-wrap';
export const EDIT_PROJECT_BUTTON_CLASS =
  'border border-[#EFECE7] bg-[#232323] text-[#EFECE7] btn-trim btn-pad-2 text-xs uppercase tracking-widest hover:bg-[#EFECE7] hover:text-[#121212] transition-colors font-medium max-md:flex-1';
export const HEADER_ARCHIVE_BUTTON_CLASS =
  'flex items-center justify-center px-3 py-2 border border-[#2E2E2E] bg-transparent text-[#A39C8F] hover:text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors';
export const HEADER_DELETE_BUTTON_CLASS =
  'flex items-center justify-center px-3 py-2 border border-red-800 bg-transparent text-[#EF4444] hover:bg-red-900 hover:text-[#EFECE7] transition-colors';
export const FOLLOW_BUTTON_CLASS =
  'w-full flex items-center justify-center gap-1.5 btn-trim btn-pad-2 text-xs uppercase tracking-widest border transition-colors';
export function headerTodayButtonClass(isToday: boolean): string {
  return `w-full flex items-center justify-center btn-trim btn-pad-2 text-xs transition-colors uppercase tracking-widest border ${
    isToday
      ? 'text-[#EFECE7] bg-[#2E2E2E] border-[#383838] hover:bg-[#383838]'
      : 'text-[#A39C8F] border-[#2E2E2E] hover:text-[#EFECE7] hover:bg-[#2E2E2E]'
  }`;
}
export const HEARTBEAT_PANEL_CLASS = 'mb-6 bg-[#232323] border border-[#2E2E2E] p-4';
export const DESCRIPTION_RULE_CLASS = 'border-[#2E2E2E] my-4';
export const DESCRIPTION_CLASS = 'text-[#A39C8F] text-sm break-words';

/**
 * The header: the title, meta row and tags on the left; Edit, archive and
 * delete, then Follow, then Today on the right (below md they stack, each
 * full width); then the completion bar and the description.
 */
export function ProjectHeaderLayout({
  title,
  meta,
  tags,
  buttons,
  follow,
  today,
  completion,
  description,
}: {
  title: ReactNode;
  meta: ReactNode;
  tags: ReactNode;
  buttons: ReactNode;
  follow: ReactNode;
  today?: ReactNode;
  completion?: ReactNode;
  description?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {/* Below md the title block and the buttons stack, each full width. */}
      <div className="flex items-stretch justify-between gap-4 mb-2 max-md:flex-col">
        {/* Left: title + metadata */}
        <div className="min-w-0 overflow-hidden flex flex-col justify-between">
          <div>
            {title}
            {meta}
          </div>
          {tags}
        </div>
        {/* Right: action buttons + TODAY */}
        <div className="flex flex-col items-end gap-2 flex-shrink-0 max-md:items-stretch" data-skel="project-actions">
          {/* Row 1: Edit + Archive + Delete. */}
          <div className="flex items-center gap-2">{buttons}</div>
          {/* Row 2: Follow */}
          {follow}
          {/* Row 3: Today */}
          {today}
        </div>
      </div>
      {completion}
      {description}
    </div>
  );
}
