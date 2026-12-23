/**
 * The Projects page's header, search box, sort row and table head, shared by
 * the page (ProjectsPageClient) and its skeleton (v2.0.10 batch 6, row 10).
 * The page passes its state and handlers; the skeleton passes none, and its
 * buttons are inert (it sits in an aria-hidden, inert root). A server
 * component can't give a button a handler, so one is set only when passed.
 *
 * Pure: no hooks, no `'use client'`.
 */
import type { ReactNode } from 'react';
import DisplayText from '../DisplayText';
import type { ProjectsViewMode } from '@/lib/head-scripts';

/** The page's container. */
export const PROJECTS_PAGE_CLASS = 'max-w-7xl mx-auto px-4 py-6';
/** Below md one column with the list's spacing, so the grid and the list are the same card view there. */
export const PROJECTS_GRID_CLASS = 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-md:gap-3';
export const PROJECTS_LIST_CLASS = 'flex flex-col gap-3';
export const PROJECTS_SEARCH_WRAP_CLASS = 'relative mb-4';
export const PROJECTS_SEARCH_INPUT_CLASS =
  'w-full border border-[#2E2E2E] bg-[#232323] px-4 py-2.5 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors';
export const PROJECTS_TABLE_WRAP_CLASS = 'border border-[#2E2E2E] overflow-hidden';
export const PROJECTS_TABLE_CLASS = 'w-full table-auto border-collapse max-md:block';
export const PROJECTS_TBODY_CLASS = 'max-md:block';

/** The search box's placeholder: a static label, readable in the skeleton too. */
export const PROJECTS_SEARCH_PLACEHOLDER = 'Search projects...';

const VIEW_BUTTON_BASE = 'btn-trim btn-pad-1 text-xs uppercase tracking-widest font-medium transition-colors';
const VIEW_ON = 'bg-[#232323] text-[#EFECE7]';
const VIEW_OFF = 'text-[#A39C8F] hover:text-[#EFECE7]';

/**
 * The header: the title, New Project and the view selector.
 *
 * It wraps by width, never by font (round 4): at 480 px and up the title and
 * New Project always fit on one line (with about 200 px to spare), and below
 * md the selector takes the full width under them; below 480 px the title
 * takes the first line and New Project and the selector share the next, so
 * the fallback font, a little wider than Inter, can't move a button to
 * another line.
 *
 * `viewMode` lights the chosen view. The skeleton leaves it out: its lit
 * button follows `html[data-view]` (globals.css `.sk-mode`).
 */
export function ProjectsHeader({
  viewMode,
  onNewProject,
  onGrid,
  onTable,
  onList,
}: {
  viewMode?: ProjectsViewMode;
  onNewProject?: () => void;
  onGrid?: () => void;
  onTable?: () => void;
  onList?: () => void;
}) {
  const skeleton = viewMode === undefined;
  const lit = (mode: ProjectsViewMode, extra = '') => {
    if (skeleton) return `${VIEW_OFF} sk-mode`;
    if (viewMode === mode) return VIEW_ON;
    return extra ? `${VIEW_OFF} ${extra}` : VIEW_OFF;
  };
  const inert = skeleton ? { tabIndex: -1 } : {};
  return (
    <div
      className="flex items-center justify-between mb-6 max-md:flex-wrap max-md:gap-y-3"
      data-testid="projects-header"
    >
      <h1
        className="font-(family-name:--font-display) text-2xl text-[#EFECE7] tracking-wide"
        data-skel="projects-title"
      >
        <DisplayText>Projects</DisplayText>
      </h1>
      {/* The wrap rules are in globals.css (.projects-header-actions), so
          their order is the cascade's, not the utilities'. */}
      <div className="projects-header-actions" data-testid="projects-header-actions">
        <button
          type="button"
          onClick={onNewProject}
          data-testid="new-project-button"
          data-skel="new-project-button"
          className="border border-[#EFECE7] bg-[#232323] text-[#EFECE7] btn-trim btn-pad-2 text-xs uppercase tracking-widest whitespace-nowrap hover:bg-[#EFECE7] hover:text-[#121212] transition-colors font-medium"
          {...inert}
        >
          New Project
        </button>

        {/* View mode selector. Below md the Grid button is hidden: the grid
            and the list are one single-column card view there (David,
            2026-12-20), and List is lit for either. */}
        <div
          className="projects-view-selector flex items-center gap-1 border border-[#2E2E2E] p-1 max-md:w-full"
          data-testid="view-mode-selector"
          data-skel="view-mode-selector"
        >
          <button
            type="button"
            onClick={onGrid}
            data-sk-mode="grid"
            className={`${VIEW_BUTTON_BASE} max-md:hidden ${lit('grid')}`}
            {...inert}
          >
            Grid
          </button>
          <button
            type="button"
            onClick={onTable}
            data-sk-mode="table"
            className={`${VIEW_BUTTON_BASE} max-md:flex-1 max-md:order-last max-md:btn-pad-1.5 ${lit('table')}`}
            {...inert}
          >
            Table
          </button>
          <button
            type="button"
            onClick={onList}
            data-sk-mode="list"
            className={`${VIEW_BUTTON_BASE} max-md:flex-1 max-md:btn-pad-1.5 ${lit(
              'list',
              viewMode === 'grid' ? 'max-md:bg-[#232323] max-md:text-[#EFECE7]' : '',
            )}`}
            {...inert}
          >
            List
          </button>
        </div>
      </div>
    </div>
  );
}

/** The sort row: Activity or A–Z, and the activity window. */
export const WINDOW_PILLS = ['7d', '90d', '1y'] as const;
export type ActivityWindow = (typeof WINDOW_PILLS)[number];

export function ProjectsSortRow({
  sortMode,
  activityWindow,
  onSort,
  onWindow,
}: {
  /** Left out in the skeleton: Activity and 7d, the page's defaults, are lit. */
  sortMode?: 'activity' | 'alphabetical';
  activityWindow?: ActivityWindow;
  onSort?: (mode: 'activity' | 'alphabetical') => void;
  onWindow?: (window: ActivityWindow) => void;
}) {
  const skeleton = sortMode === undefined;
  const sort = sortMode ?? 'activity';
  const win = activityWindow ?? '7d';
  const inert = skeleton ? { tabIndex: -1 } : {};
  const sortClass = (on: boolean) =>
    on ? 'text-[#EFECE7] font-semibold' : 'text-[#A39C8F] hover:text-[#EFECE7] transition-colors';
  return (
    <div className="flex items-center gap-4 mb-4 max-md:flex-wrap max-md:gap-y-2" data-skel="projects-sort">
      <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#A39C8F] whitespace-nowrap">
        <span>Sort:</span>
        <button type="button" onClick={onSort ? () => onSort('activity') : undefined} className={sortClass(sort === 'activity')} {...inert}>
          Activity
        </button>
        <span className="text-[#2E2E2E]">|</span>
        <button
          type="button"
          onClick={onSort ? () => onSort('alphabetical') : undefined}
          className={sortClass(sort === 'alphabetical')}
          {...inert}
        >
          A&#8211;Z
        </button>
      </div>

      <div className="flex gap-1 ml-auto" data-skel="projects-window">
        {WINDOW_PILLS.map((pill) => (
          <button
            key={pill}
            type="button"
            onClick={onWindow ? () => onWindow(pill) : undefined}
            className={
              win === pill
                ? 'text-xs uppercase tracking-widest text-[#121212] bg-[#EFECE7] border border-[#EFECE7] btn-trim btn-pad-1 transition-colors'
                : 'text-xs uppercase tracking-widest text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-1 transition-colors hover:border-[#383838]'
            }
            {...inert}
          >
            {pill}
          </button>
        ))}
      </div>
    </div>
  );
}

const TH_LABEL = 'text-xs text-[#A39C8F] uppercase tracking-widest';

/** The table's column sizes and heading row (hidden below md, where each row is a block). */
export function ProjectsTableHead() {
  return (
    <>
      <colgroup className="max-md:hidden">
        <col id="project" />
        <col id="tags" className="w-72" />
        <col id="mode" />
        <col id="activity" className="w-22" />
        <col id="active" className="w-26" />
        <col id="actions" className="w-62" />
      </colgroup>
      <thead className="max-md:hidden">
        <tr className="border-b border-[#2E2E2E] bg-[#1a1a1a]" data-skel="table-head">
          <th className="px-4 py-2 text-left font-normal border-r border-[#2E2E2E]">
            <span className={TH_LABEL}>Project</span>
          </th>
          <th className="px-3 py-2 text-left font-normal border-r border-[#2E2E2E]">
            <span className={TH_LABEL}>Tags</span>
          </th>
          <th className="px-3 py-2 text-center font-normal border-r border-[#2E2E2E] whitespace-nowrap min-w-44">
            <span className={TH_LABEL}>Mode</span>
          </th>
          <th className="px-3 py-2 text-center font-normal border-r border-[#2E2E2E]">
            <span className={TH_LABEL}>Activity</span>
          </th>
          <th className="px-3 py-2 text-center font-normal border-r border-[#2E2E2E]">
            <span className={TH_LABEL}>Active</span>
          </th>
          <th className="px-3 py-2 text-center font-normal">
            <span className={TH_LABEL}>Actions</span>
          </th>
        </tr>
      </thead>
    </>
  );
}

/** Children laid out in the page's container (used by the skeleton). */
export function ProjectsPage({ children }: { children: ReactNode }) {
  return <div className={PROJECTS_PAGE_CLASS}>{children}</div>;
}
