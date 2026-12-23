// @vitest-environment jsdom
/**
 * SavedToast's motion (B7, v2.0.10): it slides in from the right and back
 * out, 200 ms both ways on the CSS ease-in-out token, and calls onDismiss
 * once the slide-out has played (at once under reduced motion). The × click,
 * Escape and the 8 s timer all leave the same way.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SavedToast } from './SavedToast';
import { REPO_TOAST_MS } from './toast-motion';
import { setReducedMotion } from '@/test-utils/reduced-motion';

const repo = { owner: 'acme', name: 'docs' };

describe('SavedToast (B7)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setReducedMotion(false);
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('slides in and out on the tokens, then calls onDismiss after 200 ms', () => {
    const onDismiss = vi.fn();
    render(<SavedToast repo={repo} sha="abc1234" onDismiss={onDismiss} />);
    const toast = screen.getByTestId('repo-toast');
    expect(toast.style.animation).toBe('__savedtoast_slidein__ var(--motion-slow) var(--motion-ease-css-in-out)');
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(toast.style.animation).toBe('__savedtoast_slideout__ var(--motion-slow) var(--motion-ease-css-in-out) forwards');
    act(() => vi.advanceTimersByTime(REPO_TOAST_MS - 1));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('repo-toast')).toBeNull();
  });

  it('Escape and the 8 s timer leave the same way', () => {
    const onEscape = vi.fn();
    const { unmount } = render(<SavedToast repo={repo} sha="abc1234" onDismiss={onEscape} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => vi.advanceTimersByTime(REPO_TOAST_MS));
    expect(onEscape).toHaveBeenCalledTimes(1);
    unmount();

    const onTimer = vi.fn();
    render(<SavedToast repo={repo} sha="abc1234" onDismiss={onTimer} />);
    act(() => vi.advanceTimersByTime(8_000));
    expect(onTimer).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(REPO_TOAST_MS));
    expect(onTimer).toHaveBeenCalledTimes(1);
  });

  it('under reduced motion, a dismissal does not wait for the slide-out', () => {
    setReducedMotion(true);
    const onDismiss = vi.fn();
    render(<SavedToast repo={repo} sha="abc1234" onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    act(() => vi.advanceTimersByTime(0));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
