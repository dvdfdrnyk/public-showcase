import { chroma, hexToHsl, hslToHex } from './color';

/**
 * Random tag colors (v2.0.10 row 2c, C6, Q3, Q4).
 *
 * A new tag color is any hue at one fixed strength, `hsl(h 65% 58%)` (C6,
 * "Middle"), away from the hues the team already uses. It's used for:
 * - a new demo visitor, in each access code's copy (demo/seed.ts);
 * - a new member, who joins through GitHub (lib/member-color.ts);
 * - Settings' "Randomize color".
 *
 * Existing colors are never migrated or changed (Q3, Q4). David: "palettes
 * apply to the new defaults AND the randomizer pool as well. old colors do not
 * get modified nor migrated unless the user randomizes, at which point it
 * pulls from the new pool".
 *
 * The color is stored as `#RRGGBB`, never as `hsl(...)`: tag colors are
 * hex-only (the account route's allowlist, the model's `match`, the
 * `${color}28` alpha suffixes in the UI).
 *
 * Pure: no React, no database and no `'use client'`.
 */

/** C6: the saturation of every new tag color, in percent. */
export const TAG_COLOR_SATURATION = 65;
/** C6: the lightness of every new tag color, in percent. */
export const TAG_COLOR_LIGHTNESS = 58;

/**
 * The hue gap (row 2c's "avoiding hues near colors the team already uses"):
 * a new color's hue keeps at least this many degrees from every hue on the
 * team. On a team too large to leave such a hue, the hue farthest from all
 * of them is used instead.
 */
export const TAG_HUE_MIN_GAP = 30;

/**
 * Below this chroma (0–1) a color is a gray, which has no hue to avoid
 * (the demo's old visitor gray `#A39C8F` and Settings' `#6b7280` fallback).
 */
export const GRAY_CHROMA = 0.1;

/** The distance between two hues around the color wheel, 0 to 180 degrees. */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** The hue a tag color uses, in degrees; null for a gray or anything that isn't a hex color. */
export function tagHue(color: unknown): number | null {
  const c = chroma(color);
  if (c === null || c < GRAY_CHROMA) return null;
  return hexToHsl(color)?.h ?? null;
}

function wrap(hue: number): number {
  return ((hue % 360) + 360) % 360;
}

/**
 * A random hue at least TAG_HUE_MIN_GAP degrees from every hue in
 * `teamColors` (grays and non-hex values are ignored), drawn evenly from all
 * such hues. When none is left, the middle of the widest gap between the
 * team's hues: the hue farthest from all of them.
 *
 * `random` returns a number in [0, 1), as Math.random does (tests pass their own).
 */
export function randomTagHue(teamColors: Iterable<unknown>, random: () => number = Math.random): number {
  const hues = [...new Set([...teamColors].map(tagHue).filter((h): h is number => h !== null))].sort((a, b) => a - b);
  if (hues.length === 0) return wrap(random() * 360);

  // The free arcs: between each pair of neighboring hues, the part that is at
  // least the gap from both.
  const arcs: Array<{ start: number; length: number }> = [];
  let free = 0;
  let widest = { start: hues[0], length: 0 };
  hues.forEach((from, i) => {
    const to = i + 1 < hues.length ? hues[i + 1] : hues[0] + 360;
    const gap = to - from;
    if (gap > widest.length) widest = { start: from, length: gap };
    const length = gap - 2 * TAG_HUE_MIN_GAP;
    if (length > 0) {
      arcs.push({ start: from + TAG_HUE_MIN_GAP, length });
      free += length;
    }
  });

  // A team too large to leave a hue that far from all of its own.
  if (free === 0) return wrap(widest.start + widest.length / 2);

  let r = Math.min(Math.max(random(), 0), 1) * free;
  for (const arc of arcs) {
    if (r < arc.length) return wrap(arc.start + r);
    r -= arc.length;
  }
  const last = arcs[arcs.length - 1];
  return wrap(last.start + last.length);
}

/**
 * A new tag color: `hsl(h 65% 58%)` at a random hue away from the team's
 * (randomTagHue), as `#RRGGBB`. Converting to hex moves the hue by well under
 * half a degree.
 */
export function randomTagColor(teamColors: Iterable<unknown>, random: () => number = Math.random): string {
  return hslToHex(randomTagHue(teamColors, random), TAG_COLOR_SATURATION, TAG_COLOR_LIGHTNESS);
}
