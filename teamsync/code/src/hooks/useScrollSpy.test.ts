// @vitest-environment jsdom
/**
 * Tests for useScrollSpy (Plan 17-07 Task 1, D-PP-07).
 *
 * IntersectionObserver-based active-section tracker for the ProjectTOC
 * navigator. jsdom does NOT implement IntersectionObserver, so we install a
 * controllable mock that captures the observer callback and lets each test
 * drive intersection events deterministically.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useScrollSpy } from './useScrollSpy';

// Capture the most recent observer instance so tests can fire its callback.
type ObserverCb = (entries: Array<Partial<IntersectionObserverEntry>>) => void;
let lastCallback: ObserverCb | null = null;

class MockIntersectionObserver {
  callback: ObserverCb;
  constructor(cb: ObserverCb) {
    this.callback = cb;
    lastCallback = cb;
  }
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(() => []);
}

beforeEach(() => {
  lastCallback = null;
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  // Provide getElementById targets so observer.observe() has elements to watch.
  for (const id of ['a', 'b', 'c']) {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
  }
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

/** Build a minimal intersection entry whose target has the given id + top. */
function entry(id: string, isIntersecting: boolean, top: number) {
  const target = document.getElementById(id)!;
  // jsdom returns 0 for getBoundingClientRect; override per-target for sorting.
  target.getBoundingClientRect = () => ({ top } as DOMRect);
  return { target, isIntersecting } as Partial<IntersectionObserverEntry>;
}

describe('useScrollSpy', () => {
  it('returns first id when no intersection observed', () => {
    const { result } = renderHook(() => useScrollSpy(['a', 'b', 'c']));
    expect(result.current).toBe('a');
  });

  it('returns the intersecting id', () => {
    const { result } = renderHook(() => useScrollSpy(['a', 'b', 'c']));
    act(() => {
      lastCallback?.([entry('b', true, 10)]);
    });
    expect(result.current).toBe('b');
  });
});
