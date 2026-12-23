// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act, within } from '@testing-library/react';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { announceProfileUpdated } from '@/lib/profile-events';
import { DURATION } from '@/lib/motion';

/**
 * v2.0.10 batch 3, the header:
 * - row 2a, the user menu: a fade only, 100 ms on the snappy token; Escape
 *   and an outside click close it; not an overlay;
 * - B4, the phone menu and its ☰ icon: 200 ms, ease-out (the tokens);
 * - row 2b, the header avatar: the tag color with contrast initials, or the
 *   picture in a tag-colored ring; the first color with no fade, later ones
 *   fading over 150 ms on the CSS ease-in-out token; a profile saved in
 *   Settings reaches it without a reload.
 */

let pathname = '/projects';
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const requestNavigation = vi.fn((_href: string) => true);
vi.mock('@/lib/navigationGuard', () => ({ requestNavigation: (href: string) => requestNavigation(href) }));
vi.mock('@/components/NotificationDrawer', () => ({ default: () => null }));
vi.mock('@/hooks/useInboxNotifications', () => ({ useInboxNotifications: () => ({ items: [], unreadCount: 0 }) }));
vi.mock('@/hooks/useModuleInstalls', () => ({ useModuleInstalls: () => ({ modules: [], loading: false }) }));

vi.stubGlobal(
  'EventSource',
  class {
    addEventListener() {}
    removeEventListener() {}
    close() {}
  },
);

let me: Record<string, unknown> = {};
beforeEach(() => {
  pathname = '/projects';
  me = { _id: 'a1', name: 'Ada Brightwater', tag_color: '#1E3A8A', avatar_url: null };
  push.mockClear();
  requestNavigation.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') return Response.json({ user: me });
      if (url.endsWith('/notifications/count')) return Response.json({ count: 0 });
      return Response.json({});
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function renderShell() {
  const { default: AppShell } = await import('./AppShell');
  render(
    <AppShell>
      <p>page</p>
    </AppShell>,
  );
  return screen.getByTestId('header-avatar');
}

/** jsdom drops `var()` from inline shorthands, so the transition is read from the attribute. */
const transitionOf = (el: HTMLElement) => el.getAttribute('style') ?? '';

describe('the user menu (row 2a)', () => {
  it('fades in over 100 ms on the snappy token, and tells assistive tech it is open', async () => {
    setReducedMotion(false);
    const avatar = await renderShell();
    expect(screen.queryByTestId('user-menu')).toBeNull();
    expect(avatar.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(avatar);
    const menu = screen.getByTestId('user-menu');
    expect(avatar.getAttribute('aria-expanded')).toBe('true');
    expect(menu.className).toContain('transition-opacity duration-(--motion-quick) ease-(--motion-ease-snappy)');
    await waitFor(() => expect(menu.dataset.state).toBe('open'));
    expect(menu.className).toContain('opacity-100');
    // Not an overlay: no backdrop, nothing locked.
    expect(document.querySelector('[data-testid="overlay-backdrop"]')).toBeNull();
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(false);
  });

  it('fades out over the same 100 ms, out of reach while it goes, then unmounts', async () => {
    setReducedMotion(false);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    const avatar = await renderShell();
    fireEvent.click(avatar);
    act(() => vi.advanceTimersByTime(20));
    const menu = screen.getByTestId('user-menu');
    expect(menu.dataset.state).toBe('open');
    fireEvent.click(avatar);
    expect(menu.dataset.state).toBe('closing');
    expect(menu.className).toContain('opacity-0 pointer-events-none');
    expect(menu.hasAttribute('inert')).toBe(true);
    act(() => vi.advanceTimersByTime(DURATION.quick));
    expect(screen.queryByTestId('user-menu')).toBeNull();
  });

  it('closes on Escape and gives focus back to the avatar', async () => {
    const avatar = await renderShell();
    fireEvent.click(avatar);
    expect(screen.getByTestId('user-menu')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('user-menu')).toBeNull();
    expect(avatar.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(avatar);
  });

  it('closes on a click outside it, and stays open for a click inside it', async () => {
    const avatar = await renderShell();
    fireEvent.click(avatar);
    fireEvent.mouseDown(screen.getByTestId('user-menu'));
    expect(screen.getByTestId('user-menu')).toBeTruthy();
    fireEvent.mouseDown(screen.getByText('page'));
    expect(screen.queryByTestId('user-menu')).toBeNull();
  });

  it('its items still go through the navigation guard', async () => {
    const avatar = await renderShell();
    fireEvent.click(avatar);
    fireEvent.click(within(screen.getByTestId('user-menu')).getByRole('button', { name: 'Settings' }));
    expect(requestNavigation).toHaveBeenLastCalledWith('/settings');
    expect(push).toHaveBeenLastCalledWith('/settings');
    expect(screen.queryByTestId('user-menu')).toBeNull();
  });
});

describe('the phone menu and its icon (B4)', () => {
  it('run 200 ms on the ease-out token, the panel and all three icon lines', async () => {
    await renderShell();
    const panel = screen.getByTestId('app-menu');
    expect(panel.className).toContain('duration-(--motion-slow) ease-(--motion-ease-out)');
    expect(panel.className).not.toContain('duration-300');
    const lines = screen.getByTestId('app-menu-button').querySelectorAll('span[aria-hidden="true"]');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of [...lines].slice(0, 3)) {
      expect(line.className).toContain('duration-(--motion-slow) ease-(--motion-ease-out)');
      expect(line.className).not.toContain('duration-300');
    }
  });
});

describe('the header avatar (row 2b)', () => {
  it('starts as the placeholder, then shows the tag color at once with contrast initials', async () => {
    const avatar = await renderShell();
    expect(avatar.textContent).toBe('?');
    await waitFor(() => expect(avatar.style.backgroundColor).toBe('rgb(30, 58, 138)'));
    expect(avatar.textContent).toBe('AB');
    // Dark blue: light initials.
    expect(avatar.style.color).toBe('rgb(239, 236, 231)');
    // The first color has no fade.
    expect(transitionOf(avatar)).not.toContain('transition');
  });

  it('puts dark initials on a light color', async () => {
    me.tag_color = '#F59E0B';
    const avatar = await renderShell();
    await waitFor(() => expect(avatar.style.backgroundColor).toBe('rgb(245, 158, 11)'));
    expect(avatar.style.color).toBe('rgb(18, 18, 18)');
  });

  it('a profile saved in Settings reaches it at once; the color change fades over 150 ms, CSS ease-in-out', async () => {
    const avatar = await renderShell();
    await waitFor(() => expect(avatar.style.backgroundColor).toBe('rgb(30, 58, 138)'));
    act(() => announceProfileUpdated({ name: 'Grace Hopper', tag_color: '#F59E0B', avatar_url: null }));
    expect(avatar.style.backgroundColor).toBe('rgb(245, 158, 11)');
    expect(avatar.style.color).toBe('rgb(18, 18, 18)');
    expect(avatar.textContent).toBe('GH');
    expect(transitionOf(avatar)).toContain('background-color var(--motion-base) var(--motion-ease-css-in-out)');
    expect(transitionOf(avatar)).toContain('color var(--motion-base) var(--motion-ease-css-in-out)');
  });

  it('with a picture: the picture, in a ring of the tag color', async () => {
    me.avatar_url = 'https://avatars.githubusercontent.com/u/1?v=4';
    const avatar = await renderShell();
    const img = await waitFor(() => {
      const found = avatar.querySelector('img');
      expect(found).toBeTruthy();
      return found!;
    });
    expect(img.getAttribute('src')).toBe('https://avatars.githubusercontent.com/u/1?v=4');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.style.border).toBe('2px solid rgb(30, 58, 138)');
    expect(avatar.getAttribute('aria-label')).toBe('Open profile menu');

    // Removing the picture in Settings brings back the initials.
    act(() => announceProfileUpdated({ avatar_url: null }));
    expect(avatar.querySelector('img')).toBeNull();
    expect(avatar.textContent).toBe('AB');
  });

  it('keeps the placeholder when the account has no color yet', async () => {
    delete me.tag_color;
    const avatar = await renderShell();
    await waitFor(() => expect(avatar.textContent).toBe('AB'));
    expect(avatar.style.backgroundColor).toBe('rgb(46, 46, 46)');
    expect(avatar.style.color).toBe('rgb(239, 236, 231)');
  });
});
