/**
 * Return-path escapes, shared by every test of a caller of lib/safe-return-path.ts
 * (/login, the OAuth start, the OAuth callback). Each entry is the text an
 * attacker puts after `return_to=` in a URL; a route reads it decoded once.
 */

/** Paths that only become `//host` once dot segments are resolved. */
export const DOT_SEGMENT_ESCAPES = [
  '/.%2F%2Fevil.example',
  '/./%2Fevil.example',
  '/%2e//evil.example',
  '/x/..//evil.example',
  '/a/b/../..//evil.example',
  '/.//evil.example',
  '/%2E%2F%2Fevil.example',
] as const;

/** Every other way off the site: backslashes, control characters, encodings, schemes. */
export const OTHER_ESCAPES = [
  // Backslashes, which browsers read as slashes.
  '%2F%5Cevil.example',
  '/%5Cevil.example',
  '/%5c%5cevil.example',
  '%5C%5Cevil.example',
  '/%5C/evil.example',
  // Tab, newline, carriage return and NUL, which browsers drop or choke on.
  '/%09/evil.example',
  '/%0A/evil.example',
  '/%0d/evil.example',
  '/%00/evil.example',
  // Two slashes, plain or encoded in mixed case.
  '//evil.example',
  '///evil.example',
  '%2F%2Fevil.example',
  '/%2f/evil.example',
  '/%2F%2fevil.example',
  '/%252F%252Fevil.example',
  '%20%2F%2Fevil.example',
  // Absolute URLs and script schemes.
  'https://evil.example',
  'HTTPS:%2F%2Fevil.example',
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  '%6Aavascript:alert(1)',
  'data:text/html,%3Cscript%3Ealert(1)%3C/script%3E',
] as const;

export const RETURN_PATH_ESCAPES = [...DOT_SEGMENT_ESCAPES, ...OTHER_ESCAPES] as const;

/** What a route reads from `?return_to=<query>`: the value decoded once. */
export function received(query: string): string {
  return new URLSearchParams(`return_to=${query}`).get('return_to') ?? '';
}

const SITE = 'https://teamsync.example';

/** True when a browser following `Location: <out>` from this site would leave it. */
export function leavesSite(out: string): boolean {
  if (!out.startsWith('/') || out[1] === '/' || out[1] === '\\') return true;
  try {
    return new URL(out, SITE).origin !== SITE;
  } catch {
    return true;
  }
}
