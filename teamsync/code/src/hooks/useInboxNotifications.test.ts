// @vitest-environment jsdom
/**
 * Tests for useInboxNotifications (Plan 17-06 Task 2, INBOX-06).
 *
 * Page-view-only polling hook (D-PP-03): polls /api/notifications/poll only
 * when `enabled === true` AND `document.visibilityState === 'visible'`. Uses
 * fake timers to assert cadence + the enabled/visibility gates.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useInboxNotifications } from './useInboxNotifications';

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
}

function mockPollResponse(items: unknown[], poll_interval_seconds = 60): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ items, source: 'fresh', poll_interval_seconds, last_modified: null }),
  } as Response;
}

beforeEach(() => {
  setVisibility('visible');
  global.fetch = vi.fn().mockResolvedValue(mockPollResponse([])) as unknown as typeof fetch;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('useInboxNotifications', () => {
  it('respects enabled flag (no fetch when disabled)', async () => {
    vi.useFakeTimers();
    renderHook(() => useInboxNotifications({ enabled: false }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('respects visibilityState (no fetch when hidden)', async () => {
    setVisibility('hidden');
    vi.useFakeTimers();
    renderHook(() => useInboxNotifications({ enabled: true }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('polls at interval when enabled + visible', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(mockPollResponse([], 1)); // 1s interval for a fast test
    global.fetch = fetchSpy as unknown as typeof fetch;
    setVisibility('visible');
    vi.useFakeTimers();

    renderHook(() => useInboxNotifications({ enabled: true }));

    // Initial fetch fires immediately on mount.
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toContain('/api/notifications/poll');

    // After one interval window (poll_interval_seconds * 1000), it fires again.
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('computes unreadCount from unread items (visible + enabled)', async () => {
    const items = [
      { id: 1, unread: true, reason: 'mention' },
      { id: 2, unread: false, reason: 'subscribed' },
      { id: 3, unread: true, reason: 'assign' },
    ];
    global.fetch = vi
      .fn()
      .mockResolvedValue(mockPollResponse(items, 60)) as unknown as typeof fetch;
    setVisibility('visible');

    const { result } = renderHook(() => useInboxNotifications({ enabled: true }));
    await waitFor(() => expect(result.current.unreadCount).toBe(2));
  });
});
