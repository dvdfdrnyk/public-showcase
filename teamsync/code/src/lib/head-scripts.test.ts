// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  DISPLAY_FONT_CACHED_KEY,
  VIEW_MODE_SCRIPT,
  displayFontScript,
  setDocumentViewMode,
  splitFontFamily,
} from './head-scripts';

/**
 * The root layout's head scripts (v2.0.10 batch 6): the Projects view for the
 * skeleton (row 10) and the display font's crossfade (B6a). jsdom has no
 * document.fonts, so each test stubs the FontFaceSet the script reads.
 */

const root = () => document.documentElement;
const FACE = "'playfairDisplay'";

function clearCookie() {
  document.cookie = 'project-view-mode=; max-age=0; path=/';
}

afterEach(() => {
  root().removeAttribute('data-view');
  root().removeAttribute('data-pf');
  clearCookie();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (document as { fonts?: unknown }).fonts;
});

describe('the view-mode head script (row 10)', () => {
  it('copies the cookie to html[data-view], for each view', () => {
    for (const mode of ['grid', 'table', 'list'] as const) {
      document.cookie = `project-view-mode=${mode}; path=/`;
      new Function(VIEW_MODE_SCRIPT)();
      expect(root().getAttribute('data-view')).toBe(mode);
    }
  });

  it('sets nothing without the cookie (the skeleton draws the grid), or with a value it does not know', () => {
    new Function(VIEW_MODE_SCRIPT)();
    expect(root().hasAttribute('data-view')).toBe(false);
    document.cookie = 'project-view-mode=cards; path=/';
    new Function(VIEW_MODE_SCRIPT)();
    expect(root().hasAttribute('data-view')).toBe(false);
  });

  it('the page keeps it in step when the view changes', () => {
    setDocumentViewMode('table');
    expect(root().getAttribute('data-view')).toBe('table');
  });
});

/** A FontFaceSet stub: `faces` are the families the stylesheet declared. */
function stubFonts({
  faces = ['playfairDisplay'],
  loaded = false,
  load = () => Promise.resolve([{}]),
}: {
  faces?: string[];
  loaded?: boolean;
  load?: () => Promise<unknown[]>;
} = {}) {
  const set = {
    check: vi.fn(() => loaded),
    load: vi.fn(load),
    forEach: (fn: (face: { family: string }) => void) => faces.forEach((family) => fn({ family })),
  };
  Object.defineProperty(document, 'fonts', { configurable: true, value: set });
  return set;
}

function stubPainted(painted: boolean) {
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(((type: string) =>
    type === 'paint' && painted ? [{ name: 'first-paint' }] : []) as typeof performance.getEntriesByType);
}

const run = () => new Function(displayFontScript(FACE))();
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the display-font head script (B6a)', () => {
  beforeEach(() => stubPainted(true));

  it('crossfades ("ready") when Playfair arrives after the first paint, and remembers it is cached', async () => {
    const fonts = stubFonts();
    run();
    expect(root().hasAttribute('data-pf')).toBe(false); // the fallback shows meanwhile
    await flush();
    expect(fonts.load).toHaveBeenCalledWith(`400 1em ${FACE}`);
    expect(root().getAttribute('data-pf')).toBe('ready');
    expect(localStorage.getItem(DISPLAY_FONT_CACHED_KEY)).toBe('1');
  });

  it('shows Playfair directly ("instant") when it arrives before the first paint', async () => {
    stubPainted(false);
    stubFonts();
    run();
    await flush();
    expect(root().getAttribute('data-pf')).toBe('instant');
  });

  it('shows it directly when it is already loaded', () => {
    stubFonts({ loaded: true });
    run();
    expect(root().getAttribute('data-pf')).toBe('instant');
  });

  it('shows it directly when this browser loaded it before (cached)', async () => {
    localStorage.setItem(DISPLAY_FONT_CACHED_KEY, '1');
    stubFonts();
    run();
    expect(root().getAttribute('data-pf')).toBe('instant');
    await flush();
    expect(root().getAttribute('data-pf')).toBe('instant');
  });

  it('never leaves the text in the fallback: a failed load shows the Playfair layer (drawn in its own fallback)', async () => {
    stubFonts({ load: () => Promise.reject(new Error('blocked')) });
    run();
    await flush();
    expect(root().getAttribute('data-pf')).toBe('instant');
  });

  it('without document.fonts, shows it directly', () => {
    run();
    expect(root().getAttribute('data-pf')).toBe('instant');
  });

  it('waits for the stylesheet when the face is not declared yet, then decides', async () => {
    const fonts = stubFonts({ faces: [] });
    const ready = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    run();
    expect(fonts.load).not.toHaveBeenCalled();
    expect(root().hasAttribute('data-pf')).toBe(false);
    ready.mockRestore();
    fonts.forEach = (fn) => fn({ family: '"playfairDisplay"' });
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    expect(fonts.load).toHaveBeenCalled();
    expect(root().getAttribute('data-pf')).toBe('ready');
  });
});

describe('splitFontFamily', () => {
  it("splits next/font's family into the face and its metric-matched fallback", () => {
    expect(splitFontFamily("'playfairDisplay', 'playfairDisplay Fallback'")).toEqual({
      face: "'playfairDisplay'",
      fallback: "'playfairDisplay Fallback'",
    });
    expect(splitFontFamily("'Solo'")).toEqual({ face: "'Solo'", fallback: "'Solo'" });
  });
});
