// @vitest-environment jsdom
/**
 * useInboxIssues — optimistic-insert reconciliation (2026-07-06 inbox list-cache fix).
 *
 * GitHub's issues LIST endpoint is eventually consistent: right after creating an
 * issue it can still return the pre-create list, so a plain refresh would make the
 * new issue "disappear". `addOptimistic` shows it immediately and it must SURVIVE an
 * empty/stale refresh, then reconcile (dedup) once the server returns the real row.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInboxIssues, type InboxIssue } from './useInboxIssues';

function issue(n: number, over: Partial<InboxIssue> = {}): InboxIssue {
  return {
    issue_number: n,
    state: 'open',
    title: `Issue ${n}`,
    html_url: '',
    id: n,
    labels: [],
    assignees: [],
    created_at: '',
    updated_at: '',
    closed_at: null,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useInboxIssues — optimistic insert', () => {
  it('shows an optimistic issue immediately, survives a stale (empty) refresh, then reconciles without duplicating', async () => {
    // First refresh: server still returns the pre-create (empty) list (GitHub lag).
    // Second refresh: server now returns the created issue.
    let call = 0;
    const fetchMock = vi.fn().mockImplementation(async () => ({
      ok: true,
      json: async () =>
        call++ === 0 ? { items: [], total: 0 } : { items: [issue(5)], total: 1 },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useInboxIssues({ project_id: 'p1', state: 'open', initial: { items: [], total: 0 } }),
    );

    // Optimistic add → visible instantly.
    act(() => result.current.addOptimistic(issue(5, { title: 'Optimistic' })));
    expect(result.current.items.map((i) => i.issue_number)).toEqual([5]);

    // Refresh #1 returns empty (lag) → the optimistic issue must NOT vanish.
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.items.filter((i) => i.issue_number === 5)).toHaveLength(1);

    // Refresh #2 returns the real row → reconciled, still exactly once (no dup).
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.items.filter((i) => i.issue_number === 5)).toHaveLength(1);
    expect(result.current.items[0].title).toBe('Issue 5'); // now the server copy
  });
});
