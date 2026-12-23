// @vitest-environment jsdom
/**
 * Unit tests for code/src/hooks/useFilePermissions.ts (Plan 12-03 T7).
 *
 * Uses renderHook from @testing-library/react against jsdom — only this
 * test file needs jsdom, so we opt-in via the `@vitest-environment` pragma
 * on line 1 (rest of the suite remains node-only).
 *
 * Cross-tab BroadcastChannel invalidation is intentionally out of scope here
 * — the channel relies on browser-level cross-context messaging that jsdom
 * doesn't simulate cleanly. Covered by Plan 12-06 manual UAT (see it.todo).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import {
  useFilePermissions,
  __clearPermissionsCacheForTests,
} from './useFilePermissions';

const ORIGINAL_FETCH = globalThis.fetch;

beforeEach(() => {
  __clearPermissionsCacheForTests();
});

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  vi.restoreAllMocks();
});

describe('useFilePermissions', () => {
  it('returns ready state after successful fetch', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ canPush: true, branchProtected: false }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const { result } = renderHook(() =>
      useFilePermissions('proj-1', 'main'),
    );

    // Initial render is the loading state
    expect(result.current.state).toBe('loading');

    // Wait for the fetch effect to land
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });

    if (result.current.state === 'ready') {
      expect(result.current.canPush).toBe(true);
      expect(result.current.branchProtected).toBe(false);
    } else {
      throw new Error(
        `expected ready, got ${result.current.state} (${JSON.stringify(result.current)})`,
      );
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstCallUrl = (fetchMock.mock.calls[0] as unknown as [string])[0];
    expect(firstCallUrl).toMatch(
      /\/api\/projects\/proj-1\/repo\/permissions\?branch=main$/,
    );
  });

  it('returns error state on fetch failure', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const { result } = renderHook(() =>
      useFilePermissions('proj-1', 'main'),
    );

    await waitFor(() => {
      expect(result.current.state).toBe('error');
    });

    if (result.current.state === 'error') {
      expect(result.current.error).toBe('network down');
    } else {
      throw new Error(`expected error, got ${result.current.state}`);
    }
  });

  it('reuses cache on second mount with same key within TTL', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ canPush: true, branchProtected: false }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    // First mount — populates the module-scoped cache
    const first = renderHook(() => useFilePermissions('proj-2', 'main'));
    await waitFor(() => {
      expect(first.result.current.state).toBe('ready');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second mount with same cache key — should read cache, not fetch again.
    const second = renderHook(() => useFilePermissions('proj-2', 'main'));
    // The cache read happens synchronously inside useEffect, so wait for
    // the state to settle on ready (may already be ready on first render
    // pass via the cached-entry useEffect branch).
    await waitFor(() => {
      expect(second.result.current.state).toBe('ready');
    });

    // No additional fetch call.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // Deferred to Plan 12-06 UAT — jsdom does not simulate true cross-tab
  // BroadcastChannel semantics, and msw-style harnessing would be heavier
  // than the test's value at this layer.
  it.todo(
    'invalidates cache + refetches on BroadcastChannel("permissions_changed") with matching projectId',
  );
  it.todo(
    'ignores BroadcastChannel messages for a different projectId',
  );
  it.todo(
    'silently no-ops on browsers where BroadcastChannel is undefined (feature-detect path)',
  );
});
