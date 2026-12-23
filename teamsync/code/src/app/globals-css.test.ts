import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * globals.css's reduced-motion block (v2.0.10; David: "yes, honor it"), with
 * Q1's loop rule, read as text: jsdom applies no stylesheet, so this is how
 * the rule is checked here; the browser pass checks what it does.
 */

const css = readFileSync(path.resolve(__dirname, 'globals.css'), 'utf8');
const activeCss = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first `{…}` block after `selector`. */
function cssBlock(source: string, selector: RegExp): string | null {
  const start = source.search(selector);
  if (start < 0) return null;
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  return null;
}

describe('reduced motion', () => {
  const media = cssBlock(activeCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  it('has one prefers-reduced-motion block', () => {
    expect(activeCss.match(/@media\s*\(prefers-reduced-motion/g)?.length).toBe(1);
    expect(media).not.toBeNull();
  });

  it('makes every transition and animation effectively instant (0.01ms, so the end events still fire)', () => {
    const all = cssBlock(media!, /\*,\s*\*::before,\s*\*::after\s*\{/);
    expect(all).not.toBeNull();
    for (const rule of [
      /transition-duration:\s*0\.01ms\s*!important/,
      /transition-delay:\s*0ms\s*!important/,
      /animation-duration:\s*0\.01ms\s*!important/,
      /animation-delay:\s*0ms\s*!important/,
      /animation-iteration-count:\s*1\s*!important/,
      /scroll-behavior:\s*auto\s*!important/,
    ]) {
      expect(all).toMatch(rule);
    }
  });

  it('Q1: pulses (and the shimmer) stop, spinners keep turning', () => {
    // The skeleton shimmer (.sk-mask, v2.0.10 row 10) stops with the pulses.
    expect(cssBlock(media!, /\.animate-pulse,\s*\.sk-mask\s*\{/)).toMatch(/animation:\s*none\s*!important/);
    expect(cssBlock(media!, /\.animate-spin\s*\{/)).toMatch(/animation:\s*var\(--animate-spin\)\s*!important/);
  });
});
