/**
 * The project page's skeleton (v2.0.10 batch 6, row 10): the page's own
 * header, heartbeat panel and tabs (detail-pieces.tsx), then the open tab's
 * own shape: each tab gets its own (the settled spec). Data is masked; the
 * back button, button labels, tab names and headings stay readable (V3).
 *
 * The tab bodies also stand in while a tab's code or data loads
 * (ProjectDetailClient's tab fallbacks, the Inbox tab's first fetch).
 *
 * Pure: no hooks, no `'use client'`.
 */
import { Mask, SkeletonBody, type SkeletonVariant } from '../skeleton/Skeleton';
import SurfaceCard, { CARD_STACK_CLASS, PILL_CLASS } from '../ui/SurfaceCard';
import { SK_FIT_ATTR } from '@/lib/skeleton';

/** D2 (v2.0.11): an item that isn't drawn when it starts below the fold (lib/skeleton.ts). */
const fit = (key: string) => ({ [SK_FIT_ATTR]: key });
import { TAB_BUTTON_CLASS, TAB_ROW_CLASS, tabButtonStyle } from '../inbox/tab-row';
import {
  ArchiveGlyph,
  CardCompletion,
  CARD_COMPLETION_COUNTS_CLASS,
  CARD_COMPLETION_LABEL_CLASS,
  TodayFace,
} from '../projects/card-pieces';
import {
  BACK_BUTTON_CLASS,
  BACK_LABEL,
  DESCRIPTION_CLASS,
  DESCRIPTION_RULE_CLASS,
  EDIT_PROJECT_BUTTON_CLASS,
  FOLLOW_BUTTON_CLASS,
  HEADER_ARCHIVE_BUTTON_CLASS,
  HEARTBEAT_PANEL_CLASS,
  PROJECT_META_CLASS,
  PROJECT_PAGE_CLASS,
  PROJECT_TAB_ITEMS,
  PROJECT_TITLE_CLASS,
  ProjectHeaderLayout,
  headerTodayButtonClass,
  type ProjectTab,
} from './detail-pieces';

const TAG_CLASS = 'text-xs btn-trim btn-pad-0.5 tracking-widest whitespace-nowrap border';
/** TagScroller's scrolling row (components/TagScroller.tsx), without its drag handlers. */
const TAG_SCROLLER_CLASS = 'overflow-x-auto [&::-webkit-scrollbar]:h-[2px] flex items-center';
const FOLLOW_OFF_STYLE = { color: '#A39C8F', borderColor: '#2E2E2E', backgroundColor: 'transparent' } as const;
/** HeartbeatGraph's cells: 12 px with 4 px gaps, seven rows. */
const HEARTBEAT_GRID_HEIGHT = 7 * 12 + 6 * 4;
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** HeartbeatGraph's shape: the header row, the day labels and the cells. */
function HeartbeatSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <span className="text-xs font-semibold text-[#EFECE7] uppercase tracking-widest flex-shrink-0">Activity</span>
          <Mask className="text-xs uppercase tracking-widest truncate">Jan 1 – Jan 7</Mask>
        </div>
        {/* The window pills; the graph hides them below 640 px. */}
        <div className="flex gap-1 flex-shrink-0 max-sm:hidden">
          {['7d', '90d', '1y'].map((pill, i) => (
            <span
              key={pill}
              className={
                i === 0
                  ? 'text-xs uppercase tracking-widest text-[#121212] bg-[#EFECE7] border border-[#EFECE7] btn-trim btn-pad-1'
                  : 'text-xs uppercase tracking-widest text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-1'
              }
            >
              {pill}
            </span>
          ))}
        </div>
      </div>
      <div className="flex gap-2.5">
        <div className="flex flex-col gap-1">
          {DAY_LABELS.map((label, i) => (
            <span
              key={i}
              className="text-xs text-[#A39C8F]"
              style={{ width: 8, height: 12, lineHeight: '12px', display: 'block', textAlign: 'right' }}
            >
              {label}
            </span>
          ))}
        </div>
        <Mask as="div" style={{ width: 28, height: HEARTBEAT_GRID_HEIGHT }} />
      </div>
    </div>
  );
}

/** The tab row, with `active` lit. */
export function TabRowSkeleton({ active }: { active: ProjectTab }) {
  return (
    <div className={TAB_ROW_CLASS}>
      {PROJECT_TAB_ITEMS.map((t) => (
        <button key={t.value} type="button" tabIndex={-1} className={TAB_BUTTON_CLASS} style={tabButtonStyle(t.value === active)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Placeholder tasks: a typical list (the demo's first project) of seven,
 * five groups and two tasks. The placeholders' words are about as wide as
 * the demo's, so they wrap at the same widths (a task's text is 88 px wide
 * at 320 px and 143 px at 375).
 */
const TASK_GROUPS = ['Placeholder list', 'Another group', 'Placeholder task', 'A group', 'Group 2.0'] as const;
const TASK_ITEMS = ['Placeholder for anything team demo', 'Another team task after launch'] as const;

/**
 * A task row's right end, as TodoSection lays it out: the claim button's
 * place (24 px), then the actions shown on hover (24 px each, 2 px apart;
 * Rename and Delete on a group, Add step as well on a task). They take their
 * width even while hidden, so the text beside them wraps where the page's
 * does.
 */
function TaskRowEnd({ actions }: { actions: number }) {
  return (
    <span className="flex items-center gap-0.5 flex-shrink-0">
      <span className="w-6 h-6" />
      <span className="flex items-center gap-0.5">
        {Array.from({ length: actions }, (_, i) => (
          <span key={i} className="w-6 h-6" />
        ))}
      </span>
    </span>
  );
}

/** TodoSection's shape: its heading rows, task cards and the new-task card. */
function TasksSkeleton() {
  return (
    <div className="mb-6" data-skel="tasks">
      <div className="mb-3">
        <div className="flex items-center gap-2.5 mb-2">
          <h2 className="text-xs uppercase tracking-widest text-[#A39C8F]">Tasks</h2>
          <Mask className="text-xs">3/12</Mask>
          <Mask as="div" className="h-1 w-16" />
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2" />
          <div className="flex items-center gap-3">
            <span className="text-[#A39C8F] border border-[#2E2E2E] text-xs uppercase tracking-widest btn-trim btn-pad-1.5">
              Collapse All
            </span>
            <span className="text-xs text-[#A39C8F] uppercase tracking-widest">↑ Import .md</span>
          </div>
        </div>
      </div>
      <div>
        {TASK_GROUPS.map((text, i) => (
          <div key={`g${i}`} className="border border-[#2E2E2E] bg-[#232323] mb-2" data-skel={`task-${i}`} {...fit(`project-task-${i}`)}>
            {/* A group: the expand chevron's place, its name in small capitals. */}
            <div className="px-3 py-4 flex items-center gap-2.5">
              <span className="w-4 flex-shrink-0" />
              <span className="flex-1 min-w-0 break-words uppercase tracking-wide text-xs">
                <Mask>{text}</Mask>
              </span>
              <TaskRowEnd actions={2} />
            </div>
          </div>
        ))}
        {TASK_ITEMS.map((text, i) => (
          <div
            key={`t${i}`}
            className="border border-[#2E2E2E] bg-[#232323] mb-2"
            data-skel={`task-${TASK_GROUPS.length + i}`}
            {...fit(`project-task-${TASK_GROUPS.length + i}`)}
          >
            {/* A task: the chevron's place, its checkbox and its text. */}
            <div className="px-3 py-4 flex items-center gap-2.5">
              <span className="w-4 flex-shrink-0" />
              <span className="w-5 h-5 flex-shrink-0 border border-[#EFECE7]/40" />
              <span className="flex-1 text-sm min-w-0 break-words">
                <Mask>{text}</Mask>
              </span>
              <TaskRowEnd actions={3} />
            </div>
          </div>
        ))}
        {/* Not drawn either below the fold, so it never moves up into a hidden task's place. */}
        <div className="border border-[#2E2E2E] bg-[#232323]" {...fit('project-task-add')}>
          <div className="flex items-center gap-3 px-4 py-4">
            <span className="w-5 flex-shrink-0 text-center text-[#383838] text-base leading-none select-none">+</span>
            <span className="flex-1 text-sm text-[#383838]">Add new Task Header…</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Lines of masked text, in a block of `className`. */
function TextLines({ lines, className }: { lines: readonly string[]; className?: string }) {
  return (
    <div className={className}>
      {lines.map((line, i) => (
        <span key={i} className="block">
          <Mask>{line}</Mask>
        </span>
      ))}
    </div>
  );
}

/** The project Inbox tab's issue list (InboxPanel's list, while it loads too). */
export function ProjectInboxListSkeleton() {
  return (
    <div className={CARD_STACK_CLASS} data-skel="project-inbox-list">
      {['A placeholder issue title', 'Another placeholder issue', 'A placeholder issue with a longer title', 'Placeholder issue'].map(
        (title, i) => (
          <SurfaceCard key={i} className="block">
            <div className="flex w-full items-start justify-between gap-3 text-left">
              <div className="min-w-0 flex flex-col gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Mask className="inline-block w-2 h-2 rounded-full flex-shrink-0" />
                  <span className="text-sm truncate">
                    <Mask>{title}</Mask>
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Mask className={`${PILL_CLASS} text-[10px]/[16px] uppercase tracking-widest`}>label</Mask>
                </div>
              </div>
              <Mask className="text-xs whitespace-nowrap">2 days ago</Mask>
            </div>
          </SurfaceCard>
        ),
      )}
    </div>
  );
}

/** The Inbox tab's list while its first fetch runs (InboxPanel, under its own header and tabs). */
export function ProjectInboxListLoading() {
  return (
    <SkeletonBody testId="project-inbox-list-skeleton" variant="under">
      <ProjectInboxListSkeleton />
    </SkeletonBody>
  );
}

/** InboxPanel's header row and tabs, then its list. */
function ProjectInboxSkeleton() {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs uppercase tracking-widest text-[#A39C8F]">Inbox</span>
        <div className="flex items-center gap-3">
          <span className="text-[10px]/[14px] uppercase tracking-widest text-[#A39C8F]">Sort: default</span>
          <span className="text-[10px]/[14px] uppercase tracking-widest text-[#A39C8F]">Overdue only</span>
          <span className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#EFECE7] bg-[#232323] text-[#EFECE7]">
            New Issue
          </span>
        </div>
      </div>
      <div className={TAB_ROW_CLASS}>
        {['OPEN', 'CLOSED', 'ASSIGNED TO ME'].map((label, i) => (
          <button key={label} type="button" tabIndex={-1} className={TAB_BUTTON_CLASS} style={tabButtonStyle(i === 0)}>
            {label}
          </button>
        ))}
      </div>
      <ProjectInboxListSkeleton />
    </div>
  );
}

/** A stack of bordered cards with a heading line and text lines (changelogs, threads). */
function CardStack({ count, lines }: { count: number; lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="bg-[#232323] border border-[#2E2E2E] p-4">
          <TextLines lines={lines} className="text-sm flex flex-col gap-2" />
        </div>
      ))}
    </div>
  );
}

/** The open tab's shape, below the tab row. */
export function TabBodySkeleton({ tab }: { tab: ProjectTab }) {
  switch (tab) {
    case 'tasks':
      return null; // TodoSection's shape is drawn below the tab bar, as the page does.
    case 'inbox':
      return <ProjectInboxSkeleton />;
    case 'changelogs':
      return <CardStack count={3} lines={['v1.2.0', 'A placeholder changelog entry', 'Another placeholder entry']} />;
    case 'threads':
      return <CardStack count={4} lines={['A placeholder thread title', 'A placeholder line of the thread synopsis']} />;
    case 'timeline':
      return (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 border-b border-[#2E2E2E] py-2">
              <Mask className="text-xs whitespace-nowrap">Jan 1</Mask>
              <span className="text-sm flex-1 min-w-0">
                <Mask>A placeholder timeline item</Mask>
              </span>
            </div>
          ))}
        </div>
      );
    case 'repo':
      return (
        <div className="flex gap-4 max-md:flex-col">
          <div className="w-64 max-md:w-full flex flex-col gap-2 border border-[#2E2E2E] p-3">
            {['folder', 'a-file.md', 'another-file.ts', 'README.md', 'notes.md'].map((name) => (
              <span key={name} className="text-xs block">
                <Mask>{name}</Mask>
              </span>
            ))}
          </div>
          <div className="flex-1 min-w-0 border border-[#2E2E2E] p-4">
            <TextLines
              lines={['A placeholder heading', 'A placeholder line of the file', 'Another placeholder line of the file']}
              className="text-sm flex flex-col gap-2"
            />
          </div>
        </div>
      );
    case 'overview':
    default:
      return (
        <div>
          <TextLines
            lines={['A placeholder paragraph of the project overview', 'Another placeholder line', 'A third placeholder line']}
            className="mb-6 text-sm flex flex-col gap-1"
          />
          <div className="bg-[#232323] border border-[#2E2E2E] px-4 py-3">
            <span className="text-sm text-[#A39C8F]">Paths</span>
          </div>
        </div>
      );
  }
}

/** A tab's stand-in while its code or data loads (the page's tab fallbacks). */
export function TabPanelSkeleton({ tab }: { tab: ProjectTab }) {
  return (
    <SkeletonBody testId={`project-${tab}-skeleton`} variant="swap">
      {tab === 'tasks' ? <TasksSkeleton /> : <TabBodySkeleton tab={tab} />}
    </SkeletonBody>
  );
}

/** The whole project page, with `tab` open. */
export default function ProjectDetailSkeleton({
  tab = 'tasks',
  variant = 'route',
}: {
  tab?: ProjectTab;
  variant?: SkeletonVariant;
}) {
  return (
    <SkeletonBody testId="project-skeleton" variant={variant}>
      <div className={PROJECT_PAGE_CLASS}>
        <button type="button" tabIndex={-1} className={BACK_BUTTON_CLASS} data-skel="project-back">
          {BACK_LABEL}
        </button>
        <ProjectHeaderLayout
          title={
            <h1 className={PROJECT_TITLE_CLASS} data-skel="project-title">
              <Mask>Placeholder project title</Mask>
            </h1>
          }
          meta={
            // The placeholders are as wide as the demo's first project's
            // (a date like August 4, 2026), so the row wraps at the same
            // widths: around 480 px its last item is within a few px of the
            // edge.
            <div className={PROJECT_META_CLASS} data-skel="project-meta">
              <Mask>August 4, 2026</Mask>
              <span className="text-[#383838]">·</span>
              <Mask>4 contributors</Mask>
              <span className="text-[#383838]">·</span>
              <Mask
                className="inline-flex items-center gap-1 btn-trim btn-pad-0.5 h-(--btn-h) uppercase tracking-[0.15em] whitespace-nowrap"
                style={{ fontSize: '0.75rem', lineHeight: '16px' }}
              >
                <span>GitHub-backed</span>
              </Mask>
              <span className="text-[#383838]">·</span>
              <Mask className="tabular-nums">v1.0.0-beta.1</Mask>
            </div>
          }
          tags={
            // TagScroller's row: it scrolls sideways, and while its tags
            // overflow it shows its scrollbar, which makes the row taller, so
            // the skeleton's does too. The status and mode tags are capitals.
            <div className="relative mt-2">
              <div className={TAG_SCROLLER_CLASS}>
                <div className="flex items-center gap-1.5 min-w-max">
                  {['active', 'hybrid', 'frontend', 'mobile'].map((tag, i) => (
                    <Mask key={tag} className={i < 2 ? `${TAG_CLASS} uppercase` : TAG_CLASS}>
                      {tag}
                    </Mask>
                  ))}
                </div>
              </div>
            </div>
          }
          buttons={
            <>
              <button type="button" tabIndex={-1} className={EDIT_PROJECT_BUTTON_CLASS}>
                <span>Edit Project</span>
              </button>
              <button type="button" tabIndex={-1} className={HEADER_ARCHIVE_BUTTON_CLASS}>
                <ArchiveGlyph size={16} />
              </button>
            </>
          }
          follow={
            <button type="button" tabIndex={-1} className={FOLLOW_BUTTON_CLASS} style={FOLLOW_OFF_STYLE}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
              </svg>
              <span>Follow</span>
            </button>
          }
          today={
            <button type="button" tabIndex={-1} className={headerTodayButtonClass(false)}>
              <TodayFace isToday={false} />
            </button>
          }
          completion={
            <div className="mt-3" data-skel="project-completion">
              <CardCompletion
                label={<span className={CARD_COMPLETION_LABEL_CLASS}>Completion</span>}
                counts={<Mask className={CARD_COMPLETION_COUNTS_CLASS}>3/8 · 38%</Mask>}
                bar={<Mask as="div" className="h-full w-full" />}
              />
            </div>
          }
          description={
            <>
              <hr className={DESCRIPTION_RULE_CLASS} />
              <div className={DESCRIPTION_CLASS}>
                <span className="block">
                  <Mask>A placeholder description of the project that runs to about eighty characters.</Mask>
                </span>
              </div>
            </>
          }
        />
        <div className={HEARTBEAT_PANEL_CLASS} data-skel="project-heartbeat">
          <HeartbeatSkeleton />
        </div>
        <div className="mb-6" data-skel="project-tabs">
          <TabRowSkeleton active={tab} />
          {tab === 'tasks' ? <TasksSkeleton /> : <TabBodySkeleton tab={tab} />}
        </div>
      </div>
    </SkeletonBody>
  );
}
