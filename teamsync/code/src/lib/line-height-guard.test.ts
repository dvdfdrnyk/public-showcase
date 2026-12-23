import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

/**
 * Fixed px line heights (v2.0.10, the font-switch fix David approved in round
 * 4: "every text style has a fixed px line height (as Tailwind's text-* sizes
 * give: 12/16, 14/20, 24/32)").
 *
 * Tailwind's named sizes (text-xs, text-sm, …) set their own line height. An
 * arbitrary size, `text-[11px]`, sets none, so its text took whatever its
 * parent had. Each one now names its own, `text-[11px]/[16px]`, on this
 * scale: 9/12, 10/14, 11/16, 12/16, 13/18. A few keep a value they already
 * had (pills on PILL_CLASS's 16px, the demo banner's 15px, Memory's 20px
 * definitions). Inline styles with a literal fontSize carry a px lineHeight
 * too. The code editor (CodeFileEditor) keeps its own.
 *
 * This fails when a new arbitrary size or inline fontSize arrives without one.
 */

const root = path.resolve(__dirname, '..');

/** Files whose inline font sizes are exempt, and why. */
const INLINE_EXEMPT: Record<string, string> = {
  'components/repo/CodeFileEditor.tsx': 'the code editor keeps its own line heights',
  'components/Wordmark.tsx': 'the DEMO pill is sized in em of its own rem font (leading-[1.4]), by design',
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

const files = sourceFiles(root).map((file) => ({
  rel: path.relative(root, file).split(path.sep).join('/'),
  text: readFileSync(file, 'utf8'),
}));

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

/** The object literal around `index` (between its braces), or null. */
function enclosingObject(text: string, index: number): string | null {
  let depth = 0;
  let start = -1;
  for (let k = index; k >= 0; k--) {
    if (text[k] === '}') depth++;
    else if (text[k] === '{' && depth-- === 0) {
      start = k;
      break;
    }
  }
  if (start < 0) return null;
  depth = 0;
  for (let k = index; k < text.length; k++) {
    if (text[k] === '{') depth++;
    else if (text[k] === '}' && depth-- === 0) return text.slice(start, k + 1);
  }
  return null;
}

describe('fixed px line heights', () => {
  it('every arbitrary text size names a px line height: text-[Npx]/[Mpx]', () => {
    const missing: string[] = [];
    for (const { rel, text } of files) {
      for (const m of text.matchAll(/text-\[(\d+(?:\.\d+)?)px\](?!\/\[\d+(?:\.\d+)?px\])/g)) {
        missing.push(`${rel}:${lineOf(text, m.index!)} ${m[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every inline style with a literal fontSize also sets lineHeight', () => {
    const missing: string[] = [];
    for (const { rel, text } of files) {
      if (INLINE_EXEMPT[rel]) continue;
      for (const m of text.matchAll(/fontSize:\s*(\d+|'[^']+'|"[^"]+")/g)) {
        const object = enclosingObject(text, m.index!);
        if (object && !/lineHeight\s*:/.test(object)) missing.push(`${rel}:${lineOf(text, m.index!)} ${m[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the scale is the one Tailwind’s sizes use where they overlap (12/16)', () => {
    const uses = new Map<string, Set<string>>();
    for (const { text } of files) {
      for (const m of text.matchAll(/text-\[(\d+)px\]\/\[(\d+)px\]/g)) {
        if (!uses.has(m[1])) uses.set(m[1], new Set());
        uses.get(m[1])!.add(m[2]);
      }
    }
    expect([...(uses.get('12') ?? [])].sort()).toEqual(['16', '20']); // 20: Memory's definitions (were leading-relaxed)
    expect([...(uses.get('9') ?? [])]).toEqual(['12']);
    expect([...(uses.get('13') ?? [])]).toEqual(['18']);
  });
});
