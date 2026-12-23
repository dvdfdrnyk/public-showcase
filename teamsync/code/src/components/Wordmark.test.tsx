// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

/**
 * "DEMO" in the title line (David, 2026-12-20): the demo copy's wordmark on
 * its sign-in page and in the app header carries a DEMO pill; the real copy's
 * is unchanged, the team app's sign-in included (it offers access codes but is
 * not the demo).
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/NotificationDrawer', () => ({ default: () => null }));
vi.mock('@/components/modules/ModuleNavEntries', () => ({ default: () => null }));
vi.mock('@/components/inbox/NotificationDot', () => ({ default: () => null }));
vi.mock('@/hooks/useInboxNotifications', () => ({ useInboxNotifications: () => ({ items: [], unreadCount: 0 }) }));

// The real copy's header opens a live-update stream and polls counts.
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
vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));

afterEach(() => cleanup());

describe('the wordmark', () => {
  it('reads TEAM-SYNC alone in the real copy, and with a DEMO pill in the demo copy', async () => {
    const { default: Wordmark } = await import('./Wordmark');
    render(<h1 data-testid="real"><Wordmark /></h1>);
    expect(screen.getByTestId('real').textContent).toBe('team-sync');
    expect(screen.queryByTestId('demo-wordmark-pill')).toBeNull();
    cleanup();
    render(<h1 data-testid="demo"><Wordmark demo /></h1>);
    expect(screen.getByTestId('demo-wordmark-pill').textContent).toBe('Demo');
    expect(screen.getByTestId('demo').textContent).toBe('team-syncDemo');
    // Centered on the capitals' visual center: an inline-flex box in the
    // wordmark's own size, raised 0.1em (measured in the browser).
    const box = screen.getByTestId('demo-wordmark-pill-box');
    expect(box.className).toContain('inline-flex');
    expect(box.className).toContain('align-middle');
    expect(box.style.top).toBe('-0.1em');
    expect(box.contains(screen.getByTestId('demo-wordmark-pill'))).toBe(true);
  });

  it('centers the word inside the pill at any size: the pill rule, in relative units (v2.0.10 row 7, C7)', async () => {
    const { default: Wordmark } = await import('./Wordmark');
    render(<h1><Wordmark demo /></h1>);
    const pill = screen.getByTestId('demo-wordmark-pill');
    // The font follows the user's font setting like the wordmark (rem).
    expect(pill.style.fontSize).toBe('0.625rem');
    const classes = pill.className.split(/\s+/);
    // The rule for every button and pill (globals.css btn-trim): square, trimmed to the capitals,
    // the sides equal to the top and bottom, the trailing 0.2em of tracking off the right. It keeps
    // its 16px: one 1.4 line plus 0.1em above and below, in its own em.
    expect(classes).toEqual(expect.arrayContaining(['btn-trim', 'btn-pad-[0.1em]', 'tracking-[0.2em]', 'leading-[1.4]']));
    expect(classes).not.toContain('rounded-full');
    // No fixed pixel size or spacing left on the pill, and no inline spacing to fight the rule.
    expect(pill.className).not.toMatch(/\b(px|py|pl|pr|p)-\[?\d|\[\d+px\]/);
    for (const prop of ['padding', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'letterSpacing'] as const) {
      expect(pill.style[prop], prop).toBe('');
    }
  });

  it('the sign-in page: DEMO only on the demo copy’s own (access codes only)', async () => {
    const { default: LoginContents } = await import('@/app/(auth)/login/LoginContents');
    render(<LoginContents access="code" />);
    expect(screen.getByTestId('demo-wordmark-pill')).toBeTruthy();
    cleanup();
    for (const access of ['github', 'github+code'] as const) {
      render(<LoginContents access={access} />);
      expect(screen.queryByTestId('demo-wordmark-pill'), access).toBeNull();
      cleanup();
    }
  });

  it('the app header: DEMO in the demo copy, unchanged in the real copy', async () => {
    const { default: AppShell } = await import('./AppShell');
    // The client reads <html data-demo="1"> (components/demo/demo-client.ts).
    document.documentElement.dataset.demo = '1';
    render(<AppShell demoMode><p>page</p></AppShell>);
    const home = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/projects' && a.textContent?.startsWith('team-sync'));
    expect(home?.textContent).toBe('team-syncDemo');
    cleanup();
    delete document.documentElement.dataset.demo;
    render(<AppShell><p>page</p></AppShell>);
    const realHome = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/projects' && a.textContent?.startsWith('team-sync'));
    expect(realHome?.textContent).toBe('team-sync');
  });
});

describe('B6a: the wordmark and the Playfair titles never block or swap (v2.0.10)', () => {
  it('draws two layers in one cell: the fallback from data-text (::before) and the text in Playfair, with the release check’s hook', async () => {
    const { default: Wordmark } = await import('./Wordmark');
    render(<h1 data-testid="demo"><Wordmark demo /></h1>);
    const mark = screen.getByTestId('wordmark');
    expect(mark.className).toBe('pf-swap');
    expect(mark.getAttribute('data-text')).toBe('team-sync');
    expect(mark.querySelector('.pf-face')!.textContent).toBe('team-sync');
    // One text node, so the text and the accessible name are unchanged; the DEMO pill stays outside it.
    expect(mark.textContent).toBe('team-sync');
    expect(mark.contains(screen.getByTestId('demo-wordmark-pill'))).toBe(false);
  });

  it('the page titles and the sign-in headings get the same crossfade', async () => {
    const { default: DisplayText } = await import('./DisplayText');
    render(<h1><DisplayText block>A project title that can wrap</DisplayText></h1>);
    const title = screen.getByRole('heading', { name: 'A project title that can wrap' });
    expect(title.firstElementChild!.className).toBe('pf-swap pf-block');
    cleanup();
    const { default: Denied } = await import('@/app/(auth)/login/denied/page');
    render(<Denied />);
    expect(screen.getByRole('heading', { level: 1 }).querySelector('.pf-swap')).not.toBeNull();
  });
});
