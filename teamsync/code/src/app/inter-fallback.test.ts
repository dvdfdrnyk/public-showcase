/**
 * D1 (v2.0.11): Inter's fallback faces (inter-fallback.css). The widths were
 * fitted and measured in the browser (the file's header); these checks keep
 * the file whole: one family, Arial or Arial Bold, every weight from 100 to
 * 900 in one range, each basic character in exactly one face per range, and
 * Inter's ascent and descent at every size-adjust (so a line box never
 * changes). And the layout uses it as Inter's fallback.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

const css = readFileSync(path.join(__dirname, 'inter-fallback.css'), 'utf8');
const layout = readFileSync(path.join(__dirname, 'layout.tsx'), 'utf8');

interface Face {
  family: string;
  src: string;
  weight: [number, number];
  size: number;
  ascent: number;
  descent: number;
  lineGap: number;
  codepoints: number[];
}

function codepoints(range: string): number[] {
  return range.split(',').flatMap((part) => {
    const [a, b] = part.trim().replace(/^U\+/, '').split('-');
    const from = parseInt(a, 16);
    const to = b ? parseInt(b, 16) : from;
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}

const faces: Face[] = [...css.matchAll(/@font-face\{([^}]*)\}/g)].map(([, body]) => {
  const prop = (name: string) => new RegExp(`${name}:([^;]+)`).exec(body)?.[1].trim() ?? '';
  const [lo, hi] = prop('font-weight').split(' ').map(Number);
  return {
    family: prop('font-family'),
    src: prop('src'),
    weight: [lo, hi],
    size: parseFloat(prop('size-adjust')),
    ascent: parseFloat(prop('ascent-override')),
    descent: parseFloat(prop('descent-override')),
    lineGap: parseFloat(prop('line-gap-override')),
    codepoints: codepoints(prop('unicode-range')),
  };
});

const BANDS: Array<[number, number]> = [
  [100, 449],
  [450, 549],
  [550, 649],
  [650, 900],
];
const BASIC = [0x20, ...Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => 0x21 + i)];

describe('Inter’s fallback faces (D1, v2.0.11)', () => {
  it('one family, local Arial (regular up to 549, bold from 550), in four weight ranges covering 100–900', () => {
    expect(faces.length).toBeGreaterThan(40);
    for (const f of faces) {
      expect(f.family).toBe('"TeamSyncInterFallback"');
      expect(f.src).toBe(f.weight[0] >= 550 ? 'local("Arial Bold"),local("Arial-BoldMT")' : 'local("Arial"),local("ArialMT")');
    }
    const ranges = [...new Set(faces.map((f) => f.weight.join(' ')))];
    expect(ranges).toEqual(BANDS.map((b) => b.join(' ')));
  });

  it.each(BANDS)('weights %i–%i: every printable ASCII character is in exactly one face', (lo, hi) => {
    const inBand = faces.filter((f) => f.weight[0] === lo && f.weight[1] === hi);
    for (const cp of BASIC) {
      expect(inBand.filter((f) => f.codepoints.includes(cp)).length, `U+${cp.toString(16)}`).toBe(1);
    }
  });

  it('every face keeps Inter’s ascent (1984/2048) and descent (494/2048) at its size-adjust, with no line gap', () => {
    for (const f of faces) {
      expect(f.size).toBeGreaterThan(80);
      expect(f.size).toBeLessThan(150);
      expect((f.ascent * f.size) / 100).toBeCloseTo((1984 / 2048) * 100, 1);
      expect((f.descent * f.size) / 100).toBeCloseTo((494 / 2048) * 100, 1);
      expect(f.lineGap).toBe(0);
    }
  });

  it('the layout loads it and names it as Inter’s fallback, with next/font’s own adjusted Arial off', () => {
    expect(layout).toContain('import "./inter-fallback.css";');
    expect(layout).toMatch(/adjustFontFallback: false,\s*fallback: \["TeamSyncInterFallback"\]/);
  });
});
