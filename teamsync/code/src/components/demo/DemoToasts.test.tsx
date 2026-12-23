// @vitest-environment jsdom
/**
 * The demo copy's client pieces (spec step 3): the toasts at R2-3's tempo,
 * the blocked-action and cap messages, the suspended-code redirect, the
 * banner, and the script that marks prerendered pages as the demo's.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import DemoToasts, { DEMO_TOAST_EXIT_MS, inspectDemoResponse } from './DemoToasts';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import DemoBanner from './DemoBanner';
import { DEMO_TOAST_EVENT } from './demo-client';
import { Z } from '@/components/ui/overlay-stack';
import {
  DEMO_BANNER_TEXT,
  DEMO_COOKIE_SCRIPT,
  DEMO_COPY_FULL_MESSAGE,
  DEMO_DAILY_SAVES_MESSAGE,
  DEMO_SAVE_TOAST,
} from '@/lib/demo';

const shown: string[] = [];
const onToast = (e: Event) => shown.push((e as CustomEvent<string>).detail);
const replace = vi.fn();

function res(status: number, headers: Record<string, string> = {}): Response {
  return new Response('{}', { status, headers });
}

beforeEach(() => {
  vi.useFakeTimers();
  shown.length = 0;
  sessionStorage.clear();
  window.addEventListener(DEMO_TOAST_EVENT, onToast);
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, replace } });
});

afterEach(() => {
  window.removeEventListener(DEMO_TOAST_EVENT, onToast);
  vi.useRealTimers();
  replace.mockReset();
  cleanup();
  document.documentElement.removeAttribute('data-demo');
  document.cookie = 'teamsync_demo=; max-age=0';
});

describe('the demo toasts', () => {
  it('a blocked write shows the approved blocked-action toast, unless the caller shows its own message', () => {
    inspectDemoResponse('/api/files', { method: 'POST' }, res(403, { 'x-demo-blocked': 'uploads' }));
    expect(shown).toEqual(['Demo copy: uploading images is switched off in the demo.']);
    inspectDemoResponse('/api/github/import/preview', { method: 'POST', headers: { 'x-demo-handled': '1' } }, res(403, { 'x-demo-blocked': 'github' }));
    expect(shown).toHaveLength(1);
    // A 403 that isn't the demo's says nothing.
    inspectDemoResponse('/api/x', undefined, res(403));
    expect(shown).toHaveLength(1);
  });

  it('the caps show their messages', () => {
    inspectDemoResponse('/api/projects', undefined, res(429, { 'x-demo-limit': 'daily' }));
    inspectDemoResponse('/api/projects', undefined, res(429, { 'x-demo-limit': 'size' }));
    expect(shown).toEqual([DEMO_DAILY_SAVES_MESSAGE, DEMO_COPY_FULL_MESSAGE]);
  });

  it('the save toast follows the app’s own, on the first save of a visit and then at most every 5 minutes', () => {
    const t0 = new Date('2026-12-18T10:00:00Z').getTime();
    vi.setSystemTime(t0);
    inspectDemoResponse('/api/projects', undefined, res(201, { 'x-demo-saved': '1' }));
    expect(shown).toEqual([]); // the app's toast first
    vi.advanceTimersByTime(800);
    expect(shown).toEqual([DEMO_SAVE_TOAST]);

    vi.setSystemTime(t0 + 4 * 60_000);
    inspectDemoResponse('/api/projects', undefined, res(200, { 'x-demo-saved': '1' }));
    vi.advanceTimersByTime(1_000);
    expect(shown).toHaveLength(1);

    vi.setSystemTime(t0 + 5 * 60_000 + 1);
    inspectDemoResponse('/api/projects', undefined, res(200, { 'x-demo-saved': '1' }));
    vi.advanceTimersByTime(1_000);
    expect(shown).toEqual([DEMO_SAVE_TOAST, DEMO_SAVE_TOAST]);
  });

  it('a suspended or swapped code sends the page to /login with the approved message, and the caller never sees the 401', () => {
    expect(inspectDemoResponse('/api/projects', undefined, res(401, { 'x-demo-code-inactive': '1' }))).toBe('leaving');
    expect(replace).toHaveBeenCalledWith('/login?error=code_inactive');
  });

  it('shows the toasts at the top of the window in the demo copy only, and wraps fetch there', async () => {
    const original = vi.fn(async () => res(403, { 'x-demo-blocked': 'github' }));
    window.fetch = original as unknown as typeof window.fetch;
    const { container, unmount } = render(<DemoToasts />);
    expect(container.innerHTML).toBe('');
    expect(window.fetch).toBe(original);
    unmount();

    document.documentElement.setAttribute('data-demo', '1');
    render(<DemoToasts />);
    expect(window.fetch).not.toBe(original);
    await act(async () => {
      await window.fetch('/api/projects/p1/github/link', { method: 'POST' });
    });
    const toast = screen.getByRole('status');
    expect(toast.textContent).toContain('Demo copy: GitHub is switched off in the demo.');
    // The stack's container, around each toast's slot (row 1, v2.0.10).
    const stack = toast.closest('[data-demo-toasts]')!;
    expect(stack.className).toContain('top-16');
    // Above every overlay, even the deepest nested one (Z.toast).
    const z = Number((stack as HTMLElement).style.zIndex);
    expect(z).toBe(Z.toast);
    expect(z).toBeGreaterThan(Z.overlayMax);
  });
});

describe('the demo toasts\' motion (row 1, v2.0.10)', () => {
  const toasts = () => screen.queryAllByTestId('demo-toast');
  const slotOf = (el: Element) => el.closest('[data-toast-slot]') as HTMLElement;

  async function renderDemo() {
    document.documentElement.setAttribute('data-demo', '1');
    render(<DemoToasts />);
  }
  function say(message: string) {
    act(() => {
      window.dispatchEvent(new CustomEvent(DEMO_TOAST_EVENT, { detail: message }));
    });
  }
  function frame() {
    // usePresence's entrance frame: requestAnimationFrame, which fake timers run.
    act(() => vi.advanceTimersByTime(20));
  }

  it('fades in and grows from 0.97 over 150 ms on the CSS ease-in-out token', async () => {
    setReducedMotion(false);
    await renderDemo();
    say('First');
    const toast = screen.getByTestId('demo-toast');
    expect(toast.dataset.state).toBe('opening');
    expect(toast.className).toContain('opacity-0 scale-[0.97]');
    frame();
    expect(toast.dataset.state).toBe('open');
    expect(toast.className).toContain('opacity-100 scale-100');
    expect(toast.className).toContain('transition-[opacity,scale] duration-(--motion-base) ease-(--motion-ease-css-in-out)');
    expect(slotOf(toast).className).toContain('transition-[grid-template-rows] duration-(--motion-base) ease-(--motion-ease-css-in-out)');
    expect(slotOf(toast).style.gridTemplateRows).toBe('1fr');
    expect(DEMO_TOAST_EXIT_MS).toBe(150);
  });

  it('leaves the way it came, its slot closing over the same 150 ms, then is removed', async () => {
    setReducedMotion(false);
    await renderDemo();
    say('First');
    say('Second');
    frame();
    const [first] = toasts();
    act(() => {
      first.querySelector('button')!.click();
    });
    expect(first.dataset.state).toBe('closing');
    expect(first.className).toContain('opacity-0 scale-[0.97]');
    expect(slotOf(first).style.gridTemplateRows).toBe('0fr');
    expect(toasts()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(DEMO_TOAST_EXIT_MS - 1));
    expect(toasts()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(toasts().map((t) => t.textContent)).toEqual([expect.stringContaining('Second')]);
  });

  it('a third toast evicts the oldest, which animates out', async () => {
    setReducedMotion(false);
    await renderDemo();
    say('One');
    say('Two');
    frame();
    say('Three');
    const [one, two, three] = toasts();
    expect(one.dataset.state).toBe('closing');
    expect(two.dataset.state).toBe('open');
    expect(three.dataset.state).toBe('opening');
    act(() => vi.advanceTimersByTime(DEMO_TOAST_EXIT_MS));
    expect(toasts().map((t) => t.textContent?.replace('✕', ''))).toEqual(['Two', 'Three']);
  });

  it('a repeated message restarts in place: same spot, its stay starts over', async () => {
    setReducedMotion(false);
    await renderDemo();
    say('Short one'); // stays 4.5 s
    say('Other');
    frame();
    act(() => vi.advanceTimersByTime(4_000));
    say('Short one');
    // Still first, still shown, no exit.
    expect(toasts().map((t) => t.textContent?.replace('✕', ''))).toEqual(['Short one', 'Other']);
    expect(toasts()[0].dataset.state).toBe('open');
    // The first stay would have ended at 4.5 s; the restarted one ends at 8.5 s.
    act(() => vi.advanceTimersByTime(1_000));
    expect(toasts()[0].dataset.state).toBe('open');
    act(() => vi.advanceTimersByTime(3_500));
    expect(toasts()[0].dataset.state).toBe('closing');
  });

  it('a message that comes again while its toast leaves brings it back in place', async () => {
    setReducedMotion(false);
    await renderDemo();
    say('Back');
    frame();
    act(() => {
      toasts()[0].querySelector('button')!.click();
    });
    expect(toasts()[0].dataset.state).toBe('closing');
    say('Back');
    frame();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].dataset.state).toBe('open');
    act(() => vi.advanceTimersByTime(DEMO_TOAST_EXIT_MS * 2));
    expect(toasts()).toHaveLength(1);
  });

  it('under reduced motion, a dismissed toast goes at once', async () => {
    await renderDemo();
    say('Gone');
    act(() => {
      toasts()[0].querySelector('button')!.click();
    });
    expect(toasts()).toHaveLength(0);
  });
});

describe('the demo banner', () => {
  it('carries the approved text, without forced capitals, and reserves its height in the demo copy', () => {
    const { container } = render(<DemoBanner />);
    const banner = container.querySelector('.demo-banner') as HTMLElement;
    expect(banner.textContent).toBe(DEMO_BANNER_TEXT);
    expect(banner.innerHTML).not.toMatch(/uppercase/);
    expect(document.documentElement.style.getPropertyValue('--demo-banner-height')).toBe('');
    cleanup();

    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    document.documentElement.setAttribute('data-demo', '1');
    render(<DemoBanner />);
    expect(document.documentElement.style.getPropertyValue('--demo-banner-height')).toMatch(/px$/);
  });

  it('is shown on a prerendered page from the demo cookie, before paint', () => {
    new Function(DEMO_COOKIE_SCRIPT)();
    expect(document.documentElement.getAttribute('data-demo')).toBeNull();
    document.cookie = 'teamsync_demo=1; path=/';
    new Function(DEMO_COOKIE_SCRIPT)();
    expect(document.documentElement.getAttribute('data-demo')).toBe('1');
  });
});
