import { describe, it, expect, vi } from 'vitest';

/**
 * The request context must be one store per process, shared by every copy of
 * the module: server.ts (esbuild bundle) sets it, and Next.js's own bundles
 * read it. Two module copies are simulated with vi.resetModules().
 */
describe('request context', () => {
  it('a second copy of the module reads what the first copy set', async () => {
    const first = await import('./request-context');
    vi.resetModules();
    const second = await import('./request-context');
    expect(second).not.toBe(first);
    const seen = await first.runWithRequestContext({ requestId: 'a', path: '/x' }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return second.getRequestContext();
    });
    expect(seen).toEqual({ requestId: 'a', path: '/x' });
  });

  it('keeps concurrent requests apart across awaits', async () => {
    const { runWithRequestContext, getRequestContext } = await import('./request-context');
    const ids = Array.from({ length: 50 }, (_, i) => `r${i}`);
    const seen = await Promise.all(
      ids.map((requestId) =>
        runWithRequestContext({ requestId, path: '/' }, async () => {
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 20));
          await new Promise((resolve) => setImmediate(resolve));
          return getRequestContext()?.requestId;
        }),
      ),
    );
    expect(seen).toEqual(ids);
  });

  it('is undefined outside a request', async () => {
    const { getRequestContext } = await import('./request-context');
    expect(getRequestContext()).toBeUndefined();
  });
});
