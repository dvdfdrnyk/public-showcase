import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

/**
 * v2.0.10 batch 4, read as text (jsdom applies no stylesheet; the browser pass
 * measures what it does): the pill rule for every button and pill (row 7, C7),
 * the TODAY check's box and draw (row 7, B5), the save status (row 6), and the
 * call sites that use the rule.
 */

const css = readFileSync(path.resolve(__dirname, 'globals.css'), 'utf8');
const activeCss = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first `{…}` block after `selector`. */
function cssBlock(source: string, selector: RegExp): string {
  const start = source.search(selector);
  expect(start, String(selector)).toBeGreaterThanOrEqual(0);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error(`no block after ${selector}`);
}

const squash = (s: string) => s.replace(/\s+/g, ' ');

describe('the pill rule (row 7, C7): btn-trim', () => {
  const rule = squash(cssBlock(activeCss, /@utility btn-trim\b/));

  it('trims the text to its capitals, with square corners', () => {
    expect(rule).toContain('text-box: trim-both cap alphabetic;');
    expect(rule).toContain('border-radius: 0;');
    // A flex button's label (a child element) is trimmed too, and an icon or spinner takes the capitals' height.
    expect(rule).toMatch(/& > \* \{ text-box: trim-both cap alphabetic; \}/);
    expect(rule).toMatch(/& > :is\(svg, img, \.animate-spin\) \{ margin-block: calc\(\(1cap - 1lh\) \/ 2\); \}/);
  });

  it('keeps each button’s height: --py = (H − 1cap) / 2, H the padding box it had', () => {
    expect(rule).toContain('--btn-h: calc(1lh + 2 * var(--btn-pad));');
    expect(rule).toContain('--py: calc((var(--btn-h) - 1cap) / 2);');
    // The sides equal the top and bottom; the trailing letter spacing comes off the right.
    expect(rule).toContain('--px: var(--py);');
    expect(rule).toContain('padding: var(--py) calc(var(--px) - var(--tw-tracking, 0em)) var(--py) var(--px);');
    expect(squash(activeCss)).toMatch(/@property --btn-pad \{ syntax: "<length>"; inherits: false; initial-value: 8px; \}/);
    expect(squash(cssBlock(activeCss, /@utility btn-pad-\*/))).toContain('--btn-pad: calc(var(--spacing) * --value(number));');
  });

  it('falls back to the reel’s formula where text-box is missing', () => {
    const fallback = squash(cssBlock(rule, /@supports not \(text-box: trim-both cap alphabetic\)/));
    expect(fallback).toContain('--py: calc((var(--btn-h) - 1lh) / 2);');
    expect(fallback).toContain('--px: calc(var(--py) + (1lh - 1cap) / 2);');
  });
});

describe('the TODAY check (row 7, B5)', () => {
  it('is a one-line square with negative block margins of (1cap − 1lh) / 2, widening over 150 ms', () => {
    const box = squash(cssBlock(activeCss, /\.today-check \{/));
    expect(box).toContain('width: 0;');
    expect(box).toContain('height: 1lh;');
    expect(box).toContain('margin-block: calc((1cap - 1lh) / 2);');
    // It eases only after a press ([data-animate]): never on load, nor while the fonts swap in.
    expect(box).not.toContain('transition');
    const pressed = squash(cssBlock(activeCss, /\.today-check\[data-animate\] \{/));
    expect(pressed).toContain('width var(--motion-base) var(--motion-ease-css-in-out)');
    expect(pressed).toContain('margin var(--motion-base) var(--motion-ease-css-in-out)');
    const on = squash(cssBlock(activeCss, /\.today-check\[data-on\] \{/));
    expect(on).toContain('width: 1lh;');
  });

  it('is placed sideways by its ink: flush with the group, the block padding from the word', () => {
    // The ink spans 1.293 to 12.8 of the 14-unit box (the path with its 2-unit stroke).
    const on = squash(cssBlock(activeCss, /\.today-check\[data-on\] \{/));
    expect(on).toContain('margin-inline-start: calc(1lh * -1.293 / 14);');
    // (--btn-h − 1lh) / 2 is the button's --btn-pad, which doesn't inherit; the ink ends 1.2/14 inside the box.
    expect(on).toContain('margin-inline-end: calc((var(--btn-h, calc(1lh + 1em)) - 1lh) / 2 - 1lh * 1.2 / 14);');
    expect(squash(cssBlock(activeCss, /@utility btn-trim\b/))).toContain('--btn-h: calc(1lh + 2 * var(--btn-pad));');
  });

  it('draws over 350 ms on the tokens, after its delay, undrawn until then', () => {
    const draw = squash(cssBlock(activeCss, /\.animate-draw-check \{/));
    expect(draw).toBe(' animation: draw-check var(--motion-draw) var(--motion-ease-out) var(--draw-check-delay, 0ms) both; ');
    expect(activeCss).not.toMatch(/draw-check 0\.35s|ease-out forwards/);
  });
});

describe('the save status (row 6)', () => {
  it('keeps one line’s height and fades over 150 ms, CSS ease-in-out', () => {
    const box = squash(cssBlock(activeCss, /\.save-status \{/));
    expect(box).toContain('height: 1lh;');
    expect(box).toContain('opacity: 0;');
    expect(box).toContain('transition: opacity var(--motion-base) var(--motion-ease-css-in-out);');
  });

  it('dips and returns as one 150 ms animation per change, down at its middle', () => {
    for (const name of ['a', 'b']) {
      const frames = squash(cssBlock(activeCss, new RegExp(`@keyframes save-status-dip-${name}\\b`)));
      expect(frames).toMatch(/0%, 100% \{ opacity: 1; \} 50% \{ opacity: 0; \}/);
      expect(squash(cssBlock(activeCss, new RegExp(`\\.save-status\\[data-dip="${name}"\\]`)))).toContain(
        `animation: save-status-dip-${name} var(--motion-base) var(--motion-ease-css-in-out);`,
      );
    }
  });

  it('the switch slides its thumb over 150 ms', () => {
    const thumb = squash(cssBlock(activeCss, /\.ts-switch > input \+ span \{/));
    expect(thumb).toContain('transform var(--motion-base) var(--motion-ease-css-in-out)');
  });
});

describe('a closed drawer’s skeleton holds still', () => {
  it('pauses the shimmer inside an inert overlay layer', () => {
    expect(squash(cssBlock(activeCss, /\[data-overlay-layer\]\[inert\] \.sk-mask \{/))).toContain(
      'animation-play-state: paused;',
    );
  });
});

describe('the call sites (row 7, C7)', () => {
  const root = path.resolve(__dirname, '..');
  const files: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(full);
    }
  })(root);
  // Comments blanked (line breaks kept), so a class named in prose isn't a call site.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  const literals = files.flatMap((file) => {
    const text = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(/(^|[^:'"`])(\/\/[^\n]*)/g, (_, lead: string, comment: string) => lead + blank(comment));
    const rel = path.relative(root, file).split(path.sep).join('/');
    return [...text.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*btn-trim(?:(?!\1)[^\\]|\\.)*?)\1/g)].map((m) => ({
      where: `${rel}:${text.slice(0, m.index).split('\n').length}`,
      cls: m[2],
    }));
  });

  it('about 80–110 call sites use the rule', () => {
    expect(literals.length).toBeGreaterThanOrEqual(80);
  });

  it('every one names its height (btn-pad-N) and keeps no padding or round corners of its own', () => {
    const bad = literals
      .filter(({ cls }) => !/\bbtn-pad-/.test(cls) || /(^|\s)(px|py|p)-[\d.]+(\s|$)|rounded-full/.test(cls))
      .map(({ where, cls }) => `${where} ${cls.replace(/\s+/g, ' ')}`);
    expect(bad).toEqual([]);
  });
});
