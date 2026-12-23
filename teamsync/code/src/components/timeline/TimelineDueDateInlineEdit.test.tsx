// @vitest-environment jsdom
/**
 * E-13 timeline integration: an inline due-date edit on a TIMELINE row PATCHes
 * the existing Phase-17 write path and updates the row via a local optimistic
 * override (the timeline data hook is read-only, so the edit is shadowed on the
 * row). The axis is `created_at`, so a due-date edit updates only the badge — it
 * never re-buckets.
 *
 * `useTimelineItems` is module-mocked (same pattern as TimelineView.test.tsx),
 * so the only fetch in each case is the due-date PATCH.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TimelineItem } from '@/hooks/useTimelineItems';

const refreshMock = vi.fn();
let mockItems: TimelineItem[] = [];

vi.mock('@/hooks/useTimelineItems', () => ({
  useTimelineItems: () => ({
    items: mockItems,
    total: mockItems.length,
    isLoading: false,
    error: null,
    refresh: refreshMock,
  }),
}));

import TimelineView from './TimelineView';

function makeItem(over: Partial<TimelineItem> & { due_date?: string }): TimelineItem {
  return {
    issue_number: over.issue_number ?? 1,
    state: over.state ?? 'open',
    title: over.title ?? 'Item',
    html_url: 'https://github.com/o/r/issues/1',
    id: over.id ?? over.issue_number ?? 1,
    labels: over.labels ?? [],
    assignees: over.assignees ?? [],
    created_at: over.created_at ?? '2026-05-26T10:00:00Z',
    updated_at: '2026-05-26T10:00:00Z',
    closed_at: null,
    estimated_time: over.estimated_time,
    rollup: over.rollup,
    due_date: over.due_date,
  } as TimelineItem;
}

function renderView() {
  return render(
    <TimelineView
      project_id="p1"
      owner="o"
      name="r"
      initial={{ items: mockItems, total: mockItems.length }}
      current_user_login="alice"
      onSelectIssue={vi.fn()}
    />,
  );
}

function patchBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
}

describe('TimelineView — inline due-date edit (E-13)', () => {
  beforeEach(() => {
    refreshMock.mockClear();
    mockItems = [];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reschedules a timeline row: open badge → set → Save PATCHes + updates optimistically', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 5, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    mockItems = [makeItem({ issue_number: 5, title: 'TL', due_date: '2999-07-10' })];
    renderView();

    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/projects/p1/inbox/5');
    expect((fetchMock.mock.calls[0][1] as { method?: string }).method).toBe('PATCH');
    expect(patchBody(fetchMock).due_date).toBe('2030-01-15');

    // Optimistic override shadows the (read-only) hook value on the row.
    expect(screen.getByText(/Due Jan 15, 2030/)).toBeTruthy();
    expect(screen.queryByText(/Due Jul 10, 2999/)).toBeNull();
  });

  it('clears a timeline row due date (due_date:null)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 5, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    mockItems = [makeItem({ issue_number: 5, title: 'TL', due_date: '2999-07-10' })];
    renderView();

    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    fireEvent.click(screen.getByText('Clear'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(patchBody(fetchMock).due_date).toBeNull();
    expect(screen.queryByText(/Due Jul 10, 2999/)).toBeNull();
    expect(screen.getByText('+ due date')).toBeTruthy();
  });

  it('sets a date on a dateless timeline row', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ issue_number: 6, state: 'unchanged' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    mockItems = [makeItem({ issue_number: 6, title: 'NoDueTL' })];
    renderView();

    fireEvent.click(screen.getByText('+ due date'));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2099-08-01' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/projects/p1/inbox/6');
    expect(patchBody(fetchMock).due_date).toBe('2099-08-01');
    expect(screen.getByText(/Due Aug 1, 2099/)).toBeTruthy();
  });

  it('rolls back the override when the PATCH fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'inbox_failed' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    mockItems = [makeItem({ issue_number: 5, title: 'TL', due_date: '2999-07-10' })];
    renderView();

    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy());
    expect(screen.queryByText(/Due Jan 15, 2030/)).toBeNull();
  });
});
