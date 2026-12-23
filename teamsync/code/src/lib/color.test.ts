import { describe, it, expect } from 'vitest';
import {
  TEXT_DARK,
  TEXT_LIGHT,
  chroma,
  contrastRatio,
  hexToHsl,
  hslToHex,
  parseHex,
  readableTextColor,
  relativeLuminance,
  rgbToHex,
} from './color';

/** Row 2b's contrast rule and row 2c's hex conversion (v2.0.10). */

describe('hex and HSL', () => {
  it('parses #RRGGBB and #RGB, and nothing else', () => {
    expect(parseHex('#3B82F6')).toEqual({ r: 0x3b, g: 0x82, b: 0xf6 });
    expect(parseHex('#3b82f6')).toEqual({ r: 0x3b, g: 0x82, b: 0xf6 });
    expect(parseHex('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    for (const bad of ['', '3B82F6', '#3B82F', 'hsl(0 65% 58%)', 'red', null, undefined, 42]) {
      expect(parseHex(bad), String(bad)).toBeNull();
    }
  });

  it('writes upper-case #RRGGBB, as the stored defaults are written', () => {
    expect(rgbToHex({ r: 59, g: 130, b: 246 })).toBe('#3B82F6');
    expect(rgbToHex({ r: -4, g: 300, b: 0.4 })).toBe('#00FF00');
  });

  it('converts HSL to hex', () => {
    expect(hslToHex(0, 100, 50)).toBe('#FF0000');
    expect(hslToHex(120, 100, 50)).toBe('#00FF00');
    expect(hslToHex(240, 100, 50)).toBe('#0000FF');
    expect(hslToHex(0, 0, 100)).toBe('#FFFFFF');
    expect(hslToHex(360, 100, 50)).toBe('#FF0000');
    expect(hslToHex(-120, 100, 50)).toBe('#0000FF');
    // C6's strength: hsl(h 65% 58%).
    expect(hslToHex(210, 65, 58)).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('round-trips through HSL within rounding', () => {
    for (let h = 0; h < 360; h += 7) {
      const back = hexToHsl(hslToHex(h, 65, 58))!;
      expect(Math.min(Math.abs(back.h - h), 360 - Math.abs(back.h - h)), `hue ${h}`).toBeLessThan(0.5);
      expect(Math.abs(back.s - 65), `hue ${h}`).toBeLessThan(1);
      expect(Math.abs(back.l - 58), `hue ${h}`).toBeLessThan(0.5);
    }
    expect(hexToHsl('#808080')).toEqual({ h: 0, s: 0, l: expect.closeTo(50.2, 1) });
    expect(hexToHsl('nope')).toBeNull();
  });

  it('measures chroma: grays are near 0', () => {
    expect(chroma('#A39C8F')).toBeLessThan(0.1);
    expect(chroma('#6b7280')).toBeLessThan(0.1);
    expect(chroma('#3B82F6')).toBeGreaterThan(0.5);
    expect(chroma('x')).toBeNull();
  });
});

describe('readableTextColor: initials dark or light by contrast (row 2b)', () => {
  it('uses the WCAG luminance and contrast ratio', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBe(1);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#3B82F6', '#3B82F6')).toBe(1);
    expect(contrastRatio('#3B82F6', 'blue')).toBeNull();
  });

  it('picks dark text on light fills and light text on dark fills', () => {
    expect(readableTextColor('#FFFFFF')).toBe(TEXT_DARK);
    expect(readableTextColor('#F59E0B')).toBe(TEXT_DARK); // amber: white was about 2.1:1
    expect(readableTextColor('#10B981')).toBe(TEXT_DARK);
    expect(readableTextColor('#121212')).toBe(TEXT_LIGHT);
    expect(readableTextColor('#2E2E2E')).toBe(TEXT_LIGHT);
    expect(readableTextColor('#1E3A8A')).toBe(TEXT_LIGHT);
  });

  it('always picks the one with the higher contrast', () => {
    for (let h = 0; h < 360; h += 5) {
      for (const l of [20, 40, 58, 75]) {
        const fill = hslToHex(h, 65, l);
        const picked = readableTextColor(fill);
        const other = picked === TEXT_DARK ? TEXT_LIGHT : TEXT_DARK;
        expect(contrastRatio(fill, picked)!, fill).toBeGreaterThanOrEqual(contrastRatio(fill, other)!);
      }
    }
  });

  it('gives the light text to anything that is not a hex color', () => {
    expect(readableTextColor(undefined)).toBe(TEXT_LIGHT);
    expect(readableTextColor('hsl(0 65% 58%)')).toBe(TEXT_LIGHT);
  });
});
