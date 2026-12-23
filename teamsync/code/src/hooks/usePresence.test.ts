// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePresence, useLinger } from './usePresence';
import { DURATION } from '@/lib/motion';
import { setReducedMotion } from '@/test-utils/reduced-motion';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Runs the pending animation frame (the entrance switch). */
function nextFrame() {
  act(() => {
    vi.advanceTimersToNextFrame();
  });
}

describe('usePresence, with motion', () => {
  beforeEach(() => setReducedMotion(false));

  it('mounts on open, then shows one frame later', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open, DURATION.base), {
      initialProps: { open: false },
    });
    expect(result.current).toEqual({ mounted: false, shown: false, status: 'closed' });

    rerender({ open: true });
    expect(result.current).toEqual({ mounted: true, shown: false, status: 'opening' });

    nextFrame();
    expect(result.current).toEqual({ mounted: true, shown: true, status: 'open' });
  });

  it('hides at once on close, and unmounts when the exit has played', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open, DURATION.base), {
      initialProps: { open: true },
    });
    nextFrame();
    expect(result.current.shown).toBe(true);

    rerender({ open: false });
    expect(result.current).toEqual({ mounted: true, shown: false, status: 'closing' });

    act(() => {
      vi.advanceTimersByTime(DURATION.base - 1);
    });
    expect(result.current.mounted).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toEqual({ mounted: false, shown: false, status: 'closed' });
  });

  it('reopened while closing, it stays mounted and shows again', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open, DURATION.base), {
      initialProps: { open: true },
    });
    nextFrame();
    rerender({ open: false });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    rerender({ open: true });
    expect(result.current.mounted).toBe(true);
    nextFrame();
    expect(result.current.status).toBe('open');
    // The old exit timer no longer unmounts it.
    act(() => {
      vi.advanceTimersByTime(DURATION.base * 2);
    });
    expect(result.current).toEqual({ mounted: true, shown: true, status: 'open' });
  });

  it('mounted open, it plays the entrance (appear), or shows at once with appear: false', () => {
    const appearing = renderHook(() => usePresence(true, DURATION.base));
    expect(appearing.result.current.status).toBe('opening');
    nextFrame();
    expect(appearing.result.current.status).toBe('open');

    const still = renderHook(() => usePresence(true, DURATION.base, { appear: false }));
    expect(still.result.current).toEqual({ mounted: true, shown: true, status: 'open' });
  });

  it('cleans up its timers on unmount', () => {
    const { rerender, unmount } = renderHook(({ open }) => usePresence(open, DURATION.base), {
      initialProps: { open: true },
    });
    rerender({ open: false });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('usePresence, under reduced motion (the test default)', () => {
  it('unmounts in the same render that closes it', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open, DURATION.base), {
      initialProps: { open: true },
    });
    rerender({ open: false });
    expect(result.current).toEqual({ mounted: false, shown: false, status: 'closed' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows at once when opened', () => {
    const { result, rerender } = renderHook(({ open }) => usePresence(open, DURATION.base), {
      initialProps: { open: false },
    });
    rerender({ open: true });
    expect(result.current).toEqual({ mounted: true, shown: true, status: 'open' });
  });
});

describe('useLinger', () => {
  it('keeps the last value while the exit plays, then lets it go', () => {
    setReducedMotion(false);
    const first = { name: 'Harbor Mobile' };
    const { result, rerender } = renderHook(({ value }) => useLinger(value, DURATION.base), {
      initialProps: { value: null as { name: string } | null },
    });
    expect(result.current.value).toBeNull();

    rerender({ value: first });
    expect(result.current.value).toBe(first);
    nextFrame();
    expect(result.current.shown).toBe(true);

    rerender({ value: null });
    expect(result.current).toMatchObject({ value: first, mounted: true, shown: false, status: 'closing' });

    act(() => {
      vi.advanceTimersByTime(DURATION.base);
    });
    expect(result.current).toMatchObject({ value: null, mounted: false, status: 'closed' });
  });

  it('follows a new value at once', () => {
    setReducedMotion(false);
    const a = { id: 'a' };
    const b = { id: 'b' };
    const { result, rerender } = renderHook(({ value }) => useLinger(value, DURATION.base), {
      initialProps: { value: a as { id: string } | null },
    });
    rerender({ value: b });
    expect(result.current.value).toBe(b);
  });

  it('under reduced motion, clears in the same render', () => {
    const { result, rerender } = renderHook(({ value }) => useLinger(value, DURATION.base), {
      initialProps: { value: 'open' as string | null },
    });
    rerender({ value: null });
    expect(result.current).toMatchObject({ value: null, mounted: false });
  });
});
