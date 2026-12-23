import { describe, it, expect, beforeEach } from 'vitest';
import { PERMISSIONS_CACHE, _resetPermissionsCacheForTests, sweepExpiredPermissions } from './_cache';

/** Each valid branch name is its own key: the cache stays bounded even when nothing has expired. */
describe('permissions cache size', () => {
  beforeEach(() => _resetPermissionsCacheForTests());

  const entry = (expires_at: number) => ({ response: { canPush: true, branchProtected: false }, expires_at });

  it('drops expired entries first, then the oldest live ones past 5,000', () => {
    const now = 1_000_000;
    for (let i = 0; i < 6_000; i++) PERMISSIONS_CACHE.set(`k${i}`, entry(i < 500 ? now - 1 : now + 60_000));
    sweepExpiredPermissions(now);
    expect(PERMISSIONS_CACHE.size).toBeLessThan(5_000);
    // The expired ones and the oldest live ones went; the newest stayed.
    expect(PERMISSIONS_CACHE.has('k0')).toBe(false);
    expect(PERMISSIONS_CACHE.has('k5999')).toBe(true);
  });

  it('a small cache is left alone', () => {
    for (let i = 0; i < 10; i++) PERMISSIONS_CACHE.set(`k${i}`, entry(0));
    sweepExpiredPermissions(1);
    expect(PERMISSIONS_CACHE.size).toBe(10);
  });
});
