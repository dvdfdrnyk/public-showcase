import { describe, it, expect, vi } from 'vitest';
import { afterFirstPaint, loadRepoPaths, lookupRepoProject, peekResolution, resolveGithubLink } from './link-checks';
import { parseGithubUrl } from '@/lib/github-links';

/**
 * On the server (a client component's first render) the link checks ask
 * nothing and keep nothing: the module's answers live only in a visitor's
 * browser, so nothing is shared between requests or access codes.
 */
describe('link checks on the server', () => {
  it('ask nothing, keep nothing, and never start', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const href = 'https://github.com/acme/web/issues/1';
    await expect(lookupRepoProject('acme', 'web', true)).resolves.toBeNull();
    await expect(loadRepoPaths('0123456789abcdef01234567', true)).resolves.toBeNull();
    await expect(resolveGithubLink(href, parseGithubUrl(href)!, true)).resolves.toBeNull();
    expect(peekResolution(href)).toBeUndefined();
    let started = false;
    void afterFirstPaint().then(() => (started = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(started).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
