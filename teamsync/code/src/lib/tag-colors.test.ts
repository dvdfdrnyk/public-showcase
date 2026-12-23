import { describe, it, expect } from 'vitest';
import { hexToHsl } from './color';
import {
  GRAY_CHROMA,
  TAG_COLOR_LIGHTNESS,
  TAG_COLOR_SATURATION,
  TAG_HUE_MIN_GAP,
  hueDistance,
  randomTagColor,
  randomTagHue,
  tagHue,
} from './tag-colors';

/**
 * Row 2c, C6, Q3, Q4 (v2.0.10): a new tag color is any hue at hsl(h 65% 58%),
 * at least TAG_HUE_MIN_GAP degrees from the team's hues, stored as hex.
 * Acceptance hook 5: the helper is exported with its hue rule named.
 */

/** A seeded generator, so each draw is repeatable. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** The demo's five fixed people (demo/fixtures.ts). */
const DEMO_TEAM = ['#10B981', '#3B82F6', '#F59E0B', '#8B5CF6', '#EC4899'];

function minDistance(hue: number, colors: string[]): number {
  return Math.min(...colors.map(tagHue).filter((h): h is number => h !== null).map((h) => hueDistance(hue, h)));
}

describe('the named rule', () => {
  it('is C6\'s strength and a 30° hue gap', () => {
    expect(TAG_COLOR_SATURATION).toBe(65);
    expect(TAG_COLOR_LIGHTNESS).toBe(58);
    expect(TAG_HUE_MIN_GAP).toBe(30);
  });

  it('measures hue distance around the wheel', () => {
    expect(hueDistance(350, 10)).toBe(20);
    expect(hueDistance(10, 350)).toBe(20);
    expect(hueDistance(0, 180)).toBe(180);
    expect(hueDistance(90, 90)).toBe(0);
    expect(hueDistance(30, 390)).toBe(0);
  });

  it('reads a hue from a colored hex, and none from grays or other values', () => {
    expect(tagHue('#3B82F6')).toBeCloseTo(217, 0);
    expect(tagHue('#A39C8F')).toBeNull(); // the old demo visitor gray
    expect(tagHue('#6b7280')).toBeNull(); // Settings' fallback
    expect(tagHue('#808080')).toBeNull();
    expect(tagHue('blue')).toBeNull();
    expect(tagHue(undefined)).toBeNull();
    expect(GRAY_CHROMA).toBeGreaterThan(0);
  });
});

describe('randomTagHue: at least 30° from every hue the team uses', () => {
  it('uses the whole wheel when the team has no hues (or only grays)', () => {
    expect(randomTagHue([], () => 0)).toBe(0);
    expect(randomTagHue(['#A39C8F', 'not a color'], () => 0.5)).toBe(180);
  });

  it('keeps the gap from the demo team on every draw', () => {
    const random = seeded(7);
    for (let i = 0; i < 2000; i++) {
      const hue = randomTagHue(DEMO_TEAM, random);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
      expect(minDistance(hue, DEMO_TEAM), `draw ${i}: ${hue}`).toBeGreaterThanOrEqual(TAG_HUE_MIN_GAP);
    }
  });

  it('draws from every free hue, not only one arc', () => {
    // The demo team leaves three arcs: about 68°–130°, 288°–300° and 0°–8°.
    const random = seeded(11);
    const hues = Array.from({ length: 3000 }, () => randomTagHue(DEMO_TEAM, random));
    expect(hues.some((h) => h > 60 && h < 140)).toBe(true);
    expect(hues.some((h) => h > 280 && h < 310)).toBe(true);
    expect(hues.some((h) => h < 15 || h > 355)).toBe(true);
  });

  it('keeps the gap from one color on both sides', () => {
    for (const r of [0, 0.25, 0.5, 0.75, 0.999999]) {
      expect(hueDistance(randomTagHue(['#FF0000'], () => r), 0)).toBeGreaterThanOrEqual(TAG_HUE_MIN_GAP);
    }
  });

  it('on a team too large for the gap, takes the hue farthest from all of them', () => {
    // Twelve hues 30° apart leave no hue 30° from all of them: the farthest is 15° from two.
    const twelve = Array.from({ length: 12 }, (_, i) => hslHex(i * 30));
    const hue = randomTagHue(twelve, seeded(3));
    expect(minDistance(hue, twelve)).toBeCloseTo(15, 0);

    // Uneven: the widest gap wins, whatever the random number.
    const crowded = [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 300, 320, 340].map(hslHex);
    for (const r of [0, 0.5, 0.99]) expect(randomTagHue(crowded, () => r)).toBeCloseTo(280, 0);
  });
});

describe('randomTagColor: hsl(h 65% 58%) as #RRGGBB', () => {
  it('returns hex only, at C6\'s strength, still clear of the team within rounding', () => {
    const random = seeded(42);
    for (let i = 0; i < 500; i++) {
      const color = randomTagColor(DEMO_TEAM, random);
      expect(color).toMatch(/^#[0-9A-F]{6}$/);
      const hsl = hexToHsl(color)!;
      expect(Math.abs(hsl.s - TAG_COLOR_SATURATION), color).toBeLessThan(1);
      expect(Math.abs(hsl.l - TAG_COLOR_LIGHTNESS), color).toBeLessThan(0.5);
      expect(minDistance(hsl.h, DEMO_TEAM), color).toBeGreaterThan(TAG_HUE_MIN_GAP - 0.5);
    }
  });

  it('defaults to Math.random', () => {
    expect(randomTagColor([])).toMatch(/^#[0-9A-F]{6}$/);
  });
});

function hslHex(h: number): string {
  // The same strength the helper draws, so each team hue is exact within rounding.
  return randomTagColor([], () => h / 360);
}
