import { describe, it, expect, afterEach } from 'vitest';
import { getAppVersion } from './version';
import pkg from '../../package.json';

/**
 * Unit tests for getAppVersion (brief item E-01). Pins the priority-fallback
 * chain: NEXT_PUBLIC_APP_VERSION → APP_VERSION → package.json version → "dev".
 *
 * getAppVersion reads process.env at call time, so mutating process.env before
 * each call exercises the branches directly. We snapshot + restore the two vars
 * so the test never leaks state into sibling tests.
 */
describe('getAppVersion', () => {
  const savedPublic = process.env.NEXT_PUBLIC_APP_VERSION;
  const savedServer = process.env.APP_VERSION;

  afterEach(() => {
    if (savedPublic === undefined) delete process.env.NEXT_PUBLIC_APP_VERSION;
    else process.env.NEXT_PUBLIC_APP_VERSION = savedPublic;
    if (savedServer === undefined) delete process.env.APP_VERSION;
    else process.env.APP_VERSION = savedServer;
  });

  it('returns NEXT_PUBLIC_APP_VERSION when it is set', () => {
    process.env.NEXT_PUBLIC_APP_VERSION = 'v9.9.9';
    process.env.APP_VERSION = 'v0.0.0'; // lower priority — must be ignored
    expect(getAppVersion()).toBe('v9.9.9');
  });

  it('falls back to APP_VERSION when only the server var is set', () => {
    delete process.env.NEXT_PUBLIC_APP_VERSION;
    process.env.APP_VERSION = 'v8.8.8';
    expect(getAppVersion()).toBe('v8.8.8');
  });

  it('falls back to the package.json version when no env var is set', () => {
    delete process.env.NEXT_PUBLIC_APP_VERSION;
    delete process.env.APP_VERSION;
    expect(getAppVersion()).toBe(pkg.version);
  });
});
