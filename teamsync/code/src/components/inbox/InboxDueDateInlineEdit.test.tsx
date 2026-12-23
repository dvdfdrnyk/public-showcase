// @vitest-environment jsdom
/**
 * E-13 inbox integration: an inline due-date edit on an inbox row drives the
 * existing Phase-17 PATCH write path and updates the row optimistically.
 *
 * Rendered through the real InboxPanel + useInboxIssues so the PATCH body,
 * optimistic in-place update, and (with due-date sort on) the re-sort are all
 * exercised end-to-end. The 'open' tab is SSR-seeded, so useInboxIssues skips
 * its mount fetch — the ONLY fetch in each case is the due-date PATCH.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import InboxPanel from './InboxPanel';
import type { InboxIssue } from '@/hooks/useInboxIssues';

function makeIssue(
  n: number,
  overrides: Partial<InboxIssue> & { due_date?: string } = {},
): InboxIssue {
  return {
    issue_number: n,
    state: 'open',
    title: `Issue ${n}`,
    html_url: `https://github.com/o/r/issues/${n}`,
    id: 1000 + n,
    labels: [],
    assignees: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    closed_at: null,
    ...overrides,
  };
}

const baseProps = {
  project_id: 'p1',
  owner: 'acme',
  name: 'widgets',
  default_branch: 'main',
  current_user_login: 'alice',
};

function stubBroadcastChannel() {
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      onmessage: ((e: MessageEvent) => void) | null = null;
      postMessage() {}
      close() {}
    },
  );
}

function patchBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
}

describe('InboxPanel — inline due-date edit (E-13)', () => {
  beforeEach(() => {
    stubBroadcastChannel();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reschedules: open badge → set date → Save PATCHes due_date and updates the row optimistically', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 1, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const items = [makeIssue(1, { title: 'Sched', due_date: '2999-07-10' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);

    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = String(fetchMock.mock.calls[0][0]);
    const opts = fetchMock.mock.calls[0][1] as { method?: string };
    expect(url).toBe('/api/projects/p1/inbox/1');
    expect(opts.method).toBe('PATCH');
    expect(patchBody(fetchMock).due_date).toBe('2030-01-15');

    // Optimistic: the row shows the new date without a refetch.
    expect(screen.getByText(/Due Jan 15, 2030/)).toBeTruthy();
    expect(screen.queryByText(/Due Jul 10, 2999/)).toBeNull();
  });

  it('clears: Clear PATCHes due_date:null and drops the badge optimistically', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 1, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const items = [makeIssue(1, { title: 'Clr', due_date: '2999-07-10' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);

    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    fireEvent.click(screen.getByText('Clear'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(patchBody(fetchMock).due_date).toBeNull();

    // Optimistic: the date badge is gone; the "+ due date" affordance remains.
    expect(screen.queryByText(/Due Jul 10, 2999/)).toBeNull();
    expect(screen.getByText('+ due date')).toBeTruthy();
  });

  it('sets a date on a previously dateless row via the "+ due date" affordance', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 3, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const items = [makeIssue(3, { title: 'NoDue' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);

    fireEvent.click(screen.getByText('+ due date'));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2099-08-01' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/projects/p1/inbox/3');
    expect(patchBody(fetchMock).due_date).toBe('2099-08-01');
    expect(screen.getByText(/Due Aug 1, 2099/)).toBeTruthy();
  });

  it('re-sorts the list on save when due-date sort is active', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 1, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    // #1 due later, #2 due sooner. With sort on, #2 precedes #1.
    const items = [
      makeIssue(1, { title: 'Alpha', due_date: '2999-12-31' }),
      makeIssue(2, { title: 'Beta', due_date: '2999-06-01' }),
    ];
    render(<InboxPanel {...baseProps} initial={{ items, total: 2 }} />);
    fireEvent.click(screen.getByRole('button', { name: /sort: default/i }));

    // Beta before Alpha initially.
    expect(
      screen.getByText('Beta').compareDocumentPosition(screen.getByText('Alpha')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Reschedule Alpha to the earliest date → it should move ahead of Beta.
    fireEvent.click(screen.getByText(/Due Dec 31, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2099-01-01' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // Alpha (now Jan 1) precedes Beta (Jun 1) after the optimistic re-sort.
    expect(
      screen.getByText('Alpha').compareDocumentPosition(screen.getByText('Beta')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('rolls back the optimistic edit when the PATCH fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: 'no_repo_access' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const items = [makeIssue(1, { title: 'Rb', due_date: '2999-07-10' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);

    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.click(screen.getByText('Save'));

    // Reverts to the original date once the failed write resolves.
    await waitFor(() =>
      expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy(),
    );
    expect(screen.queryByText(/Due Jan 15, 2030/)).toBeNull();
  });
});
