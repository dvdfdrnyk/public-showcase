/**
 * The Inbox skeletons (v2.0.10 batch 6, row 10), drawn from the same pieces
 * as the page: SurfaceCard, AccentChip and the card stacks (ui/SurfaceCard),
 * in InboxClient's layout. Data is masked; headings, tab names and buttons
 * stay readable (V3).
 * - `IssueGroupsSkeleton`: "Issues assigned to me" while it loads
 *   (CrossProjectInbox);
 * - `NotificationCardsSkeleton`: the notification cards while they load
 *   (NotificationList, on /inbox and in the drawer);
 * - `InboxSkeleton`: the whole page, for app/inbox/loading.tsx and its ghost.
 *
 * Pure: no hooks, no `'use client'`.
 */
import SurfaceCard, {
  AccentChip,
  CARD_GROUPS_CLASS,
  CARD_STACK_CLASS,
  GROUP_HEADING_CLASS,
  PILL_CLASS,
  type Accent,
  type SurfaceContext,
} from '../ui/SurfaceCard';
import { Mask, SkeletonBody, type SkeletonVariant } from '../skeleton/Skeleton';
import { SK_FIT_ATTR } from '@/lib/skeleton';

/**
 * D2 (v2.0.11): an item that isn't drawn when it starts below the fold
 * (lib/skeleton.ts). Its key is scoped: `inbox` in the route's skeleton and
 * its ghost (one place), `inbox-page` in the page's own loading states (a
 * little higher while the page above them settles), so neither overrides the
 * other's answer.
 */
const fit = (key: string) => ({ [SK_FIT_ATTR]: key });
export type FitScope = 'inbox' | 'inbox-page';

/** InboxClient's container and its stack of sections. */
export const INBOX_PAGE_CLASS = 'px-6 py-8 max-w-2xl mx-auto';
export const INBOX_SECTIONS_CLASS = 'space-y-6';
export const INBOX_TITLE_CLASS = 'text-sm uppercase tracking-widest font-semibold';

/** A neutral accent for the masked repo chips and card edges (the real ones come from the repo's name). */
const SKELETON_ACCENT: Accent = {
  name: 'skeleton',
  edge: '#383838',
  ink: '#A39C8F',
  tint: 'rgba(56,56,56,0.4)',
  ring: 'rgba(56,56,56,0.6)',
};

/**
 * Placeholder repos and issues: only their sizes show. The shape follows a
 * typical inbox (the demo's): five repos of one to three issues, each with a
 * due date, its age and a label.
 */
const ISSUE_GROUPS = [
  { repo: 'owner/placeholder-repository', issues: ['A placeholder issue title that is long', 'Another placeholder issue title', 'A placeholder issue'] },
  { repo: 'owner/another-repo', issues: ['Another placeholder issue title'] },
  { repo: 'owner/placeholder-repo', issues: ['A placeholder issue'] },
  { repo: 'owner/a-longer-repository', issues: ['Placeholder issue', 'A placeholder issue title'] },
  { repo: 'owner/placeholder-repository', issues: ['A placeholder issue title', 'Another placeholder issue title'] },
] as const;

/** "Issues assigned to me" while it loads. */
export function IssueGroupsSkeleton({
  variant = 'swap',
  fitScope = 'inbox-page',
}: {
  variant?: SkeletonVariant;
  fitScope?: FitScope;
}) {
  return (
    <SkeletonBody testId="inbox-issues-skeleton" variant={variant}>
      <div className={CARD_GROUPS_CLASS}>
        {ISSUE_GROUPS.map((group, g) => (
          <div key={g} data-skel={`inbox-group-${g}`} {...fit(`${fitScope}-group-${g}`)}>
            <h3 className={GROUP_HEADING_CLASS}>
              <AccentChip accent={SKELETON_ACCENT} className="sk-mask">
                {group.repo}
              </AccentChip>
            </h3>
            <div className={CARD_STACK_CLASS}>
              {group.issues.map((title, i) => (
                <SurfaceCard key={i} accent={SKELETON_ACCENT.edge} className="block" data-skel={`inbox-issue-${g}-${i}`} {...fit(`${fitScope}-issue-${g}-${i}`)}>
                  <span className="text-sm leading-snug block">
                    <Mask>{title}</Mask>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 mt-2">
                    <Mask className={`${PILL_CLASS} text-[11px]/[16px]`}>Due Jan 1</Mask>
                    <Mask className="text-xs whitespace-nowrap">2 days ago</Mask>
                    <Mask className={`${PILL_CLASS} text-[10px]/[16px] uppercase tracking-widest`}>label</Mask>
                  </span>
                </SurfaceCard>
              ))}
            </div>
          </div>
        ))}
      </div>
    </SkeletonBody>
  );
}

/** Placeholder notifications: a title, a line of body, the project and the time. */
const NOTIFICATIONS = [
  'A placeholder notification title',
  'A placeholder notification that runs to about fifty characters',
  'Another placeholder notification title, a little longer',
  'A placeholder notification title here',
  'A placeholder notification that runs to about fifty',
  'Another placeholder notification',
] as const;

/** The notification cards while they load (NotificationList's stack). */
export function NotificationCardsSkeleton({
  context = 'page',
  variant = 'swap',
  fitScope = 'inbox-page',
}: {
  context?: SurfaceContext;
  variant?: SkeletonVariant;
  fitScope?: FitScope;
}) {
  return (
    <SkeletonBody testId="notifications-skeleton" variant={variant}>
      <div className={`${CARD_STACK_CLASS} ${context === 'panel' ? 'p-3' : 'py-3'}`} data-skel="notifications-list">
        {NOTIFICATIONS.map((title, i) => (
          <SurfaceCard
            key={i}
            tone="quiet"
            context={context}
            className="flex items-start gap-3"
            // The page's cards only; the drawer's panel scrolls on its own.
            {...(context === 'page' ? fit(`${fitScope}-notification-${i}`) : {})}
          >
            <Mask className="mt-0.5 flex h-7 w-7 flex-shrink-0 rounded-full" />
            <div className="flex-1 min-w-0">
              <p className="text-sm leading-snug">
                <Mask>{title}</Mask>
              </p>
              <p className="text-xs mt-0.5 truncate">
                <Mask>A line of the notification body</Mask>
              </p>
              <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
                <Mask className="inline-block btn-trim btn-pad-0.5 text-[10px]/[14px] font-semibold uppercase tracking-widest">
                  Project name
                </Mask>
                <Mask className="text-xs whitespace-nowrap">3 hours ago</Mask>
              </div>
            </div>
          </SurfaceCard>
        ))}
      </div>
    </SkeletonBody>
  );
}

/** NotificationList's tab names and its Mark all read button (static labels). */
const NOTIFICATION_TAB_LABELS = ['ALL', 'UNREAD', 'MENTIONS', 'DISMISSED'] as const;

/** The whole /inbox page, in InboxClient's layout. */
export default function InboxSkeleton({ variant = 'route' }: { variant?: SkeletonVariant }) {
  return (
    <SkeletonBody testId="inbox-skeleton" variant={variant}>
      <div className={INBOX_PAGE_CLASS}>
        <div className={INBOX_SECTIONS_CLASS}>
          <h1 className={INBOX_TITLE_CLASS} style={{ color: '#EFECE7' }} data-skel="inbox-title">
            Inbox
          </h1>
          {/* CrossProjectInbox */}
          <section>
            <div className="flex items-center justify-between mb-3" data-skel="inbox-issues-heading">
              <h2 style={{ color: '#EFECE7' }} className="text-xs uppercase tracking-widest font-semibold">
                Issues assigned to me
              </h2>
              <button type="button" tabIndex={-1} className="text-[10px]/[14px] uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                Sort: recent
              </button>
            </div>
            <IssueGroupsSkeleton variant="under" fitScope="inbox" />
          </section>
          {/* NotificationList */}
          <div className="flex flex-col h-full">
            <div
              className="flex items-center justify-between px-4 py-3 border-b max-md:flex-wrap max-md:gap-x-4 max-md:gap-y-2"
              style={{ borderColor: '#2E2E2E' }}
              data-skel="notifications-tabs"
              // Below the fold when the issues fill the screen: not drawn either,
              // so it never moves up into the place of a hidden issue.
              {...fit('inbox-notifications-tabs')}
            >
              <div className="flex gap-4 max-md:flex-wrap max-md:gap-y-2">
                {NOTIFICATION_TAB_LABELS.map((label, i) => (
                  <button
                    type="button"
                    tabIndex={-1}
                    key={label}
                    className="text-xs uppercase tracking-widest pb-0.5"
                    style={{
                      color: i === 0 ? '#EFECE7' : '#A39C8F',
                      borderBottom: i === 0 ? '2px solid #EFECE7' : '2px solid transparent',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                tabIndex={-1}
                className="text-xs uppercase tracking-widest max-md:whitespace-nowrap"
                style={{ color: '#A39C8F' }}
              >
                Mark all read
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <NotificationCardsSkeleton variant="under" fitScope="inbox" />
            </div>
          </div>
        </div>
      </div>
    </SkeletonBody>
  );
}
