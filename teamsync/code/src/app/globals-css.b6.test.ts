import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * B6 (v2.0.10): the page fade-in on every full load is commented out, not
 * deleted. David 2026-12-21: "actually sorry do not delete yet: hide it first
 * with comments, then check if anything changes". It is deleted only in a
 * later pass, on his word; this keeps it from coming back on its own.
 */

const css = readFileSync(path.resolve(__dirname, 'globals.css'), 'utf8');
const activeCss = css.replace(/\/\*[\s\S]*?\*\//g, '');

function bodyRule(): string | null {
  const m = activeCss.match(/(^|\n)body\s*\{([^}]*)\}/);
  return m ? m[2] : null;
}

describe('B6: the page fade-in is commented out', () => {
  it('body has no animation, and the fade-in keyframes are not active', () => {
    const body = bodyRule();
    expect(body).not.toBeNull();
    expect(body).toMatch(/background-color/);
    expect(body).not.toMatch(/animation/);
    expect(activeCss).not.toMatch(/@keyframes\s+fade-in/);
  });

  it('the rule and its keyframes are kept in comments, with the date and David’s words', () => {
    expect(css).toMatch(/\/\*[^]*?@keyframes fade-in \{[^]*?\*\//);
    expect(css).toMatch(/\/\*[^]*?animation: fade-in 0\.25s ease;[^]*?\*\//);
    expect(css.match(/David 2026-12-21: hide first, check, delete later\./g)?.length).toBe(2);
    expect(css.match(/commented out 2026-12-22/g)?.length).toBe(2);
  });
});
