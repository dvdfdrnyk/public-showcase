// @vitest-environment jsdom
/**
 * Tests for InlineDueDateEdit (E-13 — inbox/timeline due-date inline edit).
 *
 * Covers the editor mechanics in isolation: badge → open → set → Save, the
 * Clear path, the "+ due date" affordance on a dateless item, Cancel/Escape,
 * and the read-only (`editable={false}`) surface. Integration with the actual
 * PATCH + optimistic update is covered per-surface in the inbox and timeline
 * inline-edit test files.
 *
 * No jest-dom matchers (none configured in this repo) — plain truthy/null +
 * value assertions, matching the existing inbox test style.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InlineDueDateEdit from './InlineDueDateEdit';
import { DATE_MAX, DATE_MIN } from '@/lib/limits';

// A fixed "today" so overdue is deterministic regardless of when tests run.
const NOW = new Date(2026, 6, 7); // 2026-07-07 local

describe('InlineDueDateEdit (E-13)', () => {
  it('renders "Due <date>" for a future dated open item', () => {
    render(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={vi.fn()} />,
    );
    expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy();
  });

  it('flags an open past-due item as Overdue', () => {
    render(
      <InlineDueDateEdit dueDate="2020-01-01" state="open" now={NOW} onSave={vi.fn()} />,
    );
    expect(screen.getByText(/Overdue Jan 1, 2020/)).toBeTruthy();
  });

  it('never flags a closed past-due item as overdue', () => {
    render(
      <InlineDueDateEdit dueDate="2020-01-01" state="closed" now={NOW} onSave={vi.fn()} />,
    );
    expect(screen.getByText(/Due Jan 1, 2020/)).toBeTruthy();
    expect(screen.queryByText(/Overdue/)).toBeNull();
  });

  it('opens the native date input on badge click and Save emits the new YYYY-MM-DD', () => {
    const onSave = vi.fn();
    render(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={onSave} />,
    );
    // Badge → editor.
    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    expect(input.type).toBe('date');
    // Seeded with the current value.
    expect(input.value).toBe('2999-07-10');

    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.click(screen.getByText('Save'));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('2030-01-15');
  });

  it('Clear emits null', () => {
    const onSave = vi.fn();
    render(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={onSave} />,
    );
    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    fireEvent.click(screen.getByText('Clear'));
    expect(onSave).toHaveBeenCalledWith(null);
  });

  it('emptying the picker and saving clears the date (null)', () => {
    const onSave = vi.fn();
    render(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={onSave} />,
    );
    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).toHaveBeenCalledWith(null);
  });

  it('shows a "+ due date" affordance for a dateless item and can SET a date', () => {
    const onSave = vi.fn();
    render(<InlineDueDateEdit state="open" now={NOW} onSave={onSave} />);
    // No date badge; the add affordance is present.
    expect(screen.queryByText(/(Due|Overdue) [A-Z][a-z]{2} \d/)).toBeNull();
    fireEvent.click(screen.getByText('+ due date'));

    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    expect(input.value).toBe('');
    // A dateless item has no Clear action.
    expect(screen.queryByText('Clear')).toBeNull();

    fireEvent.change(input, { target: { value: '2026-08-01' } });
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).toHaveBeenCalledWith('2026-08-01');
  });

  it('Cancel closes the editor without saving', () => {
    const onSave = vi.fn();
    render(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={onSave} />,
    );
    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.click(screen.getByText('Cancel'));

    expect(onSave).not.toHaveBeenCalled();
    // Editor closed → the input is gone and the original badge is back.
    expect(screen.queryByLabelText('Due date')).toBeNull();
    expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy();
  });

  it('Enter commits and Escape cancels', () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={onSave} />,
    );
    // Escape cancels.
    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    let input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2030-01-15' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Due date')).toBeNull();

    // Enter commits.
    rerender(
      <InlineDueDateEdit dueDate="2999-07-10" state="open" now={NOW} onSave={onSave} />,
    );
    fireEvent.click(screen.getByText(/Due Jul 10, 2999/));
    input = screen.getByLabelText('Due date') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2031-02-02' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledWith('2031-02-02');
  });

  it('read-only (editable=false) renders a static badge with no editor', () => {
    render(
      <InlineDueDateEdit
        dueDate="2999-07-10"
        state="open"
        now={NOW}
        editable={false}
        onSave={vi.fn()}
      />,
    );
    const badge = screen.getByText(/Due Jul 10, 2999/);
    expect(badge).toBeTruthy();
    // Clicking it does nothing (no editor, no add affordance).
    fireEvent.click(badge);
    expect(screen.queryByLabelText('Due date')).toBeNull();
  });

  it('read-only + dateless renders nothing', () => {
    const { container } = render(
      <InlineDueDateEdit state="open" now={NOW} editable={false} onSave={vi.fn()} />,
    );
    expect(container.textContent).toBe('');
    expect(screen.queryByText('+ due date')).toBeNull();
  });
});

describe('InlineDueDateEdit — date range', () => {
  it('the date input takes 2000-01-01 to 2100-12-31', () => {
    render(<InlineDueDateEdit state="open" now={NOW} onSave={vi.fn()} />);
    fireEvent.click(screen.getByText('+ due date'));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    expect(input.min).toBe(DATE_MIN);
    expect(input.max).toBe(DATE_MAX);
    expect([DATE_MIN, DATE_MAX]).toEqual(['2000-01-01', '2100-12-31']);
  });

  it('a date past the range is not saved: the editor stays open and the field reports it', () => {
    const onSave = vi.fn();
    render(<InlineDueDateEdit state="open" now={NOW} onSave={onSave} />);
    fireEvent.click(screen.getByText('+ due date'));
    const input = screen.getByLabelText('Due date') as HTMLInputElement;
    const report = vi.spyOn(input, 'reportValidity');

    fireEvent.change(input, { target: { value: '2101-01-01' } });
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalled();
    expect(screen.getByLabelText('Due date')).toBeTruthy();

    fireEvent.change(input, { target: { value: '1999-12-31' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '2100-12-31' } });
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).toHaveBeenCalledWith('2100-12-31');
  });
});
