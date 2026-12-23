/**
 * Color helpers (v2.0.10 motion pass, rows 2b and 2c).
 *
 * Tag colors are stored as `#RRGGBB` only: the account route's allowlist,
 * the model's `match`, and the `${color}28` alpha suffixes the UI appends all
 * assume it. So colors drawn in HSL (lib/tag-colors.ts) are converted here
 * before they're stored or sent.
 *
 * Pure: no React and no `'use client'`, so server code, client code and tests
 * can all import it.
 */

/** TeamSync's dark text (`--midnight`), for initials on a light fill. */
export const TEXT_DARK = '#121212';
/** TeamSync's light text (`--ivory`), for initials on a dark fill. */
export const TEXT_LIGHT = '#EFECE7';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  /** Hue in degrees, 0 to under 360. */
  h: number;
  /** Saturation in percent, 0 to 100. */
  s: number;
  /** Lightness in percent, 0 to 100. */
  l: number;
}

const HEX6 = /^#([0-9a-fA-F]{6})$/;
const HEX3 = /^#([0-9a-fA-F]{3})$/;

/** `#RRGGBB` (or `#RGB`) as 0–255 channels; null for anything else. */
export function parseHex(hex: unknown): Rgb | null {
  if (typeof hex !== 'string') return null;
  const value = hex.trim();
  const six = HEX6.exec(value);
  if (six) {
    const n = parseInt(six[1], 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }
  const three = HEX3.exec(value);
  if (three) {
    const [r, g, b] = three[1].split('').map((c) => parseInt(c + c, 16));
    return { r, g, b };
  }
  return null;
}

function channelHex(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

/** 0–255 channels as `#RRGGBB` (upper case, as the stored defaults are written). */
export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${channelHex(r)}${channelHex(g)}${channelHex(b)}`;
}

/** HSL (degrees, percent, percent) as `#RRGGBB`. */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const light = Math.min(100, Math.max(0, l)) / 100;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex({ r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 });
}

/** `#RRGGBB` as HSL (degrees, percent, percent); null when it isn't a hex color. */
export function hexToHsl(hex: unknown): Hsl | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: s * 100, l: l * 100 };
}

/** How far a color is from gray: its chroma, 0 (gray) to 1. Null when it isn't a hex color. */
export function chroma(hex: unknown): number | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  return (Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)) / 255;
}

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance, 0 (black) to 1 (white); null when it isn't a hex color. */
export function relativeLuminance(hex: unknown): number | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  return 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
}

/** WCAG contrast ratio between two hex colors, 1 to 21; null when either isn't a hex color. */
export function contrastRatio(a: unknown, b: unknown): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The text color for initials on a filled background: TeamSync's dark or
 * light text, whichever contrasts more with it (row 2b: "initials dark or
 * light by contrast"). Anything that isn't a hex color gets the light text,
 * as the app's text is by default.
 */
export function readableTextColor(background: unknown): typeof TEXT_DARK | typeof TEXT_LIGHT {
  const dark = contrastRatio(background, TEXT_DARK);
  const light = contrastRatio(background, TEXT_LIGHT);
  if (dark === null || light === null) return TEXT_LIGHT;
  return dark > light ? TEXT_DARK : TEXT_LIGHT;
}
