import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { SKELETON_ROUTES } from '@/lib/skeleton';

/**
 * globals.css's loading rules (v2.0.10 batch 6: row 10, B6a, B6b), read as
 * text: jsdom applies no stylesheet. The browser pass checks what they do.
 * Durations and easings come from the motion tokens only.
 */

const css = readFileSync(path.resolve(__dirname, 'globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first `{…}` block after `selector`. */
function block(selector: RegExp): string {
  const start = css.search(selector);
  expect(start, String(selector)).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error('unclosed block');
}

describe('row 10, the skeleton', () => {
  it('the shimmer loops every 1.1 s (--motion-shimmer), linear, forever', () => {
    const mask = block(/\.sk-mask\s*\{/);
    expect(mask).toMatch(/animation:\s*sk-shimmer var\(--motion-shimmer\) linear infinite/);
    expect(mask).toMatch(/color:\s*transparent/);
    expect(css).toMatch(/--motion-shimmer:\s*1100ms/);
    expect(css).toMatch(/@keyframes sk-shimmer/);
  });

  it('the crossfade takes 120 ms, CSS ease-in-out (the token, not Tailwind’s class)', () => {
    expect(block(/\.sk-swap > \.sk-layer\s*\{/)).toMatch(
      /transition:\s*opacity var\(--motion-crossfade\) var\(--motion-ease-css-in-out\)/,
    );
  });

  it('the ghost shows only when its route’s skeleton was drawn, and fades out over 120 ms', () => {
    expect(block(/\.sk-ghost\s*\{/)).toMatch(/display:\s*none/);
    for (const route of SKELETON_ROUTES) {
      expect(css).toContain(`html[data-sk-shown="${route}"] .sk-ghost[data-sk-ghost="${route}"]`);
    }
    expect(block(/html\[data-sk-shown="projects"\][^{]*\{/)).toMatch(
      /animation:\s*sk-ghost-out var\(--motion-crossfade\) var\(--motion-ease-css-in-out\) forwards/,
    );
  });

  it('the Projects skeleton shows the view in html[data-view], the grid by default', () => {
    expect(block(/\.sk-view-list,\s*\.sk-view-table\s*\{/)).toMatch(/display:\s*none/);
    expect(css).toMatch(/html\[data-view="list"\] \.sk-view-grid/);
    expect(css).toMatch(/html\[data-view="table"\] \.sk-view-table/);
  });
});

describe('the font switch: the Projects header wraps by width', () => {
  it('one line from md; below md the buttons join the header row; below 480 px they share their own line', () => {
    expect(block(/\.projects-header-actions\s*\{/)).toMatch(/display:\s*flex/);
    const md = css.slice(css.search(/@media \(max-width: 767\.98px\)\s*\{\s*\.projects-header-actions/));
    expect(md).toMatch(/^@media \(max-width: 767\.98px\)\s*\{\s*\.projects-header-actions\s*\{\s*display:\s*contents;/);
    const narrow = css.slice(css.search(/@media \(max-width: 479\.98px\)\s*\{\s*\.projects-header-actions/));
    expect(narrow).toMatch(/\.projects-header-actions\s*\{\s*display:\s*flex;\s*width:\s*100%;/);
    expect(narrow).toMatch(/\.projects-view-selector\s*\{\s*flex:\s*1 1 0%;\s*min-width:\s*0;/);
    // The narrow rule comes after the md one, so it wins below 480 px.
    expect(css.search(/@media \(max-width: 479\.98px\)/)).toBeGreaterThan(css.search(/@media \(max-width: 767\.98px\)/));
  });
});

describe('B6b, how the page appears', () => {
  it('the header, the demo banner and the skeleton fade in together over 150 ms, CSS ease-in-out', () => {
    const rule = block(/\[data-app-nav\],\s*\.demo-banner,\s*\.sk-root\s*\{/);
    expect(rule).toMatch(/animation:\s*page-in var\(--motion-base\) var\(--motion-ease-css-in-out\) backwards/);
  });

  it('leaves the service-worker bar and the demo toasts out, and the old body fade commented out', () => {
    const rule = css.match(/([^{}]*)\{[^{}]*animation:\s*page-in/)![1];
    expect(rule).not.toMatch(/toast|service|sw-/i);
    expect(block(/(^|\n)body\s*\{/)).not.toMatch(/animation/);
  });
});

describe('B6a, the display font', () => {
  it('two layers in one cell: the fallback in ::before (empty alt text) and the Playfair text', () => {
    const before = block(/\.pf-swap::before\s*\{/);
    expect(before).toMatch(/content:\s*attr\(data-text\) \/ ""/);
    expect(before).toMatch(/font-family:\s*var\(--font-display-fallback/);
    expect(before).toMatch(/grid-area:\s*1 \/ 1/);
    expect(block(/\.pf-swap > \.pf-face\s*\{/)).toMatch(/opacity:\s*0/);
  });

  it('crossfades over 200 ms, CSS ease-in-out, and not at all when Playfair was already there', () => {
    expect(block(/\.pf-swap::before\s*\{/)).toMatch(/transition:\s*opacity var\(--motion-slow\) var\(--motion-ease-css-in-out\)/);
    expect(block(/\.pf-swap > \.pf-face\s*\{/)).toMatch(/transition:\s*opacity var\(--motion-slow\) var\(--motion-ease-css-in-out\)/);
    expect(block(/html\[data-pf="instant"\] \.pf-swap::before,/)).toMatch(/transition:\s*none/);
  });
});

describe('reduced motion', () => {
  it('stops the shimmer and leaves the skeleton flat (Q1)', () => {
    const media = css.slice(css.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/));
    expect(media).toMatch(/\.animate-pulse,\s*\.sk-mask\s*\{\s*animation:\s*none !important;/);
    expect(media).toMatch(/\.sk-mask\s*\{\s*background-image:\s*none !important;/);
  });
});
