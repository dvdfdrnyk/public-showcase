'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { NotificationItem } from '@/hooks/useNotifications';
import { requestNavigation } from '@/lib/navigationGuard';
import SurfaceCard, {
  AccentChip,
  accentFor,
  CARD_TEXT,
  UNREAD_EDGE,
  type SurfaceContext,
} from '@/components/ui/SurfaceCard';

interface NotificationCardProps {
  notification: NotificationItem;
  onMarkRead: (id: string) => Promise<void>;
  onDismiss: (id: string) => Promise<void>;
  onNavigate?: () => void;
  /**
   * What the card sits on: `panel` in the drawer (#232323), `page` on /inbox
   * (#121212). Picks the card surfaces one step off that background.
   */
  context?: SurfaceContext;
}

function relativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = now - then;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/**
 * The actor and the project, read from the title for display only. A
 * notification stores them as ids (actor_id, project_id); their names are in
 * the title the server wrote, e.g. "Ada Brightwater replied to a thread in
 * Onboarding Redesign" or "New activity detected in Billing Service". A title
 * of any other shape yields neither, and the card shows the title alone.
 */
export function notificationParts(title: string): { actor?: string; project?: string } {
  const withActor = /^(.+?) (?:replied to a thread|mentioned you|posted a thread) in (.+)$/.exec(title);
  if (withActor) return { actor: withActor[1], project: withActor[2] };
  const projectOnly = /^(?:New activity detected in|You were added to|You were removed from) (.+)$/.exec(title);
  if (projectOnly) return { project: projectOnly[1] };
  return {};
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

export default function NotificationCard({
  notification,
  onMarkRead,
  onDismiss,
  onNavigate,
  context = 'page',
}: NotificationCardProps) {
  const router = useRouter();
  const [hovered, setHovered] = useState(false);
  const [marking, setMarking] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const handleCardClick = () => {
    // markRead is optimistic — it updates the list + unread badge synchronously
    // BEFORE its network PATCH (see useNotifications.markRead). So fire it without
    // awaiting: navigation should feel instant, not stall on the round-trip.
    if (!notification.read) {
      void onMarkRead(notification._id).catch(() => {});
    }
    if (notification.action_url) {
      if (!requestNavigation(notification.action_url)) return;
      onNavigate?.();
      router.push(notification.action_url);
    }
  };

  // Eye icon: only mark as read — does not navigate or close the drawer
  const handleMarkRead = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (marking) return;
    setMarking(true);
    try {
      await onMarkRead(notification._id);
    } finally {
      setMarking(false);
    }
  };

  const handleDismiss = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dismissing) return;
    setDismissing(true);
    try {
      await onDismiss(notification._id);
    } finally {
      setDismissing(false);
    }
  };

  const unread = !notification.read;
  const { actor, project } = notificationParts(notification.title);

  // Unread: the brighter surface, a drop shadow and an ivory left edge, with
  // the title in ivory at medium weight. Read: the quiet, flat surface, no
  // edge, the title in stone. Contrast for both is in SurfaceCard's header.
  return (
    <SurfaceCard
      tone={unread ? 'bright' : 'quiet'}
      context={context}
      accent={unread ? UNREAD_EDGE : null}
      data-read={unread ? 'false' : 'true'}
      className="flex items-start gap-3 cursor-pointer"
      // Keyboard: Tab reaches the card (with the card's focus ring, as the
      // inbox cards have), Enter or Space opens it, and the read and dismiss
      // buttons show while focus is on the card or inside it, as on hover.
      role="button"
      tabIndex={0}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
      onFocus={() => setHovered(true)}
      onBlur={(e: React.FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHovered(false);
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={(e: React.MouseEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(document.activeElement)) setHovered(false);
      }}
      onClick={handleCardClick}
    >
      {/* Who: the actor's initials, or a bell for a notification without one
          (the title already names the actor, so this is decorative). */}
      <span
        aria-hidden="true"
        data-notification-avatar=""
        className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[10px]/[14px] font-semibold tracking-wide"
        style={{
          backgroundColor: unread ? '#3A3A3A' : '#262626',
          color: unread ? CARD_TEXT.primary : CARD_TEXT.muted,
        }}
      >
        {actor ? (
          initials(actor)
        ) : (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        )}
      </span>

      {/* What, where and when: title, body, then the project chip and the time. */}
      <div className="flex-1 min-w-0">
        <p
          className="text-sm leading-snug"
          style={{
            color: unread ? CARD_TEXT.primary : CARD_TEXT.muted,
            fontWeight: unread ? 500 : 400,
          }}
        >
          {notification.title}
        </p>
        {notification.body ? (
          <p className="text-xs mt-0.5 truncate" style={{ color: CARD_TEXT.muted }}>
            {notification.body}
          </p>
        ) : null}
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          {project ? (
            <AccentChip accent={accentFor(project)} size="sm">
              <span className="min-w-0 truncate">{project}</span>
            </AccentChip>
          ) : null}
          <p className="text-xs whitespace-nowrap" style={{ color: CARD_TEXT.muted }}>
            {relativeTime(notification.created_at)}
          </p>
        </div>
      </div>

      {/* Hover actions — eye + trash stacked vertically */}
      {hovered ? (
        <div className="flex flex-col gap-2 flex-shrink-0" style={{ paddingTop: '2px' }}>
          {/* Eye icon — toggle read */}
          <button
            aria-label={notification.read ? 'Mark as unread' : 'Mark as read'}
            onClick={handleMarkRead}
            disabled={marking}
            className="w-6 h-6 flex items-center justify-center"
            style={{ color: '#A39C8F', opacity: marking ? 0.4 : 1, cursor: marking ? 'default' : 'pointer' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {notification.read ? (
                <>
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                  <line x1="1" y1="1" x2="23" y2="23"/>
                </>
              ) : (
                <>
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                  <circle cx="12" cy="12" r="3"/>
                </>
              )}
            </svg>
          </button>

          {/* Trash icon — dismiss */}
          <button
            aria-label="Dismiss notification"
            onClick={handleDismiss}
            disabled={dismissing}
            className="w-6 h-6 flex items-center justify-center"
            style={{ color: '#A39C8F', opacity: dismissing ? 0.4 : 1, cursor: dismissing ? 'default' : 'pointer' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
              <path d="M10 11v6"/>
              <path d="M14 11v6"/>
              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
            </svg>
          </button>
        </div>
      ) : (
        <div className="w-6 flex-shrink-0" />
      )}
    </SurfaceCard>
  );
}
