// @vitest-environment jsdom
/**
 * The app toast (B1, v2.0.10): 200 ms on the snappy curve, its 8 px slide
 * kept, the exit wait from the motion tokens, and the stack closing a
 * leaving toast's gap over the same 200 ms. z 150, above every overlay.
 */
import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import Toast from './Toast';
import { TOAST_EXIT_MS, useToast } from '@/hooks/useToast';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { Z } from '@/components/ui/overlay-stack';

let show: (message: string) => void = () => undefined;

function Harness() {
  const { toasts, showToast, dismiss } = useToast();
  useEffect(() => {
    show = showToast;
  }, [showToast]);
  return <Toast toasts={toasts} onDismiss={dismiss} />;
}

const toasts = () => screen.queryAllByTestId('app-toast');
const slotOf = (el: Element) => el.closest('[data-toast-slot]') as HTMLElement;
function say(message: string) {
  act(() => show(message));
}
function frame() {
  act(() => vi.advanceTimersByTime(20));
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the app toast (B1)', () => {
  it('slides 8 px up and fades in over 200 ms on the snappy token, above every overlay', () => {
    setReducedMotion(false);
    render(<Harness />);
    say('Profile saved.');
    const toast = screen.getByTestId('app-toast');
    expect(toast.dataset.state).toBe('opening');
    expect(toast.className).toContain('opacity-0 translate-y-2');
    frame();
    expect(toast.dataset.state).toBe('open');
    expect(toast.className).toContain('opacity-100 translate-y-0');
    expect(toast.className).toContain('transition-[opacity,translate] duration-(--motion-slow) ease-(--motion-ease-snappy)');
    expect(toast.className).not.toContain('duration-500');
    // Above every overlay, even the deepest nested one (Z.toast).
    const z = Number(slotOf(toast).parentElement!.style.zIndex);
    expect(z).toBe(Z.toast);
    expect(z).toBeGreaterThan(Z.overlayMax);
    expect(TOAST_EXIT_MS).toBe(200);
  });

  it('leaves the same way while its slot closes over the same 200 ms, then is removed', () => {
    setReducedMotion(false);
    render(<Harness />);
    say('First');
    say('Second');
    frame();
    const [first] = toasts();
    expect(slotOf(first).className).toContain('transition-[grid-template-rows] duration-(--motion-slow) ease-(--motion-ease-snappy)');
    expect(slotOf(first).style.gridTemplateRows).toBe('1fr');
    fireEvent.click(first.querySelector('button')!);
    expect(first.dataset.state).toBe('closing');
    expect(first.className).toContain('opacity-0 translate-y-2');
    expect(slotOf(first).style.gridTemplateRows).toBe('0fr');
    act(() => vi.advanceTimersByTime(TOAST_EXIT_MS - 1));
    expect(toasts()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(toasts().map((t) => t.textContent)).toEqual([expect.stringContaining('Second')]);
  });

  it('counts a repeat, even in its first frame, and shows at most three', () => {
    setReducedMotion(false);
    render(<Harness />);
    say('Same');
    say('Same');
    frame();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].textContent).toContain('×2');
    say('Two');
    say('Three');
    say('Four');
    expect(toasts()).toHaveLength(3);
  });

  it('leaves on its own after its stay', () => {
    setReducedMotion(false);
    render(<Harness />);
    say('Short');
    frame();
    act(() => vi.advanceTimersByTime(3_500));
    expect(toasts()[0].dataset.state).toBe('closing');
    act(() => vi.advanceTimersByTime(TOAST_EXIT_MS));
    expect(toasts()).toHaveLength(0);
  });

  it('under reduced motion, a dismissed toast goes without waiting', () => {
    render(<Harness />);
    say('Gone');
    fireEvent.click(toasts()[0].querySelector('button')!);
    act(() => vi.advanceTimersByTime(0));
    expect(toasts()).toHaveLength(0);
  });
});
