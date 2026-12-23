'use client';

/**
 * CrossProjectInbox — cross-project "My Inbox" section (Plan 17-06, INBOX-02).
 *
 * Embedded ABOVE the v1 NotificationList on the /inbox page (D-PP-08): issues
 * assigned to me are a higher-priority work signal than miscellaneous
 * notifications, so they appear first.
 *
 * Lists every open issue assigned to the authenticated user across all
 * accessible repos (data from `/api/inbox/search` via the useMyInbox hook),
 * grouped by repository. When the Search API result is capped at 100
 * (`truncated: true`, D-PP-01/LM7) a "Showing newest 100 of {total_count}"
 * notice renders below the list.
 *
 * Visual chrome is shared with the project Inbox tab and NotificationList: each
 * issue is a SurfaceCard (components/ui/SurfaceCard), and each repo's cards sit
 * under a tinted AccentChip heading, with the repo's accent (picked from its
 * name) on the chip and on every card's left edge. Due date, labels: pills.
 *
 * v2.0.10 (row 8): a card opens the issue in TeamSync when its repo is a
 * project the caller can open, GitHub otherwise (IssueCard, below).
 *
 * Security (T-17-21): only the issue title + html_url link are rendered. Issue
 * BODY is never rendered here — body display is deferred to the detail view,
 * which uses the sanitized MarkdownRenderer.
 *
 * LM8: no Octokit in the browser — all GitHub access is server-side.
 */

import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useMyInbox, type InboxIssueItem, type MyInboxData } from '@/hooks/useMyInbox';
import { useIsDemo } from '@/components/demo/demo-client';
import { DEMO_LINK_TOAST } from '@/lib/demo';
import { parseGithubUrl } from '@/lib/github-links';
import { demoTap, useHydrated, useTeamSyncHref } from '@/components/links/GithubLink';
import SurfaceCard, {
  AccentChip,
  accentsForList,
  CARD_GROUPS_CLASS,
  CARD_STACK_CLASS,
  CARD_TEXT,
  GROUP_HEADING_CLASS,
  PILL_CLASS,
  PILL_TOKENS,
} from '@/components/ui/SurfaceCard';
import {
  formatDueDate,
  isOverdue,
  parseDueDate,
  type HasDueDate,
} from '@/lib/inbox/due-date';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import { IssueGroupsSkeleton } from '@/components/inbox/InboxSkeleton';

/** Parse `owner/repo` from a Search API `repository_url`. */
function repoSlug(repository_url: string | undefined): string {
  if (!repository_url) return 'unknown';
  // e.g. https://api.github.com/repos/acme/repo-a  →  acme/repo-a
  const marker = '/repos/';
  const idx = repository_url.indexOf(marker);
  if (idx === -1) return repository_url;
  return repository_url.slice(idx + marker.length);
}

/** Stable, insertion-ordered grouping of items by repo slug. */
function groupByRepo(items: InboxIssueItem[]): Map<string, InboxIssueItem[]> {
  const groups = new Map<string, InboxIssueItem[]>();
  for (const item of items) {
    const slug = repoSlug(item.repository_url);
    const bucket = groups.get(slug);
    if (bucket) {
      bucket.push(item);
    } else {
      groups.set(slug, [item]);
    }
  }
  return groups;
}

function relativeTime(iso: string | undefined): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diffMs = Date.now() - then;
  const mins = Math.round(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

type IssueLabel = { id?: number; name?: string; color?: string } | string;

function labelText(label: IssueLabel): string {
  return typeof label === 'string' ? label : (label?.name ?? '');
}

/**
 * E-08: the search items are enriched server-side (search.ts) with a top-level
 * `due_date`, but the `InboxIssueItem` hook type doesn't declare it — read it
 * via the structural `HasDueDate` marker.
 */
function dueDateOf(item: InboxIssueItem): string | undefined {
  return (item as InboxIssueItem & HasDueDate).due_date;
}

/**
 * Sort by due date ascending (soonest first); items without a valid due date
 * sink to the bottom. Stable-ish for equal keys (returns 0).
 */
function byDueDateAsc(a: InboxIssueItem, b: InboxIssueItem): number {
  const da = parseDueDate(dueDateOf(a));
  const db = parseDueDate(dueDateOf(b));
  if (da && db) return da.getTime() - db.getTime();
  if (da) return -1;
  if (db) return 1;
  return 0;
}

/**
 * One issue's card (v2.0.10 row 8: "they should instead lead to the TeamSync
 * equivalent if possible, resorting to a GitHub link if its the only option").
 *
 * The card opens the issue in TeamSync, in this tab, when its repo is a
 * project the caller can open: the project's Inbox tab with the issue open
 * (`/projects/<ref>?tab=inbox&issue=N`), where the issue view fades in. Which
 * project is a lazy check after the page has drawn, one lookup for every repo
 * on the page (components/links/link-checks.ts). Until it answers, and when
 * there is none, the card opens the issue on GitHub in a new tab.
 *
 * In the demo copy a card never points at GitHub: until its check answers it
 * is a plain card, and if there is no TeamSync page it stays one, which shows
 * Q9's demo toast when tapped. `inbox-card` is the release check's hook.
 */
function IssueCard({
  htmlUrl,
  accent,
  skelKey,
  children,
}: {
  htmlUrl: string;
  accent: string;
  skelKey: string;
  children: ReactNode;
}) {
  const hydrated = useHydrated();
  const demo = useIsDemo();
  const target = useMemo(() => {
    const t = parseGithubUrl(htmlUrl);
    return t?.kind === 'issue' ? t : null;
  }, [htmlUrl]);
  const [page, resolveNow] = useTeamSyncHref(htmlUrl, target);
  const common = { accent, className: 'block', 'data-skel': skelKey, 'data-testid': 'inbox-card' };

  if (!hydrated) {
    return (
      <SurfaceCard as="a" {...common} data-link="pending">
        {children}
      </SurfaceCard>
    );
  }
  if (page) {
    return (
      <SurfaceCard as={Link} href={page} prefetch={false} {...common} data-link="teamsync">
        {children}
      </SurfaceCard>
    );
  }
  if (!demo) {
    return (
      <SurfaceCard as="a" href={htmlUrl} target="_blank" rel="noopener noreferrer" {...common} data-link="github">
        {children}
      </SurfaceCard>
    );
  }
  const tap = () => void demoTap(page, resolveNow, DEMO_LINK_TOAST);
  return (
    <SurfaceCard
      as="div"
      role="button"
      tabIndex={0}
      {...common}
      data-link="demo-text"
      onClick={tap}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          tap();
        }
      }}
    >
      {children}
    </SurfaceCard>
  );
}

/**
 * @param initialData Optional SSR seed forwarded to useMyInbox. The /inbox
 *   server component pre-fetches the cross-project inbox and passes it here so
 *   the list paints on first byte without a client round-trip.
 */
export default function CrossProjectInbox({
  initialData,
}: {
  initialData?: MyInboxData | null;
} = {}) {
  // Demo copy: GitHub is off, so this list says so.
  const { data, loading, error, refresh } = useMyInbox(initialData);
  // E-08: default order is the API's "recently updated"; users can re-sort by
  // due date (soonest first, undated last).
  const [sortByDue, setSortByDue] = useState(false);
  // "Today" computed at render for the overdue comparison.
  const now = new Date();

  const hasItems = Boolean(data && data.items.length > 0);

  return (
    <section>
      <div className="flex items-center justify-between mb-3" data-skel="inbox-issues-heading">
        <h2
          style={{ color: '#EFECE7' }}
          className="text-xs uppercase tracking-widest font-semibold"
        >
          Issues assigned to me
        </h2>
        {hasItems && (
          <button
            type="button"
            onClick={() => setSortByDue((v) => !v)}
            aria-pressed={sortByDue}
            className="text-[10px]/[14px] uppercase tracking-widest"
            style={{ color: sortByDue ? '#EFECE7' : '#A39C8F' }}
          >
            Sort: {sortByDue ? 'due date' : 'recent'}
          </button>
        )}
      </div>

      {/* Row 10 (v2.0.10): the issue cards' skeleton while it loads, crossfading
          to the list (or its message) in 120 ms. */}
      <SkeletonSwap loading={loading} skeleton={<IssueGroupsSkeleton />}>
      {error === 'no_github' ? (
        <p style={{ color: '#A39C8F' }} className="text-xs">
          {/* Never in the demo copy, whose inbox reads its own repos and needs no
              GitHub connection. */}
          This list shows GitHub issues, and this account has no GitHub connection. Sign out, then sign in
          with GitHub again to connect it.
        </p>
      ) : error === 'session_expired' ? (
        <p style={{ color: '#D9534F' }} className="text-xs">
          Session expired — sign in again
        </p>
      ) : error === 'load_failed' ? (
        <p style={{ color: '#A39C8F' }} className="text-xs">
          Failed to load.{' '}
          <button
            onClick={refresh}
            className="underline"
            style={{ color: '#EFECE7' }}
          >
            Retry
          </button>
        </p>
      ) : data && data.items.length === 0 ? (
        <p
          style={{ color: '#A39C8F' }}
          className="text-xs uppercase tracking-widest py-4"
        >
          No issues assigned to you
        </p>
      ) : data && data.items.length > 0 ? (
        <div className={CARD_GROUPS_CLASS}>
          {Array.from(groupByRepo(data.items).entries()).map(([slug, items], groupIndex, groups) => {
            const rows = sortByDue ? [...items].sort(byDueDateAsc) : items;
            // A repo's accent comes from its name, so it keeps its color here,
            // on the project's Inbox tab and across visits; a group that would
            // match the one above it takes the next accent (accentsForList).
            const accent = accentsForList(groups.map(([s]) => s))[groupIndex];
            return (
            <div key={slug} data-repo-group={slug} data-accent={accent.edge} data-skel={`inbox-group-${groupIndex}`}>
              <h3 className={GROUP_HEADING_CLASS}>
                <AccentChip accent={accent}>{slug}</AccentChip>
              </h3>
              <div className={CARD_STACK_CLASS}>
                {rows.map((item, itemIndex) => {
                  const dueLabel = formatDueDate(dueDateOf(item));
                  const overdue = isOverdue(dueDateOf(item), now);
                  const pill = overdue ? PILL_TOKENS.overdue : PILL_TOKENS.neutral;
                  const labels = (item.labels ?? [])
                    .map((label, i) => ({ text: labelText(label), i }))
                    .filter((l) => l.text);
                  return (
                  <IssueCard
                    key={item.html_url}
                    htmlUrl={item.html_url}
                    accent={accent.edge}
                    skelKey={`inbox-issue-${groupIndex}-${itemIndex}`}
                  >
                    <span
                      style={{ color: CARD_TEXT.primary }}
                      className="text-sm leading-snug block"
                    >
                      {item.title}
                    </span>
                    {dueLabel || item.updated_at || labels.length > 0 ? (
                      <span className="flex flex-wrap items-center gap-1.5 mt-2">
                        {dueLabel ? (
                          <span
                            className={`${PILL_CLASS} text-[11px]/[16px]`}
                            style={{
                              color: pill.fg,
                              backgroundColor: pill.bg,
                              borderColor: pill.border,
                            }}
                          >
                            {overdue ? 'Overdue' : 'Due'} {dueLabel}
                          </span>
                        ) : null}
                        {item.updated_at ? (
                          <span
                            style={{ color: CARD_TEXT.muted }}
                            className="text-xs whitespace-nowrap"
                          >
                            {relativeTime(item.updated_at)}
                          </span>
                        ) : null}
                        {labels.map(({ text, i }) => (
                          <span
                            key={`${text}-${i}`}
                            className={`${PILL_CLASS} text-[10px]/[16px] uppercase tracking-widest`}
                            style={{
                              color: PILL_TOKENS.neutral.fg,
                              backgroundColor: PILL_TOKENS.neutral.bg,
                              borderColor: PILL_TOKENS.neutral.border,
                            }}
                          >
                            {text}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </IssueCard>
                  );
                })}
              </div>
            </div>
            );
          })}

          {data.truncated ? (
            <p style={{ color: '#A39C8F' }} className="text-xs">
              Showing newest 100 of {data.total_count}. Filter by repo to refine.
            </p>
          ) : null}
        </div>
      ) : null}
      </SkeletonSwap>
    </section>
  );
}
