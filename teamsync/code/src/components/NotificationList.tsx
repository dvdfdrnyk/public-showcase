'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import NotificationCard from './NotificationCard';
import ConfirmDialog from './ConfirmDialog';
import { useNotifications, type NotificationItem, type NotificationTab } from '@/hooks/useNotifications';
import type { SurfaceContext } from '@/components/ui/SurfaceCard';
import { DURATION, motionMs } from '@/lib/motion';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import { NotificationCardsSkeleton } from '@/components/inbox/InboxSkeleton';

interface NotificationListProps {
  accountId: string;
  onNavigate?: () => void;
  onCountChange?: (count: number) => void;
  /**
   * Gates the hook's count + list fetches. The always-mounted drawer passes
   * `false` while it has never been opened so no notifications are fetched until
   * the user first opens it; AppShell's poll owns the badge in the meantime.
   */
  autoLoad?: boolean;
  /**
   * What the list sits on: `panel` in the drawer (#232323), `page` (default)
   * on /inbox (#121212). The cards take their surfaces from it.
   */
  context?: SurfaceContext;
}

const TABS: { label: string; value: NotificationTab }[] = [
  { label: 'ALL', value: 'all' },
  { label: 'UNREAD', value: 'unread' },
  { label: 'MENTIONS', value: 'mentions' },
  { label: 'DISMISSED', value: 'dismissed' },
];

/** One row of the list: a card, or one that is leaving (fading out while its space closes). */
interface Row {
  item: NotificationItem;
  /** Set while it leaves: the removal it left in (for the timer that drops it). */
  leftIn: number | null;
}

/**
 * The cards on screen: the current ones, plus any that just left the list,
 * kept where they were while they fade and their space closes (row 5c:
 * "a card marked read fades and its space closes"). Under reduced motion a
 * card that leaves is gone at once.
 */
function useLeavingRows(items: NotificationItem[], exitMs: number): Row[] {
  const [prevItems, setPrevItems] = useState(items);
  const [rows, setRows] = useState<Row[]>(() => items.map((item) => ({ item, leftIn: null })));
  const [removal, setRemoval] = useState(0);

  let current = rows;
  if (items !== prevItems) {
    setPrevItems(items);
    const animate = motionMs(exitMs) > 0;
    const next = new Map(items.map((item) => [item._id, item]));
    const merged: Row[] = [];
    const placed = new Set<string>();
    const order = items.map((item) => item._id);
    let cursor = 0;
    const placeUpTo = (id: string) => {
      while (cursor < order.length) {
        const nextId = order[cursor++];
        if (!placed.has(nextId)) {
          placed.add(nextId);
          merged.push({ item: next.get(nextId)!, leftIn: null });
        }
        if (nextId === id) return;
      }
    };
    let left = false;
    for (const row of rows) {
      const id = row.item._id;
      if (next.has(id)) {
        placeUpTo(id);
      } else if (animate) {
        // Gone from the list: it stays in its place while it leaves.
        merged.push(row.leftIn === null ? { item: row.item, leftIn: removal + 1 } : row);
        if (row.leftIn === null) left = true;
      }
    }
    while (cursor < order.length) placeUpTo(order[cursor]);
    if (left) setRemoval(removal + 1);
    current = merged;
    setRows(merged);
  }

  // Drop the cards that have finished leaving.
  useEffect(() => {
    if (removal === 0) return;
    const timer = setTimeout(
      () => setRows((rs) => rs.filter((r) => r.leftIn === null || r.leftIn > removal)),
      motionMs(exitMs),
    );
    return () => clearTimeout(timer);
  }, [removal, exitMs]);

  return current;
}

/** A card's row: its height (grid rows) and its fade move together. */
const ROW_TRANSITION =
  'grid-template-rows var(--motion-base) var(--motion-ease-css-in-out), opacity var(--motion-base) var(--motion-ease-css-in-out)';
const ROW_SHOWN = Object.freeze({
  display: 'grid',
  gridTemplateRows: '1fr',
  opacity: 1,
  transition: ROW_TRANSITION,
});
const ROW_LEAVING = Object.freeze({
  display: 'grid',
  gridTemplateRows: '0fr',
  opacity: 0,
  transition: ROW_TRANSITION,
});

/**
 * The card stack. Each card sits in a row that fades while its height
 * closes (grid rows 1fr → 0fr), one 150 ms motion, CSS ease-in-out. The 8 px
 * between cards is each row's own bottom padding, so a closed row leaves no
 * gap.
 */
function NotificationRows({
  items,
  tab,
  context,
  onMarkRead,
  onDismiss,
  onNavigate,
}: {
  items: NotificationItem[];
  tab: NotificationTab;
  context: SurfaceContext;
  onMarkRead: (id: string) => Promise<void>;
  onDismiss: (id: string) => Promise<void>;
  onNavigate?: () => void;
}) {
  const rows = useLeavingRows(items, DURATION.base);
  // The empty line comes once the last card has finished leaving.
  if (rows.length === 0) return <EmptyLine tab={tab} />;
  return (
    // The same cards and spacing as the inbox lists; in the drawer the
    // stack is inset from the panel's edges. Its skeleton
    // (NotificationCardsSkeleton) draws the same box: `gap-2` plus `p-3`/`py-3`
    // there, each row's `pb-2` plus the `pb-1` here.
    <div
      className={`flex flex-col ${context === 'panel' ? 'px-3 pt-3 pb-1' : 'pt-3 pb-1'}`}
      data-skel="notifications-list"
    >
      {rows.map(({ item, leftIn }) => {
        const leaving = leftIn !== null;
        return (
          <div
            key={item._id}
            data-notification-row=""
            data-leaving={leaving ? 'true' : undefined}
            inert={leaving}
            // One motion on one element: the row fades while its height
            // closes, both 150 ms, CSS ease-in-out, set in one style.
            style={leaving ? ROW_LEAVING : ROW_SHOWN}
          >
            <div className={`min-h-0 ${leaving ? 'overflow-hidden' : ''}`}>
              <div className="pb-2">
                <NotificationCard
                  notification={item}
                  onMarkRead={onMarkRead}
                  onDismiss={onDismiss}
                  onNavigate={onNavigate}
                  context={context}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The tab underline: one bar that slides to the active tab (row 5c), 150 ms,
 * CSS ease-in-out, placed by measuring the tab (the tabs wrap on phones, so it
 * moves down a row too). It is placed without motion the first time and
 * whenever the tabs change size (the fonts arriving, a resize).
 */
function useTabUnderline(tab: NotificationTab) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const tabRef = useRef(tab);
  const placedRef = useRef(false);

  const place = (animate: boolean) => {
    const bar = barRef.current;
    const tabs = tabsRef.current;
    if (!bar || !tabs) return;
    const button = tabs.querySelector<HTMLElement>(`[data-tab="${tabRef.current}"]`);
    if (!button) return;
    if (!animate) bar.style.transition = 'none';
    bar.style.width = `${button.offsetWidth}px`;
    bar.style.transform = `translate(${button.offsetLeft}px, ${button.offsetTop + button.offsetHeight - 2}px)`;
    if (!animate) {
      void bar.offsetWidth;
      bar.style.transition = '';
    }
  };

  useLayoutEffect(() => {
    tabRef.current = tab;
    place(placedRef.current);
    placedRef.current = true;
  }, [tab]);

  useEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => place(false));
    observer.observe(tabs);
    tabs.querySelectorAll('[data-tab]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return { tabsRef, barRef };
}

export default function NotificationList({
  accountId,
  onNavigate,
  onCountChange,
  autoLoad = true,
  context = 'page',
}: NotificationListProps) {
  const { notifications, tab, setTab, markRead, dismiss, markAllRead, isLoading } =
    useNotifications(accountId, onCountChange, { enabled: autoLoad });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { tabsRef, barRef } = useTabUnderline(tab);

  const handleMarkAllRead = async () => {
    setConfirmOpen(false);
    await markAllRead();
  };

  return (
    <div className="flex flex-col h-full">
      {/* Tab bar + mark-all-read */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b max-md:flex-wrap max-md:gap-x-4 max-md:gap-y-2"
        style={{ borderColor: '#2E2E2E' }}
        data-skel="notifications-tabs"
      >
        <div ref={tabsRef} className="relative flex gap-4 max-md:flex-wrap max-md:gap-y-2">
          {TABS.map((t) => (
            <button
              key={t.value}
              data-tab={t.value}
              onClick={() => setTab(t.value)}
              className="text-xs uppercase tracking-widest pb-0.5"
              style={{
                color: tab === t.value ? '#EFECE7' : '#A39C8F',
                // Every tab keeps the 2px line's space; the one bar below draws it.
                borderBottom: '2px solid transparent',
              }}
            >
              {t.label}
            </button>
          ))}
          <span
            ref={barRef}
            data-testid="tab-underline"
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-[2px] bg-[#EFECE7] transition-[transform,width] duration-(--motion-base) ease-(--motion-ease-css-in-out)"
          />
        </div>

        {tab !== 'dismissed' ? (
          <button
            onClick={() => setConfirmOpen(true)}
            className="text-xs uppercase tracking-widest max-md:whitespace-nowrap"
            style={{ color: '#A39C8F' }}
          >
            Mark all read
          </button>
        ) : null}
      </div>

      {/* Notification items. In the drawer the list scrolls without carrying
          on into the page (3b). */}
      <div className={`flex-1 overflow-y-auto ${context === 'panel' ? 'overscroll-contain' : ''}`}>
        {/* Row 10 (v2.0.10): the cards' skeleton while they load (the first
            load and a tab change; a refetch keeps the list, row 5c),
            crossfading to the list in 120 ms. Drawn without its own fade: on
            /inbox the page's ghost covers it, and the drawer slides in. */}
        <SkeletonSwap
          loading={isLoading}
          skeleton={<NotificationCardsSkeleton context={context} variant="under" />}
        >
          <NotificationRows
            // A new tab starts a new list: only removals within a tab animate.
            key={tab}
            items={notifications}
            tab={tab}
            context={context}
            onMarkRead={markRead}
            onDismiss={dismiss}
            onNavigate={onNavigate}
          />
        </SkeletonSwap>
      </div>

      {/* Confirm dialog for mark all read */}
      <ConfirmDialog
        isOpen={confirmOpen}
        title="Mark all as read?"
        message="This will mark all notifications as read and cannot be undone."
        confirmLabel="Mark all read"
        onConfirm={handleMarkAllRead}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

/** The empty list's line, shown once the last card has left. */
function EmptyLine({ tab }: { tab: NotificationTab }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
        {tab === 'dismissed' ? 'No dismissed notifications' : 'Nothing here yet'}
      </p>
    </div>
  );
}
