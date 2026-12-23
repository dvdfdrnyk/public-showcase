// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import Confetti from './Confetti';
import { setReducedMotion } from '@/test-utils/reduced-motion';

/** Q1 (David 2026-12-22): under reduced motion the Confetti burst is skipped. */

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function particles(): number {
  return document.body.querySelectorAll('div[style*="confetti-burst"]').length;
}

describe('Confetti', () => {
  it('draws its burst, and reports done after its duration', () => {
    setReducedMotion(false);
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<Confetti x={10} y={10} onDone={onDone} count={6} duration={900} />);
    expect(particles()).toBe(6);
    act(() => {
      vi.advanceTimersByTime(899);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('under reduced motion, draws nothing and reports done at once', () => {
    setReducedMotion(true);
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<Confetti x={10} y={10} onDone={onDone} count={6} duration={900} />);
    expect(particles()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
