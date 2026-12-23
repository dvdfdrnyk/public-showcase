/**
 * The access code's format (spec step 2), shared by the server and the
 * browser: `XXXX-XXXX` from a 32-letter alphabet with no 0/O or 1/I, about
 * 10^12 codes. Settings draws a new code in the host's browser and shows it
 * before it is saved (the New code, Swap and Reactivate modals); the server
 * checks it again before storing it.
 */

import { TEXT } from '@/lib/limits';

export const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ACCESS_CODE_LENGTH = 8;

/**
 * A code drawn from `randomBytes` (a source of uniform random bytes). The
 * alphabet has 32 letters, so each byte's low 5 bits pick one without bias.
 */
export function drawAccessCode(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(ACCESS_CODE_LENGTH);
  let raw = '';
  for (let i = 0; i < ACCESS_CODE_LENGTH; i++) raw += ACCESS_CODE_ALPHABET[bytes[i] & 31];
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** A fresh code drawn in the browser (or anywhere with Web Crypto). */
export function drawAccessCodeInBrowser(): string {
  return drawAccessCode((n) => crypto.getRandomValues(new Uint8Array(n)));
}

/**
 * The canonical form (`XXXX-XXXX`) of what someone typed: case, spaces and
 * the hyphen don't matter. Null for anything that can't be a code.
 */
export function normalizeAccessCode(input: unknown): string | null {
  // Only what a code can hold, before any other work: ASCII letters and
  // digits, spaces and hyphens. Upper-casing comes after, so a letter that
  // only upper-cases into the alphabet (`ſ` to `S`) is refused.
  if (typeof input !== 'string' || input.length > TEXT.accessCodeRaw || !/^[A-Za-z0-9 -]*$/.test(input)) return null;
  const raw = input.toUpperCase().replace(/[ -]/g, '');
  if (raw.length !== ACCESS_CODE_LENGTH) return null;
  for (const ch of raw) if (!ACCESS_CODE_ALPHABET.includes(ch)) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * What the code field shows as someone types or pastes: upper-cased, spaces
 * and anything that is not a letter or digit dropped, at most 8 characters,
 * with the hyphen put back after the fourth (` abcd efgh` becomes
 * `ABCD-EFGH`). Letters outside the alphabet are kept, so the server can say
 * the code is wrong rather than the field eating a keystroke. The result is
 * never longer than TEXT.accessCode.
 */
export function formatAccessCodeInput(typed: string): string {
  const raw = typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ACCESS_CODE_LENGTH);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}
