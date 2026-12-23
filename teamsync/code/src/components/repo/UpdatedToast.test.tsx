// @vitest-environment jsdom
/**
 * Tests for UpdatedToast.tsx (todo 2026-05-24 — autoDismiss + polish).
 *
 * The `autoDismiss?: boolean | number` prop + slide-in/out polish already
 * shipped in the component; these are the deferred behavioral tests. Uses
 * vitest fake timers to drive the auto-dismiss + exit-animation setTimeouts
 * deterministically.
 *
 * autoDismiss semantics under test:
 *   - undefined / false (default) — persistent; only the × click dismisses.
 *   - true                        — auto-dismiss after 8000ms.
 *   - number                      — auto-dismiss after N ms.
 *
 * Both the auto-dismiss timer AND the × click run the slide-out before
 * calling onDismiss: 200 ms since v2.0.10 (B7, the motion tokens), so each
 * dismissal advances an extra EXIT_MS. These run with motion on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { UpdatedToast } from './UpdatedToast';
import { REPO_TOAST_MS } from './toast-motion';
import { setReducedMotion } from '@/test-utils/reduced-motion';

/** Slide-out animation delay before onDismiss fires (B7: 200 ms). */
const EXIT_MS = REPO_TOAST_MS;

function makeProps(overrides: Partial<Parameters<typeof UpdatedToast>[0]> = {}) {
  return {
    new_sha: 'abc1234',
    onDismiss: vi.fn(),
    onReload: vi.fn(),
    ...overrides,
  };
}

describe('UpdatedToast (autoDismiss + polish — todo 2026-05-24)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setReducedMotion(false);
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('default (no autoDismiss): persists across 60s — only the × click dismisses', () => {
    const props = makeProps();
    render(<UpdatedToast {...props} />);

    // No auto-dismiss timer is scheduled, so a full minute passes untouched.
    act(() => vi.advanceTimersByTime(60_000));
    expect(props.onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeTruthy();

    // Clicking × runs the 200 ms slide-out, THEN calls onDismiss.
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(props.onDismiss).not.toHaveBeenCalled(); // exit animation in flight
    act(() => vi.advanceTimersByTime(EXIT_MS));
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('autoDismiss: true → onDismiss fires after 8000ms (+ exit animation)', () => {
    const props = makeProps({ autoDismiss: true });
    render(<UpdatedToast {...props} />);

    act(() => vi.advanceTimersByTime(7_999));
    expect(props.onDismiss).not.toHaveBeenCalled();

    // At 8000ms the slide-out begins; onDismiss only after the 200 ms exit.
    act(() => vi.advanceTimersByTime(1));
    expect(props.onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(EXIT_MS));
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('autoDismiss: 3000 → onDismiss fires after 3000ms (+ exit animation)', () => {
    const props = makeProps({ autoDismiss: 3000 });
    render(<UpdatedToast {...props} />);

    act(() => vi.advanceTimersByTime(2_999));
    expect(props.onDismiss).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(props.onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(EXIT_MS));
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('Reload button fires onReload (surface contract, unaffected by autoDismiss)', () => {
    const props = makeProps();
    render(<UpdatedToast {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(props.onReload).toHaveBeenCalledTimes(1);
    expect(props.onDismiss).not.toHaveBeenCalled();
  });

  it('B7: slides in and out from the right, 200 ms both ways on the CSS ease-in-out token', () => {
    expect(EXIT_MS).toBe(200);
    const props = makeProps();
    render(<UpdatedToast {...props} />);
    const toast = screen.getByTestId('repo-toast');
    expect(toast.style.animation).toBe('__updatedtoast_slidein__ var(--motion-slow) var(--motion-ease-css-in-out)');
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(toast.style.animation).toBe('__updatedtoast_slideout__ var(--motion-slow) var(--motion-ease-css-in-out) forwards');
    act(() => vi.advanceTimersByTime(EXIT_MS - 1));
    expect(props.onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('under reduced motion, a dismissal does not wait for the slide-out', () => {
    setReducedMotion(true);
    const props = makeProps();
    render(<UpdatedToast {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    act(() => vi.advanceTimersByTime(0));
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });
});
