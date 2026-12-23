// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within, act } from '@testing-library/react';

/**
 * The phone menu (David, 2026-12-20): below md (768px) AppShell's nav turns
 * into a bar with the wordmark on the left and a menu button on the right;
 * the links, the bell's and the profile menu's items move into a dropdown
 * under the bar. jsdom applies no media queries, so these check the behavior
 * and the classes that split the two layouts; the layouts themselves were
 * checked in the browser at 320, 375, 768 and 1280px.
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
vi.mock('@/components/NotificationDrawer', () => ({
  default: ({ open }: { open: boolean }) => <div data-testid="drawer" data-open={String(open)} />,
}));
vi.mock('@/hooks/useInboxNotifications', () => ({ useInboxNotifications: () => ({ items: [], unreadCount: 0 }) }));
vi.mock('@/hooks/useModuleInstalls', () => ({
  useModuleInstalls: () => ({ modules: [{ module_id: 'org.example.guides', enabled: true }], loading: false }),
}));

vi.stubGlobal(
  'EventSource',
  class {
    onmessage = null;
    onerror = null;
    addEventListener() {}
    removeEventListener() {}
    close() {}
  },
);

let unread = 0;
beforeEach(() => {
  pathname = '/projects';
  unread = 0;
  push.mockClear();
  requestNavigation.mockClear();
  requestNavigation.mockImplementation(() => true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') return Response.json({ user: { _id: 'a1', name: 'Ada Brightwater' } });
      if (url === '/api/accounts/a1/notifications/count') return Response.json({ count: unread });
      return Response.json({});
    }),
  );
});
afterEach(() => cleanup());

async function renderShell() {
  const { default: AppShell } = await import('./AppShell');
  const view = render(
    <AppShell>
      <p>page</p>
    </AppShell>,
  );
  const button = screen.getByTestId('app-menu-button');
  const menu = screen.getByTestId('app-menu');
  return { AppShell, view, button, menu };
}

describe('the phone menu', () => {
  it('is a button on the right of the bar, for phones only; the bar keeps its links from md up', async () => {
    const { button, menu } = await renderShell();
    expect(button.className).toContain('md:hidden');
    expect(menu.className).toContain('md:hidden');
    // The bar's links, bell and avatar: hidden below md, as before from md up.
    const links = screen.getByRole('button', { name: 'Open notifications' }).parentElement!;
    expect(links.className).toContain('hidden md:flex');
    // The wordmark stays on one line.
    const home = screen.getAllByRole('link').find((a) => a.textContent === 'team-sync')!;
    expect(home.className).toContain('whitespace-nowrap');
  });

  it('opens and closes, telling assistive tech its state, and is out of the tab order while closed', async () => {
    const { button, menu } = await renderShell();
    expect(button.getAttribute('aria-label')).toBe('Open menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBe('app-menu');
    expect(menu.id).toBe('app-menu');
    expect(menu.hasAttribute('inert')).toBe(true);

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Close menu');
    expect(menu.hasAttribute('inert')).toBe(false);

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(menu.hasAttribute('inert')).toBe(true);
  });

  it("holds everything in the bar: the four pages, the enabled modules, the bell's and the profile menu's items", async () => {
    const { button, menu } = await renderShell();
    fireEvent.click(button);
    const m = within(menu);
    for (const name of ['Projects', 'Team', 'Digest', 'Memory', 'Guides']) expect(m.getByRole('link', { name })).toBeTruthy();
    for (const name of ['Notifications', 'Inbox', 'Settings', 'Log out']) expect(m.getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    // The current page is marked.
    expect(m.getByRole('link', { name: 'Projects' }).getAttribute('aria-current')).toBe('page');
    expect(m.getByRole('link', { name: 'Team' }).getAttribute('aria-current')).toBeNull();
  });

  it('closes on Escape and gives focus back to its button', async () => {
    const { button } = await renderShell();
    fireEvent.click(button);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('a link goes through the navigation guard and closes the menu; a blocked one leaves it open', async () => {
    const { button, menu } = await renderShell();
    fireEvent.click(button);
    fireEvent.click(within(menu).getByRole('link', { name: 'Team' }));
    expect(requestNavigation).toHaveBeenLastCalledWith('/team');
    expect(button.getAttribute('aria-expanded')).toBe('false');

    requestNavigation.mockImplementation(() => false);
    fireEvent.click(button);
    const blocked = new MouseEvent('click', { bubbles: true, cancelable: true });
    within(menu).getByRole('link', { name: 'Memory' }).dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('the profile items navigate through the guard, as the profile menu does', async () => {
    const { button, menu } = await renderShell();
    fireEvent.click(button);
    fireEvent.click(within(menu).getByRole('button', { name: 'Settings' }));
    expect(requestNavigation).toHaveBeenLastCalledWith('/settings');
    expect(push).toHaveBeenLastCalledWith('/settings');
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when the route changes', async () => {
    const { AppShell, view, button } = await renderShell();
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    pathname = '/team';
    view.rerender(
      <AppShell>
        <p>page</p>
      </AppShell>,
    );
    expect(screen.getByTestId('app-menu-button').getAttribute('aria-expanded')).toBe('false');
  });

  it('shows a dot on its button while there are unread notifications, the count in the menu, and opens the drawer', async () => {
    unread = 3;
    const { button, menu } = await renderShell();
    await waitFor(() => expect(screen.getByTestId('app-menu-unread-dot')).toBeTruthy());
    fireEvent.click(button);
    const entry = within(menu).getByRole('button', { name: /^Notifications/ });
    expect(entry.textContent).toBe('Notifications3');
    await act(async () => {
      fireEvent.click(entry);
    });
    expect(screen.getByTestId('drawer').getAttribute('data-open')).toBe('true');
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows no dot with nothing unread', async () => {
    await renderShell();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/accounts/a1/notifications/count'));
    expect(screen.queryByTestId('app-menu-unread-dot')).toBeNull();
  });
});
