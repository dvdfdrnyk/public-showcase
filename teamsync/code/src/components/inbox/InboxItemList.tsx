'use client';

/**
 * InboxItemList — list-of-cards renderer for the inbox (Phase 17 PC-03,
 * Plan 17-05). Analog: repo/InteractionsTimeline.tsx (array → per-item card).
 *
 * Display-only: receives `items` + `onSelect`. Each card shows title, a
 * status badge (open green / closed muted), up to 3 assignee avatars, label
 * chips, and a relative created-at label. Click → onSelect(issue_number).
 *
 * Each issue is a SurfaceCard (components/ui/SurfaceCard), the same card the
 * cross-project inbox and the notifications use. With `repo` set, the cards
 * sit under that repo's tinted AccentChip heading and carry its accent on
 * their left edge; the accent is picked from the repo name, so the repo has
 * the same color here as in "My Inbox".
 */

import type { InboxIssue } from '@/hooks/useInboxIssues';
import { type HasDueDate } from '@/lib/inbox/due-date';
import SurfaceCard, {
  AccentChip,
  accentFor,
  CARD_STACK_CLASS,
  CARD_TEXT,
  GROUP_HEADING_CLASS,
  PILL_CLASS,
  PILL_TOKENS,
  SURFACE_TOKENS,
} from '@/components/ui/SurfaceCard';
import InlineDueDateEdit from './InlineDueDateEdit';

interface InboxItemListProps {
  items: InboxIssue[];
  onSelect: (issueNumber: number) => void;
  /**
   * E-13: persist an inline due-date edit. `next` is a `YYYY-MM-DD` string
   * (set / reschedule) or `null` (clear). When omitted the due-date badge is
   * rendered read-only (no editor) — the inline editor only appears where the
   * write path is available.
   */
  onDueDateChange?: (issueNumber: number, next: string | null) => void;
  /**
   * The repo these issues belong to, as `owner/name`. When set, the cards are
   * grouped under a heading naming it, in the repo's accent. Optional: without
   * it the cards render without a heading or an accent edge.
   */
  repo?: string;
}

/**
 * E-08: the list rows carry `due_date` (extracted server-side in
 * `listIssues`), but the `InboxIssue` hook type doesn't declare it — read it via
 * the structural `HasDueDate` marker rather than mutating the shared hook type.
 */
function dueDateOf(item: InboxIssue): string | undefined {
  return (item as InboxIssue & HasDueDate).due_date;
}

const STATUS_COLORS: Record<InboxIssue['state'], string> = {
  open: '#70AD47',
  closed: '#A39C8F',
};

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diffMs = Date.now() - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 30) return `${diffD}d ago`;
  const diffMo = Math.floor(diffD / 30);
  return `${diffMo}mo ago`;
}

export default function InboxItemList({
  items,
  onSelect,
  onDueDateChange,
  repo,
}: InboxItemListProps) {
  if (items.length === 0) {
    return (
      <p
        style={{ color: '#A39C8F' }}
        className="text-xs uppercase tracking-widest py-8"
      >
        No open issues
      </p>
    );
  }

  // "Today" computed once per render for the overdue comparison (E-08).
  const now = new Date();
  const accent = repo ? accentFor(repo) : null;

  const cards = (
    <div className={CARD_STACK_CLASS}>
      {items.map((item) => {
        const dueDate = dueDateOf(item);
        return (
        <SurfaceCard
          as="button"
          key={item.issue_number}
          type="button"
          // Row 8 (v2.0.10): opens the issue in place; the release check's hook.
          data-testid="inbox-card"
          data-issue={item.issue_number}
          onClick={() => onSelect(item.issue_number)}
          accent={accent?.edge}
          className="flex w-full items-start justify-between gap-3 text-left"
        >
          <div className="min-w-0 flex flex-col gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="inline-block w-2 h-2 rounded-full flex-shrink-0"
                style={{ backgroundColor: STATUS_COLORS[item.state] }}
                aria-label={item.state}
              />
              <span
                className="text-sm truncate"
                style={{ color: CARD_TEXT.primary }}
              >
                {item.title}
              </span>
              <span
                className="text-xs flex-shrink-0"
                style={{ color: CARD_TEXT.muted }}
              >
                #{item.issue_number}
              </span>
            </div>
            {item.labels.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {item.labels.map((l) => (
                  <span
                    key={l.name}
                    className={`${PILL_CLASS} text-[10px]/[16px] uppercase tracking-widest`}
                    style={{
                      color: PILL_TOKENS.neutral.fg,
                      backgroundColor: PILL_TOKENS.neutral.bg,
                      // The label's own color stays as the pill's border.
                      borderColor: l.color ? `#${l.color}` : PILL_TOKENS.neutral.border,
                    }}
                  >
                    {l.name}
                  </span>
                ))}
              </div>
            )}
            {/* E-13: inline due-date edit. Read-only where no write handler is
                supplied; the "+ due date" affordance lets a dateless item be
                scheduled too. */}
            <div className="flex items-center">
              <InlineDueDateEdit
                dueDate={dueDate}
                state={item.state}
                now={now}
                editable={typeof onDueDateChange === 'function'}
                onSave={(next) => onDueDateChange?.(item.issue_number, next)}
                appearance="pill"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <div className="flex items-center -space-x-1">
              {item.assignees.slice(0, 3).map((a) => (
                <span
                  key={a.login}
                  title={a.login}
                  className="inline-block w-5 h-5 rounded-full border bg-[#2E2E2E] overflow-hidden"
                  // The ring matches the card so overlapping avatars read as cut-outs.
                  style={{ borderColor: SURFACE_TOKENS.page.base.bg }}
                >
                  {a.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- avatar thumbnail
                    <img
                      src={a.avatar_url}
                      alt={a.login}
                      width={20}
                      height={20}
                    />
                  ) : null}
                </span>
              ))}
            </div>
            <span
              className="text-xs whitespace-nowrap"
              style={{ color: CARD_TEXT.muted }}
            >
              {relativeTime(item.created_at)}
            </span>
          </div>
        </SurfaceCard>
        );
      })}
    </div>
  );

  if (!repo || !accent) return cards;

  return (
    <div data-repo-group={repo} data-accent={accent.edge}>
      <h3 className={GROUP_HEADING_CLASS}>
        <AccentChip accent={accent}>{repo}</AccentChip>
      </h3>
      {cards}
    </div>
  );
}
