// @vitest-environment jsdom
/**
 * NotificationCard / NotificationList / NotificationDrawer: the notifications
 * in the shared SurfaceCard.
 *
 *   - unread and read render differently, and not only in the border: the
 *     surface, the edge, the shadow and the title all change;
 *   - the actor, the project and the time are laid out the same way on every
 *     card (avatar, title, then project chip + time);
 *   - behavior is unchanged: click marks read and navigates, the hover actions
 *     keep their aria-labels and handlers;
 *   - the drawer's cards use the panel surfaces, the /inbox page's the page ones.
 *
 * No jest-dom matchers in this repo: plain truthy/equality assertions.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: vi.fn() }));

import NotificationCard, { notificationParts } from './NotificationCard';
import NotificationList from './NotificationList';
import NotificationDrawer from './NotificationDrawer';
import { useNotifications, type NotificationItem } from '@/hooks/useNotifications';
import { accentFor, SURFACE_TOKENS, UNREAD_EDGE } from '@/components/ui/SurfaceCard';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function notification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    _id: 'n1',
    type: 'thread_reply',
    title: 'Ada Brightwater replied to a thread in Onboarding Redesign',
    body: 'Much clearer.',
    read: false,
    dismissed: false,
    action_url: '/projects/p1?thread=t1',
    created_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
    actor_id: 'a1',
    project_id: 'p1',
    ...overrides,
  };
}

function cardOf(title: string): HTMLElement {
  return screen.getByText(title).closest('[data-surface-card]') as HTMLElement;
}

describe('NotificationCard: unread vs read', () => {
  it('renders unread and read differently, not only in the border', () => {
    render(
      <>
        <NotificationCard
          notification={notification({ _id: 'u', title: 'Ada Brightwater mentioned you in Billing Service' })}
          onMarkRead={vi.fn()}
          onDismiss={vi.fn()}
        />
        <NotificationCard
          notification={notification({ _id: 'r', read: true, title: 'Theo Marlowe replied to a thread in Billing Service' })}
          onMarkRead={vi.fn()}
          onDismiss={vi.fn()}
        />
      </>,
    );
    const unread = cardOf('Ada Brightwater mentioned you in Billing Service');
    const read = cardOf('Theo Marlowe replied to a thread in Billing Service');

    expect(unread.getAttribute('data-read')).toBe('false');
    expect(read.getAttribute('data-read')).toBe('true');

    // A brighter surface for unread, the quiet one for read.
    expect(unread.getAttribute('data-tone')).toBe('bright');
    expect(read.getAttribute('data-tone')).toBe('quiet');
    expect(unread.style.getPropertyValue('--card-bg')).toBe(SURFACE_TOKENS.page.bright.bg);
    expect(read.style.getPropertyValue('--card-bg')).toBe(SURFACE_TOKENS.page.quiet.bg);
    expect(unread.style.getPropertyValue('--card-bg')).not.toBe(read.style.getPropertyValue('--card-bg'));

    // An accent edge (and a shadow) on unread; read is flat with no edge.
    expect(unread.getAttribute('data-accent')).toBe(UNREAD_EDGE);
    expect(unread.style.boxShadow).toContain(`inset 3px 0 0 0 ${UNREAD_EDGE}`);
    expect(read.hasAttribute('data-accent')).toBe(false);
    expect(read.style.boxShadow).toBe('none');

    // The title: ivory and heavier when unread, stone when read.
    const unreadTitle = within(unread).getByText('Ada Brightwater mentioned you in Billing Service');
    const readTitle = within(read).getByText('Theo Marlowe replied to a thread in Billing Service');
    expect(unreadTitle.style.color).toBe('rgb(239, 236, 231)');
    expect(readTitle.style.color).toBe('rgb(163, 156, 143)');
    expect(unreadTitle.style.fontWeight).toBe('500');
    expect(readTitle.style.fontWeight).toBe('400');
  });

  it('lays out the actor, the project and the time the same way on every card', () => {
    render(
      <NotificationCard notification={notification()} onMarkRead={vi.fn()} onDismiss={vi.fn()} />,
    );
    const card = cardOf('Ada Brightwater replied to a thread in Onboarding Redesign');
    // Actor: initials in the avatar (decorative; the title names them).
    const avatar = card.querySelector('[data-notification-avatar]') as HTMLElement;
    expect(avatar.textContent).toBe('AB');
    expect(avatar.getAttribute('aria-hidden')).toBe('true');
    // Project: a chip in the project's accent.
    const chip = within(card).getByText('Onboarding Redesign').closest('[data-accent-chip]') as HTMLElement;
    expect(chip.getAttribute('data-accent')).toBe(accentFor('Onboarding Redesign').edge);
    // Time: after the chip, in the same row.
    const time = within(card).getByText('2h ago');
    expect(time.parentElement).toBe(chip.parentElement);
    expect(chip.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows a bell and no chip when the title names no actor or project', () => {
    render(
      <NotificationCard
        notification={notification({ type: 'digest_ready', title: 'Your morning digest is ready', actor_id: null, project_id: null })}
        onMarkRead={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    const card = cardOf('Your morning digest is ready');
    const avatar = card.querySelector('[data-notification-avatar]') as HTMLElement;
    expect(avatar.querySelector('svg')).toBeTruthy();
    expect(card.querySelector('[data-accent-chip]')).toBeNull();
    expect(within(card).getByText('2h ago')).toBeTruthy();
  });

  it('reads the actor and the project from the title shapes the server writes', () => {
    expect(notificationParts('Ada Brightwater replied to a thread in Onboarding Redesign')).toEqual({ actor: 'Ada Brightwater', project: 'Onboarding Redesign' });
    expect(notificationParts('Jonah Vell mentioned you in Harbor Mobile 2.0')).toEqual({ actor: 'Jonah Vell', project: 'Harbor Mobile 2.0' });
    expect(notificationParts('Mira Okafor posted a thread in Plans in Progress')).toEqual({ actor: 'Mira Okafor', project: 'Plans in Progress' });
    expect(notificationParts('New activity detected in Billing Service')).toEqual({ project: 'Billing Service' });
    expect(notificationParts('You were added to Harbor Mobile 2.0')).toEqual({ project: 'Harbor Mobile 2.0' });
    expect(notificationParts('Your morning digest is ready')).toEqual({});
  });
});

describe('NotificationCard: behavior unchanged', () => {
  it('clicking an unread card marks it read and navigates', () => {
    const onMarkRead = vi.fn().mockResolvedValue(undefined);
    const onNavigate = vi.fn();
    render(
      <NotificationCard notification={notification()} onMarkRead={onMarkRead} onDismiss={vi.fn()} onNavigate={onNavigate} />,
    );
    fireEvent.click(cardOf('Ada Brightwater replied to a thread in Onboarding Redesign'));
    expect(onMarkRead).toHaveBeenCalledWith('n1');
    expect(onNavigate).toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/projects/p1?thread=t1');
  });

  it('clicking a read card navigates without marking it again', () => {
    const onMarkRead = vi.fn().mockResolvedValue(undefined);
    render(
      <NotificationCard notification={notification({ read: true })} onMarkRead={onMarkRead} onDismiss={vi.fn()} />,
    );
    fireEvent.click(cardOf('Ada Brightwater replied to a thread in Onboarding Redesign'));
    expect(onMarkRead).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/projects/p1?thread=t1');
  });

  it('the hover actions keep their labels and do not navigate', () => {
    const onMarkRead = vi.fn().mockResolvedValue(undefined);
    const onDismiss = vi.fn().mockResolvedValue(undefined);
    render(<NotificationCard notification={notification()} onMarkRead={onMarkRead} onDismiss={onDismiss} />);
    const card = cardOf('Ada Brightwater replied to a thread in Onboarding Redesign');
    expect(screen.queryByRole('button', { name: 'Mark as read' })).toBeNull();
    fireEvent.mouseEnter(card);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(onMarkRead).toHaveBeenCalledWith('n1');
    expect(onDismiss).toHaveBeenCalledWith('n1');
    expect(push).not.toHaveBeenCalled();
  });
});

describe('NotificationList / NotificationDrawer: the card stack', () => {
  function mockList(items: NotificationItem[]) {
    (useNotifications as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      notifications: items,
      tab: 'all',
      setTab: vi.fn(),
      markRead: vi.fn(),
      dismiss: vi.fn(),
      markAllRead: vi.fn(),
      isLoading: false,
    });
  }

  it('renders every notification in its own card, on the page surfaces by default', () => {
    mockList([
      notification({ _id: 'a', title: 'Ada Brightwater replied to a thread in Onboarding Redesign' }),
      notification({ _id: 'b', read: true, title: 'New activity detected in Billing Service' }),
    ]);
    render(<NotificationList accountId="acc-1" />);
    const a = cardOf('Ada Brightwater replied to a thread in Onboarding Redesign');
    const b = cardOf('New activity detected in Billing Service');
    expect(a).not.toBe(b);
    expect(a.getAttribute('data-context')).toBe('page');
    expect(b.getAttribute('data-context')).toBe('page');
    // Same 8 px between cards as the inbox lists (gap-2 there). Here each card
    // sits in its own row, which closes when the card leaves (v2.0.10 row 5c),
    // so the 8 px is the row's bottom padding and a closed row leaves no gap.
    const rowA = a.closest('[data-notification-row]') as HTMLElement;
    const rowB = b.closest('[data-notification-row]') as HTMLElement;
    expect(rowA).not.toBe(rowB);
    expect(rowA.parentElement).toBe(rowB.parentElement);
    expect(a.parentElement?.className).toContain('pb-2');
    expect(b.parentElement?.className).toContain('pb-2');
  });

  it('the drawer puts its cards on the panel surfaces', () => {
    mockList([
      notification({ _id: 'a', title: 'Ada Brightwater replied to a thread in Onboarding Redesign' }),
      notification({ _id: 'b', read: true, title: 'New activity detected in Billing Service' }),
    ]);
    render(<NotificationDrawer accountId="acc-1" open onClose={vi.fn()} autoLoad />);
    const unread = cardOf('Ada Brightwater replied to a thread in Onboarding Redesign');
    const read = cardOf('New activity detected in Billing Service');
    expect(unread.getAttribute('data-context')).toBe('panel');
    expect(unread.style.getPropertyValue('--card-bg')).toBe(SURFACE_TOKENS.panel.bright.bg);
    expect(read.style.getPropertyValue('--card-bg')).toBe(SURFACE_TOKENS.panel.quiet.bg);
  });
});

describe('NotificationCard: keyboard', () => {
  const title = 'Ada Brightwater replied to a thread in Onboarding Redesign';

  it('is reachable with Tab and shows the card focus ring, like the inbox cards', () => {
    render(<NotificationCard notification={notification()} onMarkRead={vi.fn().mockResolvedValue(undefined)} onDismiss={vi.fn()} />);
    const card = cardOf(title);
    expect(card.getAttribute('tabindex')).toBe('0');
    expect(card.getAttribute('role')).toBe('button');
    expect(card.className).toContain('focus-visible:outline');
    card.focus();
    expect(document.activeElement).toBe(card);
  });

  it('Enter or Space opens it: marks it read and navigates', () => {
    for (const key of ['Enter', ' ']) {
      const onMarkRead = vi.fn().mockResolvedValue(undefined);
      render(<NotificationCard notification={notification()} onMarkRead={onMarkRead} onDismiss={vi.fn()} />);
      fireEvent.keyDown(cardOf(title), { key });
      expect(onMarkRead, key).toHaveBeenCalledWith('n1');
      expect(push, key).toHaveBeenCalledWith('/projects/p1?thread=t1');
      cleanup();
      push.mockClear();
    }
  });

  it('shows the read and dismiss buttons while focus is on the card, and keeps them while focus is inside it', () => {
    render(<NotificationCard notification={notification()} onMarkRead={vi.fn().mockResolvedValue(undefined)} onDismiss={vi.fn()} />);
    const card = cardOf(title);
    expect(screen.queryByRole('button', { name: 'Mark as read' })).toBeNull();
    fireEvent.focus(card);
    const markRead = screen.getByRole('button', { name: 'Mark as read' });
    fireEvent.blur(card, { relatedTarget: markRead });
    expect(screen.getByRole('button', { name: 'Dismiss notification' })).toBeTruthy();
    // A key pressed on an inner button does not open the card.
    fireEvent.keyDown(markRead, { key: 'Enter' });
    expect(push).not.toHaveBeenCalled();
    fireEvent.blur(card, { relatedTarget: document.body });
    expect(screen.queryByRole('button', { name: 'Mark as read' })).toBeNull();
  });
});
