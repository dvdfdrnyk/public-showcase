// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  SKELETON_FIT_SCRIPT,
  SK_FIT_ATTR,
  SK_FIT_STYLE_ID,
  SK_SHOWN_ATTR,
  SK_SHOWN_CLEAR_MS,
  clearSkeletonShown,
  fitSkeletons,
  markSkeletonShown,
  skeletonShownScript,
  type SkeletonRoute,
} from './skeleton';
import { DURATION } from './motion';

/**
 * Row 10's "the skeleton was drawn" mark (v2.0.10 batch 6): the route ghost
 * shows only when it is set, so a load that wasn't delayed never gets one.
 */

const root = () => document.documentElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  root().removeAttribute(SK_SHOWN_ATTR);
  document.body.innerHTML = '';
});

/** Runs the full-load script as if parsed right after the skeleton's element. */
function parseSkeleton(route: SkeletonRoute) {
  const skeleton = document.createElement('div');
  const script = document.createElement('script');
  document.body.append(skeleton, script);
  Object.defineProperty(document, 'currentScript', { configurable: true, get: () => script });
  new Function(skeletonShownScript(route))();
  delete (document as { currentScript?: unknown }).currentScript;
  return skeleton;
}

/** Whether the browser has reported its first paint yet. */
let painted = true;
beforeEach(() => {
  painted = true;
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(((type: string) =>
    type === 'paint' && painted ? [{ name: 'first-paint' }] : []) as typeof performance.getEntriesByType);
});

describe('the full-load mark', () => {
  it('marks the route in the next frame when the page has painted with the skeleton in it', () => {
    parseSkeleton('projects');
    expect(root().hasAttribute(SK_SHOWN_ATTR)).toBe(false);
    vi.advanceTimersToNextFrame();
    expect(root().getAttribute(SK_SHOWN_ATTR)).toBe('projects');
  });

  it('waits for the first paint: a frame that ran before anything was painted does not count', () => {
    painted = false;
    parseSkeleton('team');
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(root().hasAttribute(SK_SHOWN_ATTR)).toBe(false);
    painted = true;
    vi.advanceTimersToNextFrame();
    expect(root().getAttribute(SK_SHOWN_ATTR)).toBe('team');
  });

  it('does not mark it when the page replaced the skeleton before it was painted (a load that was not delayed)', () => {
    painted = false;
    const skeleton = parseSkeleton('inbox');
    vi.advanceTimersToNextFrame();
    skeleton.remove();
    painted = true;
    vi.advanceTimersToNextFrame();
    expect(root().hasAttribute(SK_SHOWN_ATTR)).toBe(false);
  });
});

describe('marking and clearing', () => {
  it('clears only its own route', () => {
    markSkeletonShown('team');
    clearSkeletonShown('projects');
    expect(root().getAttribute(SK_SHOWN_ATTR)).toBe('team');
    clearSkeletonShown('team');
    expect(root().hasAttribute(SK_SHOWN_ATTR)).toBe(false);
  });

  it("keeps the mark for the ghost's 120 ms fade, with a margin", () => {
    expect(SK_SHOWN_CLEAR_MS).toBeGreaterThan(DURATION.crossfade);
    expect(SK_SHOWN_CLEAR_MS).toBeLessThanOrEqual(DURATION.slow);
  });
});

describe('D2 (v2.0.11): a skeleton draws only the items that start above the fold', () => {
  /** A list of items at these tops (px in the page), each 120 px tall; `drawn` false = display: none. */
  function list(items: Array<{ key: string; top: number; drawn?: boolean }>) {
    const box = document.createElement('div');
    for (const { key, top, drawn = true } of items) {
      const el = document.createElement('div');
      el.setAttribute(SK_FIT_ATTR, key);
      el.getClientRects = () => (drawn && !hiddenNow(key) ? [{}] : []) as unknown as DOMRectList;
      el.getBoundingClientRect = () => ({ top: top - window.scrollY, bottom: top - window.scrollY + 120, height: 120 }) as DOMRect;
      box.append(el);
    }
    document.body.append(box);
  }
  const style = () => document.getElementById(SK_FIT_STYLE_ID);
  const hiddenKeys = () => (style()?.getAttribute('data-hidden') ?? '').split(' ').filter(Boolean);
  /** What the rule in <style id="sk-fit"> hides right now. */
  const hiddenNow = (key: string) => (style()?.textContent ?? '').includes(`[${SK_FIT_ATTR}="${key}"]`);
  const setViewport = (height: number) => Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });

  afterEach(() => {
    style()?.remove();
    setViewport(768);
  });

  const runners: Array<[string, () => void]> = [
    ['fitSkeletons (the mount)', () => fitSkeletons()],
    ['the inline script (a full load)', () => new Function(SKELETON_FIT_SCRIPT)()],
  ];

  it.each(runners)('%s: the items that fit and one partial are drawn; those wholly below are not', (_how, run) => {
    setViewport(600);
    list([
      { key: 'row-0', top: 200 },
      { key: 'row-1', top: 320 },
      { key: 'row-2', top: 440 },
      { key: 'row-3', top: 560 }, // partial: starts above the fold, ends below it
      { key: 'row-4', top: 680 },
      { key: 'row-5', top: 800 },
    ]);
    run();
    expect(hiddenKeys()).toEqual(['row-4', 'row-5']);
    expect(style()!.textContent).toBe(`[${SK_FIT_ATTR}="row-4"],[${SK_FIT_ATTR}="row-5"]{display:none!important}`);
    expect(style()!.parentElement).toBe(document.head);
  });

  it('the script and the mount give the same rule on the same page', () => {
    setViewport(700);
    list([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ key: `card-${i}`, top: 150 + i * 130 })));
    fitSkeletons();
    const fromMount = style()!.textContent;
    style()!.remove();
    new Function(SKELETON_FIT_SCRIPT)();
    expect(style()!.textContent).toBe(fromMount);
  });

  it('measures again on each run (a taller window draws more), and keeps the answer for items not drawn now', () => {
    setViewport(400);
    list([
      { key: 'grid-0', top: 200 },
      { key: 'grid-1', top: 500 },
      { key: 'list-0', top: 200, drawn: false }, // another view: not measured
    ]);
    fitSkeletons();
    expect(hiddenKeys()).toEqual(['grid-1']);
    setViewport(900);
    fitSkeletons();
    expect(hiddenKeys()).toEqual([]);
    expect(style()!.textContent).toBe('');
  });

  it('counts from the top of the page, whatever the scroll', () => {
    setViewport(600);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 300 });
    try {
      list([{ key: 'a', top: 500 }, { key: 'b', top: 700 }]);
      fitSkeletons();
      expect(hiddenKeys()).toEqual(['b']);
    } finally {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    }
  });
});
