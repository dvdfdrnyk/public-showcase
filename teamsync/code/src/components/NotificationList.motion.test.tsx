// @vitest-environment jsdom
/**
 * Row 5c (v2.0.10): the notifications drawer and list.
 *
 *   - a refetch keeps the list (no swap to the skeleton); a tab change still
 *     loads, and the first load shows row 10's cards skeleton;
 *   - on the Unread tab a card marked read (and a dismissed card, and Mark all
 *     read) fades while its space closes, then is gone; under reduced motion
 *     it is gone at once; All keeps a read card in place;
 *   - the empty line comes after the last card has left;
 *   - one tab underline slides to the active tab;
 *   - the drawer is on the shared overlay: its test hooks, inert while closed,
 *     and the "Mark all read" confirmation portaled over the whole page, which
 *     takes Escape first.
 *
 * No jest-dom matchers in this repo: plain truthy/equality assertions.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import NotificationList from './NotificationList';
import NotificationDrawer from './NotificationDrawer';
import { useNotifications, type NotificationItem } from '@/hooks/useNotifications';
import { resetOverlayStackForTests } from './ui/overlay-stack';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { DURATION } from '@/lib/motion';

function note(id: string, over: Partial<NotificationItem> = {}): NotificationItem {
  return {
    _id: id,
    type: 'thread_reply',
    title: `Note ${id}`,
    body: '',
    read: false,
    dismissed: false,
    action_url: null,
    created_at: new Date().toISOString(),
    actor_id: null,
    project_id: null,
    ...over,
  };
}

/** A fake API: the list by tab, read and dismiss that change it, and the count. */
function fakeApi(initial: NotificationItem[]) {
  let items = initial.map((n) => ({ ...n }));
  const calls: string[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
    if (url.includes('/count')) return json({ count: items.filter((n) => !n.read && !n.dismissed).length });
    const read = url.match(/\/api\/notifications\/(\w+)\/read/);
    if (read) {
      items = items.map((n) => (n._id === read[1] ? { ...n, read: true } : n));
      return json({});
    }
    const dismissed = url.match(/\/api\/notifications\/(\w+)\/dismiss/);
    if (dismissed) {
      items = items.map((n) => (n._id === dismissed[1] ? { ...n, dismissed: true } : n));
      return json({});
    }
    if (url.includes('/read-all')) {
      items = items.map((n) => ({ ...n, read: true }));
      return json({});
    }
    const params = new URL(url, 'http://x').searchParams;
    let list = items.filter((n) => (params.get('tab') === 'dismissed' ? n.dismissed : !n.dismissed));
    if (params.get('read') === 'false') list = list.filter((n) => !n.read);
    return json({ notifications: list });
  });
  return { fetchMock, calls };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});

afterEach(() => {
  cleanup();
  resetOverlayStackForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

function rowOf(title: string): HTMLElement | null {
  return (screen.queryByText(title)?.closest('[data-notification-row]') as HTMLElement | null) ?? null;
}

describe('useNotifications: a refetch keeps the list', () => {
  it('loads on first fetch and on a tab change, but not on a refetch', async () => {
    const { fetchMock } = fakeApi([note('a'), note('b')]);
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNotifications('acc1'));
    expect(result.current.isLoading).toBe(true);
    await flush();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.notifications.map((n) => n._id)).toEqual(['a', 'b']);

    act(() => result.current.refetch());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.notifications.length).toBe(2);
    await flush();
    expect(result.current.isLoading).toBe(false);

    act(() => result.current.setTab('unread'));
    expect(result.current.isLoading).toBe(true);
    await flush();
    expect(result.current.isLoading).toBe(false);
  });

  it('on the Unread tab, mark read and Mark all read take cards out at once; on All they stay, read', async () => {
    const { fetchMock } = fakeApi([note('a'), note('b'), note('c')]);
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNotifications('acc1'));
    await flush();
    act(() => {
      void result.current.markRead('a');
    });
    expect(result.current.notifications.find((n) => n._id === 'a')?.read).toBe(true);
    await flush();

    act(() => result.current.setTab('unread'));
    await flush();
    expect(result.current.notifications.map((n) => n._id)).toEqual(['b', 'c']);
    act(() => {
      void result.current.markRead('b');
    });
    expect(result.current.notifications.map((n) => n._id)).toEqual(['c']);
    await flush();
    act(() => {
      void result.current.markAllRead();
    });
    expect(result.current.notifications).toEqual([]);
  });
});

describe('NotificationList: a card that leaves fades and its space closes', () => {
  async function renderList(items: NotificationItem[]) {
    const api = fakeApi(items);
    vi.stubGlobal('fetch', api.fetchMock);
    render(<NotificationList accountId="acc1" context="panel" />);
    await flush();
    return api;
  }

  it('Unread tab, with motion: the card stays in place, leaving, for 150 ms, then is gone', async () => {
    setReducedMotion(false);
    await renderList([note('a'), note('b')]);
    fireEvent.click(screen.getByRole('button', { name: 'UNREAD' }));
    await flush();
    expect(rowOf('Note a')).toBeTruthy();

    fireEvent.click(screen.getByText('Note a'));
    const row = rowOf('Note a')!;
    expect(row.getAttribute('data-leaving')).toBe('true');
    expect(row.hasAttribute('inert')).toBe(true);
    // One motion on the row: it fades while its height closes, 150 ms each.
    expect(row.style.gridTemplateRows).toBe('0fr');
    expect(row.style.opacity).toBe('0');
    expect(row.style.transition).toBe(
      'grid-template-rows var(--motion-base) var(--motion-ease-css-in-out), opacity var(--motion-base) var(--motion-ease-css-in-out)',
    );
    expect(rowOf('Note b')!.getAttribute('data-leaving')).toBeNull();
    // The refetch after the PATCH keeps the list: no swap to the skeleton
    // (row 10's skeleton is for a first load or a tab change only).
    await flush();
    expect(document.querySelector('.sk-swap[aria-busy]')).toBeNull();
    expect(rowOf('Note b')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(DURATION.base);
    });
    expect(rowOf('Note a')).toBeNull();
    expect(rowOf('Note b')).toBeTruthy();
  });

  it('Mark all read on Unread: every card leaves together, then the empty line', async () => {
    setReducedMotion(false);
    await renderList([note('a'), note('b')]);
    fireEvent.click(screen.getByRole('button', { name: 'UNREAD' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    const dialog = screen.getByRole('dialog', { name: 'Mark all as read?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark all read' }));
    expect(rowOf('Note a')!.getAttribute('data-leaving')).toBe('true');
    expect(rowOf('Note b')!.getAttribute('data-leaving')).toBe('true');
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    await flush();
    act(() => {
      vi.advanceTimersByTime(DURATION.base);
    });
    expect(rowOf('Note a')).toBeNull();
    expect(screen.getByText('Nothing here yet')).toBeTruthy();
  });

  it('All tab: a card marked read stays where it is (as today)', async () => {
    setReducedMotion(false);
    await renderList([note('a'), note('b')]);
    fireEvent.click(screen.getByText('Note a'));
    await flush();
    act(() => {
      vi.advanceTimersByTime(DURATION.base);
    });
    expect(rowOf('Note a')!.getAttribute('data-leaving')).toBeNull();
  });

  it('reduced motion: a card that leaves is gone at once', async () => {
    await renderList([note('a'), note('b')]);
    fireEvent.click(screen.getByRole('button', { name: 'UNREAD' }));
    await flush();
    fireEvent.click(screen.getByText('Note a'));
    expect(rowOf('Note a')).toBeNull();
  });

  it('the first load shows the cards skeleton (row 10), then the list on the same stack box', async () => {
    const api = fakeApi([note('a')]);
    vi.stubGlobal('fetch', api.fetchMock);
    render(<NotificationList accountId="acc1" context="panel" />);
    expect(screen.getByTestId('notifications-skeleton')).toBeTruthy();
    expect(document.querySelector('.sk-swap[aria-busy]')).toBeTruthy();
    await flush();
    expect(screen.queryByTestId('notifications-skeleton')).toBeNull();
    expect(document.querySelector('.sk-swap[aria-busy]')).toBeNull();
    // The list carries the skeleton's data-skel key (lane B's 0 px check).
    expect(rowOf('Note a')!.closest('[data-skel="notifications-list"]')).toBeTruthy();
  });
});

describe('NotificationList: the tab underline slides', () => {
  it('one bar, moved to the clicked tab by transform and width, 150 ms CSS ease-in-out', async () => {
    const { fetchMock } = fakeApi([]);
    vi.stubGlobal('fetch', fetchMock);
    const offsets: Record<string, { left: number; width: number }> = {
      all: { left: 0, width: 30 },
      unread: { left: 46, width: 52 },
      mentions: { left: 114, width: 64 },
      dismissed: { left: 194, width: 70 },
    };
    const proto = HTMLElement.prototype;
    const left = vi.spyOn(proto, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return offsets[this.getAttribute('data-tab') ?? '']?.left ?? 0;
    });
    const width = vi.spyOn(proto, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return offsets[this.getAttribute('data-tab') ?? '']?.width ?? 0;
    });
    const height = vi.spyOn(proto, 'offsetHeight', 'get').mockReturnValue(18);
    render(<NotificationList accountId="acc1" context="panel" />);
    const bar = screen.getByTestId('tab-underline');
    expect(screen.getAllByTestId('tab-underline').length).toBe(1);
    expect(bar.style.width).toBe('30px');
    expect(bar.style.transform).toBe('translate(0px, 16px)');
    expect(bar.className).toContain('transition-[transform,width]');
    expect(bar.className).toContain('duration-(--motion-base)');
    expect(bar.className).toContain('ease-(--motion-ease-css-in-out)');

    fireEvent.click(screen.getByRole('button', { name: 'MENTIONS' }));
    expect(bar.style.width).toBe('64px');
    expect(bar.style.transform).toBe('translate(114px, 16px)');
    // Placed with motion after the first time (no inline "none").
    expect(bar.style.transition).toBe('');
    left.mockRestore();
    width.mockRestore();
    height.mockRestore();
  });
});

describe('NotificationDrawer on the shared overlay', () => {
  function renderDrawer(open: boolean, onClose = vi.fn()) {
    const { fetchMock } = fakeApi([note('a')]);
    vi.stubGlobal('fetch', fetchMock);
    const utils = render(<NotificationDrawer accountId="acc1" open={open} onClose={onClose} autoLoad />);
    return { ...utils, onClose };
  }

  it('has the drawer and backdrop test hooks, and is labelled by its title', () => {
    renderDrawer(true);
    const drawer = screen.getByTestId('notification-drawer');
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBe(drawer);
    expect(screen.getByTestId('notification-backdrop')).toBeTruthy();
    expect(drawer.className).toContain('translate-x');
  });

  it('stays mounted while closed, hidden and inert (its state is kept)', () => {
    renderDrawer(false);
    const drawer = screen.getByTestId('notification-drawer');
    const layer = drawer.closest('[data-overlay-layer]') as HTMLElement;
    expect(layer.hasAttribute('inert')).toBe(true);
    expect(layer.className).toContain('invisible');
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(false);
  });

  it('locks the page while open', () => {
    renderDrawer(true);
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(true);
  });

  it('"Mark all read" asks in a confirmation portaled over the whole page, which takes Escape first', async () => {
    const { onClose } = renderDrawer(true);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    const confirm = screen.getByRole('dialog', { name: 'Mark all as read?' });
    const drawer = screen.getByTestId('notification-drawer');
    expect(drawer.contains(confirm)).toBe(false);
    const confirmLayer = confirm.closest('[data-overlay-layer]') as HTMLElement;
    const drawerLayer = drawer.closest('[data-overlay-layer]') as HTMLElement;
    expect(Number(confirmLayer.style.zIndex)).toBeGreaterThan(Number(drawerLayer.style.zIndex));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Mark all as read?' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a backdrop click closes it', () => {
    const { onClose } = renderDrawer(true);
    fireEvent.click(screen.getByTestId('notification-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
