/**
 * The Projects skeleton (v2.0.10 batch 6, row 10): the page's own header,
 * search box and sort row, then the cards or the table drawn from the same
 * layout pieces as the live ones (card-pieces.tsx, ProjectsChrome.tsx), with
 * the data masked and the static labels readable (V3).
 *
 * It draws all three views and shows the one in the view-mode cookie
 * (html[data-view], set by a head script; grid without a cookie). Six cards
 * and twelve table rows fill the viewport at every width; D2 (v2.0.11):
 * those that start below the fold aren't drawn (`data-sk-fit`,
 * lib/skeleton.ts).
 *
 * Pure: the loading.tsx renders it on the server, and the page renders the
 * same skeleton as its ghost.
 */
import { Mask, SkeletonBody, type SkeletonVariant } from '../skeleton/Skeleton';
import { SK_FIT_ATTR } from '@/lib/skeleton';
import {
  ProjectsHeader,
  ProjectsSortRow,
  ProjectsTableHead,
  PROJECTS_GRID_CLASS,
  PROJECTS_LIST_CLASS,
  PROJECTS_PAGE_CLASS,
  PROJECTS_SEARCH_INPUT_CLASS,
  PROJECTS_SEARCH_PLACEHOLDER,
  PROJECTS_SEARCH_WRAP_CLASS,
  PROJECTS_TABLE_CLASS,
  PROJECTS_TABLE_WRAP_CLASS,
  PROJECTS_TBODY_CLASS,
} from './ProjectsChrome';
import {
  ACTION_BAR_CLASS,
  ACTION_ICON_BUTTON_CLASS,
  ACTION_TEXT_BUTTON_CLASS,
  ArchiveGlyph,
  CARD_COMPLETION_COUNTS_CLASS,
  CARD_COMPLETION_LABEL_CLASS,
  CARD_DESCRIPTION_CLASS,
  CARD_ICON_BUTTON_CLASS,
  CARD_TAG_CLASS,
  CARD_TAGS_ROW_CLASS,
  CARD_TITLE_CLASS,
  CardBadges,
  CardCompletion,
  FollowGlyph,
  MODE_BADGE_CLASS,
  PinGlyph,
  ProjectCardLayout,
  ROW_ACTION_SLOT_CLASS,
  ROW_ACTIONS_CELL_CLASS,
  ROW_ACTIVE_CELL_CLASS,
  ROW_ACTIVITY_CELL_CLASS,
  ROW_CLASS,
  ROW_ICON_BUTTON_CLASS,
  ROW_MODE_CELL_CLASS,
  ROW_MODE_INNER_CLASS,
  ROW_MODE_LABEL_CLASS,
  ROW_TAGS_CELL_CLASS,
  ROW_TEXT_BUTTON_CLASS,
  ROW_TITLE_CELL_CLASS,
  ROW_TITLE_LINK_CLASS,
  TRACKING_MODE_FALLBACK_CLASS,
  TodayFace,
  actionTodayButtonClass,
  rowTodayButtonClass,
} from './card-pieces';

/** Placeholder data: only its size shows, under the masks. */
const PLACEHOLDER_SET = [
  { title: 'Placeholder project', description: 'A placeholder description that runs to about a line and a half of the card.', tags: ['frontend', 'mobile'] },
  { title: 'Another project name', description: 'A shorter placeholder description for the card.', tags: ['backend', 'payments'] },
  { title: 'Project title', description: 'A placeholder description that runs to about a line and a half of the card.', tags: ['design'] },
  { title: 'A longer placeholder project', description: 'A placeholder description for the card, two lines at most.', tags: ['api', 'docs'] },
  { title: 'Placeholder', description: 'A shorter placeholder description for the card.', tags: ['data', 'infra'] },
  { title: 'Project name here', description: 'A placeholder description that runs to about a line and a half of the card.', tags: ['operations'] },
] as const;

/**
 * Twelve cards: enough to fill a tall screen (four rows at three columns),
 * and a multiple of 6 so one, two and three columns fill evenly. The
 * below-the-fold trim (D2, lib/skeleton.ts) hides the cards that don't fit.
 */
const PLACEHOLDERS = [...PLACEHOLDER_SET, ...PLACEHOLDER_SET];

export const PROJECTS_SKELETON_CARDS = PLACEHOLDERS.length;
export const PROJECTS_SKELETON_ROWS = 12;

/** The GitHub badge's size (GitHubBackedBadge, size "sm"). */
const GITHUB_BADGE_STYLE = { fontSize: '0.625rem', lineHeight: '14px' } as const;
const GITHUB_BADGE_CLASS = 'inline-flex items-center gap-1 btn-trim btn-pad-0.5 h-(--btn-h) uppercase tracking-[0.15em] whitespace-nowrap';
const SPARKLINE_STYLE = { width: 80, height: 24 } as const;
const AVATAR_CLASS = 'inline-block w-6 h-6 rounded-full shrink-0';

function SkeletonCard({ index, view }: { index: number; view: 'grid' | 'list' }) {
  const p = PLACEHOLDERS[index % PLACEHOLDERS.length];
  return (
    <div className="h-full" {...{ [SK_FIT_ATTR]: `projects-${view}-${index}` }}>
      <ProjectCardLayout
        today={false}
        skel={`card-${index}`}
        title={
          <h3 className={CARD_TITLE_CLASS} data-skel={`card-${index}-title`}>
            <Mask>{p.title}</Mask>
          </h3>
        }
        badges={<CardBadges isNew={false} isToday={false} />}
        description={
          <div className={CARD_DESCRIPTION_CLASS} data-skel={`card-${index}-description`}>
            <Mask>{p.description}</Mask>
          </div>
        }
        tags={
          <div className={CARD_TAGS_ROW_CLASS}>
            {p.tags.map((tag) => (
              <Mask key={tag} className={CARD_TAG_CLASS}>
                {tag}
              </Mask>
            ))}
          </div>
        }
        completion={
          <div>
            <CardCompletion
              label={<span className={CARD_COMPLETION_LABEL_CLASS}>Completion</span>}
              counts={<Mask className={CARD_COMPLETION_COUNTS_CLASS}>3/8 · 38%</Mask>}
              bar={<Mask as="div" className="h-full w-full" />}
            />
          </div>
        }
        workers={<Mask className={AVATAR_CLASS} />}
        mode={
          <>
            <Mask className={`${MODE_BADGE_CLASS} ${TRACKING_MODE_FALLBACK_CLASS}`}>Manual</Mask>
            <Mask className={GITHUB_BADGE_CLASS} style={GITHUB_BADGE_STYLE}>
              <span>GitHub-backed</span>
            </Mask>
          </>
        }
        activity={<Mask as="div" style={SPARKLINE_STYLE} />}
        actions={
          <div className={ACTION_BAR_CLASS}>
            <button type="button" tabIndex={-1} className={`${CARD_ICON_BUTTON_CLASS} text-[#A39C8F]`}>
              <PinGlyph filled={false} />
            </button>
            <button type="button" tabIndex={-1} className={`${CARD_ICON_BUTTON_CLASS} text-[#A39C8F]`}>
              <FollowGlyph filled={false} />
            </button>
            <button type="button" tabIndex={-1} className={ACTION_TEXT_BUTTON_CLASS}>
              <span>Edit</span>
            </button>
            <button type="button" tabIndex={-1} className={actionTodayButtonClass(false)}>
              <TodayFace isToday={false} />
            </button>
            <button type="button" tabIndex={-1} className={ACTION_ICON_BUTTON_CLASS}>
              <ArchiveGlyph />
            </button>
          </div>
        }
      />
    </div>
  );
}

function SkeletonRow({ index }: { index: number }) {
  const p = PLACEHOLDERS[index % PLACEHOLDERS.length];
  return (
    <tr className={ROW_CLASS} data-skel={`row-${index}`} {...{ [SK_FIT_ATTR]: `projects-row-${index}` }}>
      <td className={ROW_TITLE_CELL_CLASS}>
        <span className={ROW_TITLE_LINK_CLASS}>
          <Mask>{p.title}</Mask>
        </span>
      </td>
      <td className={ROW_TAGS_CELL_CLASS}>
        {/* TagScroller's tags */}
        <div className="relative">
          <div className="overflow-x-hidden flex items-center">
            <div className="flex items-center gap-1.5 min-w-max">
              {p.tags.map((tag) => (
                <Mask key={tag} className="text-xs btn-trim btn-pad-0.5 tracking-widest whitespace-nowrap border">
                  {tag}
                </Mask>
              ))}
            </div>
          </div>
        </div>
      </td>
      <td className={ROW_MODE_CELL_CLASS}>
        <div className={ROW_MODE_INNER_CLASS}>
          <Mask className={ROW_MODE_LABEL_CLASS}>Manual</Mask>
          <Mask className={GITHUB_BADGE_CLASS} style={GITHUB_BADGE_STYLE}>
            <span>GitHub-backed</span>
          </Mask>
        </div>
      </td>
      <td className={ROW_ACTIVITY_CELL_CLASS}>
        <Mask as="div" style={SPARKLINE_STYLE} />
      </td>
      <td className={ROW_ACTIVE_CELL_CLASS}>
        <div className="flex items-center gap-1">
          <Mask className={AVATAR_CLASS} />
        </div>
      </td>
      <td className={ROW_ACTIONS_CELL_CLASS}>
        <div className="flex h-full items-stretch">
          <div className={ROW_ACTION_SLOT_CLASS}>
            <button type="button" tabIndex={-1} className={ROW_TEXT_BUTTON_CLASS}>
              <span>Edit</span>
            </button>
          </div>
          <div className={ROW_ACTION_SLOT_CLASS}>
            <button type="button" tabIndex={-1} className={rowTodayButtonClass(false)}>
              <TodayFace isToday={false} />
            </button>
          </div>
          <div className={ROW_ACTION_SLOT_CLASS}>
            <button type="button" tabIndex={-1} className={ROW_ICON_BUTTON_CLASS}>
              <ArchiveGlyph />
            </button>
          </div>
          <div className={ROW_ACTION_SLOT_CLASS} />
        </div>
      </td>
    </tr>
  );
}

export default function ProjectsSkeleton({ variant = 'route' }: { variant?: SkeletonVariant }) {
  const cards = (view: 'grid' | 'list') =>
    Array.from({ length: PROJECTS_SKELETON_CARDS }, (_, i) => <SkeletonCard key={i} index={i} view={view} />);
  return (
    <SkeletonBody testId="projects-skeleton" variant={variant}>
      <div className={PROJECTS_PAGE_CLASS}>
        <ProjectsHeader />
        <div className={PROJECTS_SEARCH_WRAP_CLASS} data-skel="projects-search">
          <input
            type="text"
            readOnly
            tabIndex={-1}
            placeholder={PROJECTS_SEARCH_PLACEHOLDER}
            className={PROJECTS_SEARCH_INPUT_CLASS}
          />
        </div>
        <ProjectsSortRow />
        <div className="sk-view-grid">
          <div className={PROJECTS_GRID_CLASS}>{cards('grid')}</div>
        </div>
        <div className="sk-view-list">
          <div className={PROJECTS_LIST_CLASS}>{cards('list')}</div>
        </div>
        <div className="sk-view-table">
          <div className={PROJECTS_TABLE_WRAP_CLASS} data-skel="projects-table">
            <table className={PROJECTS_TABLE_CLASS}>
              <ProjectsTableHead />
              <tbody className={PROJECTS_TBODY_CLASS}>
                {Array.from({ length: PROJECTS_SKELETON_ROWS }, (_, i) => (
                  <SkeletonRow key={i} index={i} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SkeletonBody>
  );
}
