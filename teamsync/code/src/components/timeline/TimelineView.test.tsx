// @vitest-environment jsdom
/**
 * Tests for the Phase 20 PC-05 TimelineView (Plan 20-02).
 *
 * `@/hooks/useTimelineItems` is mocked so each case supplies deterministic
 * items + asserts the refresh callback for the status-filter case. Covers
 * TIMELINE-01 (date buckets newest-first), TIMELINE-02 (per-row estimate +
 * scope aggregate), TIMELINE-03 (status + assignee filters), TIMELINE-06
 * (parent rollup badge), plus row-click + empty-state.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { TimelineItem } from '@/hooks/useTimelineItems';

// --- mock the data hook ------------------------------------------------------
const refreshMock = vi.fn();
let mockItems: TimelineItem[] = [];
let lastState: string | undefined;

vi.mock('@/hooks/useTimelineItems', () => ({
  useTimelineItems: (args: { state: string }) => {
    lastState = args.state;
    return {
      items: mockItems,
      total: mockItems.length,
      isLoading: false,
      error: null,
      refresh: refreshMock,
    };
  },
}));

import TimelineView from './TimelineView';

function makeItem(
  over: Partial<TimelineItem> & { due_date?: string },
): TimelineItem {
  return {
    issue_number: over.issue_number ?? 1,
    state: over.state ?? 'open',
    title: over.title ?? 'Item',
    html_url: over.html_url ?? 'https://github.com/o/r/issues/1',
    id: over.id ?? over.issue_number ?? 1,
    labels: over.labels ?? [],
    assignees: over.assignees ?? [],
    created_at: over.created_at ?? '2026-05-26T10:00:00Z',
    updated_at: over.updated_at ?? '2026-05-26T10:00:00Z',
    closed_at: over.closed_at ?? null,
    estimated_time: over.estimated_time,
    rollup: over.rollup,
    sub_issue_numbers: over.sub_issue_numbers,
    // E-08: due_date rides on the runtime item (not on the TimelineItem type).
    due_date: over.due_date,
  } as TimelineItem;
}

function renderView(extra?: Partial<React.ComponentProps<typeof TimelineView>>) {
  return render(
    <TimelineView
      project_id="p1"
      owner="o"
      name="r"
      initial={{ items: mockItems, total: mockItems.length }}
      current_user_login="alice"
      onSelectIssue={extra?.onSelectIssue ?? vi.fn()}
      {...extra}
    />,
  );
}

beforeEach(() => {
  refreshMock.mockClear();
  mockItems = [];
  lastState = undefined;
});

describe('TimelineView (Plan 20-02)', () => {
  it('Test 1: renders date buckets newest-first', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'Older', created_at: '2026-05-25T09:00:00Z' }),
      makeItem({ issue_number: 2, title: 'Newer', created_at: '2026-05-26T09:00:00Z' }),
    ];
    renderView();
    const headers = screen.getAllByTestId('timeline-bucket-header');
    expect(headers.length).toBe(2);
    // 26th bucket header renders before the 25th.
    expect(headers[0].textContent).toContain('26');
    expect(headers[1].textContent).toContain('25');
  });

  it('Test 2: row shows formatted estimate (point, range, dash)', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'Point', estimated_time: { value: 4, unit: 'hours' } }),
      makeItem({ issue_number: 2, title: 'Range', estimated_time: { low: 4, high: 5, unit: 'hours' } }),
      makeItem({ issue_number: 3, title: 'None' }),
    ];
    renderView();
    expect(screen.getByText('4h')).toBeTruthy();
    expect(screen.getByText(/4h(\.\.|–|-)5h/)).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('Test 3: scope aggregate sums to hours with unestimated footnote', () => {
    mockItems = [
      makeItem({ issue_number: 1, estimated_time: { value: 4, unit: 'hours' } }),
      makeItem({ issue_number: 2, estimated_time: { value: 1, unit: 'days' } }), // 8h
      makeItem({ issue_number: 3 }), // unestimated
    ];
    renderView();
    const scope = screen.getByTestId('timeline-scope');
    expect(scope.textContent).toContain('12h');
    expect(scope.textContent).toMatch(/1 unestimated/i);
  });

  it('Test 4: status filter triggers refresh with closed state', () => {
    mockItems = [makeItem({ issue_number: 1, state: 'open' })];
    renderView();
    fireEvent.click(screen.getByRole('button', { name: /^closed$/i }));
    expect(lastState).toBe('closed');
  });

  it('Test 5: assignee filter narrows visible rows', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'AliceTask', assignees: [{ login: 'alice' }] }),
      makeItem({ issue_number: 2, title: 'BobTask', assignees: [{ login: 'bob' }] }),
    ];
    renderView();
    fireEvent.change(screen.getByLabelText(/assignee/i), { target: { value: 'bob' } });
    expect(screen.queryByText('AliceTask')).toBeNull();
    expect(screen.getByText('BobTask')).toBeTruthy();
  });

  it('Test 6: row click emits onSelectIssue', () => {
    const onSelect = vi.fn();
    mockItems = [makeItem({ issue_number: 42, title: 'Clickable' })];
    renderView({ onSelectIssue: onSelect });
    fireEvent.click(screen.getByText('Clickable'));
    expect(onSelect).toHaveBeenCalledWith(42);
  });

  it('Test 7: parent rollup badge renders auto + manual states', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'AutoParent', rollup: 'auto' }),
      makeItem({ issue_number: 2, title: 'ManualParent', rollup: 'manual' }),
    ];
    renderView();
    expect(screen.getByText('AUTO-SUMMED')).toBeTruthy();
    expect(screen.getByText('MANUALLY PINNED')).toBeTruthy();
  });

  it('Test 8: empty state when zero items', () => {
    mockItems = [];
    renderView();
    expect(screen.getByText(/no timeline items/i)).toBeTruthy();
  });

  it('Test 9: renders a due-date badge and flags open past-due items (E-08)', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'Future', due_date: '2999-07-10' }),
      makeItem({ issue_number: 2, title: 'PastOpen', due_date: '2020-01-01' }),
    ];
    renderView();
    expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy();
    expect(screen.getByText(/Overdue Jan 1, 2020/)).toBeTruthy();
  });

  it('Test 10: closed past-due item is not flagged overdue (E-08)', () => {
    mockItems = [
      makeItem({
        issue_number: 1,
        title: 'ClosedPast',
        state: 'closed',
        due_date: '2020-01-01',
      }),
    ];
    renderView();
    // A closed item is done — its past due date shows plainly, never "Overdue".
    expect(screen.getByText(/Due Jan 1, 2020/)).toBeTruthy();
    expect(screen.queryByText(/Overdue/)).toBeNull();
  });

  it('Test 11: item without a due date renders no badge (backward-compat)', () => {
    mockItems = [makeItem({ issue_number: 1, title: 'NoDue' })];
    renderView();
    expect(screen.getByText('NoDue')).toBeTruthy();
    expect(screen.queryByText(/Due /)).toBeNull();
    expect(screen.queryByText(/Overdue/)).toBeNull();
  });

  it('Test 12: a parent shows the sum of its children, and the scope counts each estimate once (TIMELINE-06)', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'Parent', estimated_time: { value: 1, unit: 'hours' }, sub_issue_numbers: [2, 3] }),
      makeItem({ issue_number: 2, title: 'Child A', estimated_time: { value: 2, unit: 'hours' } }),
      makeItem({ issue_number: 3, title: 'Child B', estimated_time: { value: 1, unit: 'days' } }), // 8h
    ];
    renderView();
    expect(screen.getByText('10h')).toBeTruthy(); // the parent: 2h + 8h, not its own 1h
    expect(screen.getByTestId('timeline-scope').textContent).toContain('10h'); // not 20h
  });

  it('Test 13: a parent pinned to its own estimate (rollup manual) keeps it, and it stands for its children in the scope', () => {
    mockItems = [
      makeItem({ issue_number: 1, title: 'Pinned', rollup: 'manual', estimated_time: { value: 3, unit: 'hours' }, sub_issue_numbers: [2] }),
      makeItem({ issue_number: 2, title: 'Child', estimated_time: { value: 5, unit: 'hours' } }),
    ];
    renderView();
    expect(screen.getByText('3h')).toBeTruthy();
    expect(screen.getByTestId('timeline-scope').textContent).toContain('≈ 3h');
    expect(screen.getByTestId('timeline-scope').textContent).not.toContain('8h');
  });
});
