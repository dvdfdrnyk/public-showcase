/**
 * N6 guard: the demo's members and its code-named visitor follow the display
 * name rule (lib/display-name.ts): every seeded name is already in stored
 * form, no two active members share a key, and a visitor named after any
 * access code (seed.ts, and Swap's rename in lib/demo-admin.ts) can never
 * take a seeded member's key.
 */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { DEMO_PEOPLE } from './fixtures';
import { displayNameKey, normalizeDisplayName } from '@/lib/display-name';
import { ACCESS_CODE_ALPHABET, drawAccessCode, normalizeAccessCode } from '@/lib/access-code';

describe('demo names follow the display-name rule', () => {
  it('every seeded name is already normalized', () => {
    for (const p of DEMO_PEOPLE) expect(normalizeDisplayName(p.name), p.key).toEqual({ ok: true, name: p.name });
  });

  it('no two seeded members share a key', () => {
    const keys = DEMO_PEOPLE.map((p) => displayNameKey(p.name));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a visitor named after an access code has a valid name no seeded member has', () => {
    const seeded = new Set(DEMO_PEOPLE.filter((p) => p.key !== 'visitor').map((p) => displayNameKey(p.name)));
    // The extremes of the alphabet, and a sample of random codes.
    const codes = [
      normalizeAccessCode(ACCESS_CODE_ALPHABET[0].repeat(8))!,
      normalizeAccessCode(ACCESS_CODE_ALPHABET.at(-1)!.repeat(8))!,
      ...Array.from({ length: 50 }, () => drawAccessCode((n) => randomBytes(n))),
    ];
    for (const code of codes) {
      expect(normalizeDisplayName(code), code).toEqual({ ok: true, name: code });
      expect(seeded.has(displayNameKey(code)), code).toBe(false);
    }
  });
});
