import { describe, it, expect } from 'vitest';
import { safeReturnPath } from './safe-return-path';
import {
  DOT_SEGMENT_ESCAPES,
  OTHER_ESCAPES,
  RETURN_PATH_ESCAPES,
  leavesSite,
  received,
} from '@/test-utils/return-path-payloads';

describe('safeReturnPath', () => {
  it('keeps an on-site path with its query and hash', () => {
    expect(safeReturnPath('/projects/abc?tab=inbox#t1')).toBe('/projects/abc?tab=inbox#t1');
    expect(safeReturnPath('/settings')).toBe('/settings');
  });

  it('falls back when there is no usable value', () => {
    expect(safeReturnPath(undefined)).toBe('/projects');
    expect(safeReturnPath('')).toBe('/projects');
    expect(safeReturnPath(42)).toBe('/projects');
    expect(safeReturnPath(['/x'])).toBe('/projects');
    expect(safeReturnPath('/' + 'a'.repeat(3000))).toBe('/projects');
  });

  it('refuses anything that could leave the site', () => {
    for (const evil of [
      'https://evil.com',
      '//evil.com',
      '/\\evil.com',
      '/\\/evil.com',
      '\\\\evil.com',
      '/\t/evil.com',
      '/\n/evil.com',
      '/\r/evil.com',
      'javascript:alert(1)',
      'evil.com',
      ' /projects',
    ]) {
      expect(safeReturnPath(evil), JSON.stringify(evil)).toBe('/projects');
    }
  });

  // DOT_SEGMENT_ESCAPES were found by the verification run against a production
  // build: each, as the query value of `/login?return_to=…`, came back as
  // `Location: //evil.example` because dot segments were resolved after the `//` check.

  it('refuses a path that only becomes // once dot segments are resolved', () => {
    for (const query of DOT_SEGMENT_ESCAPES) {
      expect(safeReturnPath(received(query)), JSON.stringify(query)).toBe('/projects');
      // The same text, if it ever arrived undecoded, still stays on the site.
      expect(leavesSite(safeReturnPath(query)), JSON.stringify(query)).toBe(false);
    }
    for (const raw of ['/./\\evil.example', '/./././/evil.example', '/x/y/../../..//evil.example', '/..//evil.example']) {
      expect(safeReturnPath(raw), JSON.stringify(raw)).toBe('/projects');
    }
  });

  it('refuses backslashes, control characters, encoded slashes and other schemes, in any case', () => {
    for (const query of OTHER_ESCAPES) {
      expect(safeReturnPath(received(query)), JSON.stringify(query)).toBe('/projects');
    }
  });

  it('refuses an encoded escape even if it arrives undecoded', () => {
    for (const raw of [
      '/%5Cevil.example',
      '/%5c%5cevil.example',
      '/%09/evil.example',
      '/%0A/evil.example',
      '/%00/evil.example',
      '/%2F%2Fevil.example',
      '/%2f/evil.example',
    ]) {
      expect(safeReturnPath(raw), JSON.stringify(raw)).toBe('/projects');
    }
  });

  it('never returns a value a browser reads as another host', () => {
    const inputs = [
      ...RETURN_PATH_ESCAPES,
      ...RETURN_PATH_ESCAPES.map(received),
      '/projects/../settings',
      '/a/%2e%2e/b',
      '/./projects',
      '/%2e/projects',
      '/..',
      '/.',
    ];
    for (const raw of inputs) {
      expect(leavesSite(safeReturnPath(raw)), JSON.stringify(raw)).toBe(false);
    }
  });

  it('keeps ordinary encoded characters in an on-site path', () => {
    expect(safeReturnPath('/projects/abc%20def')).toBe('/projects/abc%20def');
    expect(safeReturnPath('/projects/%E2%9C%93')).toBe('/projects/%E2%9C%93');
    expect(safeReturnPath('/projects/a%2Fb?q=x%2Fy')).toBe('/projects/a%2Fb?q=x%2Fy');
  });

  it('refuses a path whose encoding is broken', () => {
    expect(safeReturnPath('/projects/%E0%A4%A')).toBe('/projects');
  });

  it('still accepts a harmless dot segment', () => {
    expect(safeReturnPath('/./projects')).toBe('/projects');
    expect(safeReturnPath('/%2e/projects')).toBe('/projects');
  });

  it('normalizes dot segments instead of passing them through', () => {
    expect(safeReturnPath('/projects/../settings')).toBe('/settings');
    expect(safeReturnPath('/a/%2e%2e/b')).toBe('/b');
  });

  it('uses the given fallback', () => {
    expect(safeReturnPath('//evil.com', '/')).toBe('/');
  });
});
