// @vitest-environment jsdom
/**
 * Tests for ClassificationPicker.tsx (Plan 16-03 Task 1).
 *
 * Verifies D-06 (readonly mode) + D-12 (free-form + case-sensitive + autocomplete)
 * behavior. Mirrors the structural pattern from NewFileModal.test.tsx — jsdom
 * env per-file directive, fireEvent for interactions, vi.fn() spy callbacks.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import ClassificationPicker from './ClassificationPicker';

afterEach(() => {
  cleanup();
});

function renderPicker(overrides: {
  value?: string;
  baseline?: string[];
  suggestions?: string[];
  readOnly?: boolean;
  onChange?: (next: string) => void;
} = {}) {
  const onChange = overrides.onChange ?? vi.fn();
  render(
    <ClassificationPicker
      value={overrides.value ?? 'coding'}
      baseline={overrides.baseline ?? ['coding', 'outreach']}
      suggestions={overrides.suggestions ?? []}
      onChange={onChange}
      readOnly={overrides.readOnly}
    />,
  );
  return { onChange };
}

describe('ClassificationPicker — initial render + value sync', () => {
  it('renders with the default value visible in the input', () => {
    renderPicker({ value: 'outreach' });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    expect(input.value).toBe('outreach');
  });
});

describe('ClassificationPicker — dropdown contents (D-12 ordering)', () => {
  it('opens dropdown showing baseline values with (baseline) annotation', () => {
    renderPicker({ baseline: ['coding', 'outreach'], suggestions: [] });
    const input = screen.getByLabelText(/Classification/i);
    fireEvent.focus(input);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByText('coding')).toBeTruthy();
    expect(within(listbox).getByText('outreach')).toBeTruthy();
    const baselineAnnotations = within(listbox).getAllByText('(baseline)');
    expect(baselineAnnotations.length).toBe(2);
  });

  it('shows DB suggestions sorted alphabetically after baseline', () => {
    renderPicker({
      baseline: ['coding', 'outreach'],
      suggestions: ['zen-marketing', 'analytics', 'reporting'],
    });
    const input = screen.getByLabelText(/Classification/i);
    fireEvent.focus(input);
    const listbox = screen.getByRole('listbox');
    const buttons = within(listbox).getAllByRole('button');
    // Order: baseline (in pinned order) then suggestions alphabetical
    const labels = buttons.map((b) => b.textContent?.replace('(baseline)', '').trim());
    expect(labels).toEqual(['coding', 'outreach', 'analytics', 'reporting', 'zen-marketing']);
  });

  it('deduplicates suggestions against baseline (no double "coding")', () => {
    renderPicker({
      baseline: ['coding', 'outreach'],
      suggestions: ['coding', 'data'],
    });
    const input = screen.getByLabelText(/Classification/i);
    fireEvent.focus(input);
    const listbox = screen.getByRole('listbox');
    const codingButtons = within(listbox).getAllByText('coding');
    expect(codingButtons.length).toBe(1);
  });
});

describe('ClassificationPicker — typeahead filter (D-12 case-insensitive filter)', () => {
  it('filters dropdown by case-insensitive includes-match', () => {
    renderPicker({
      baseline: ['coding', 'outreach'],
      suggestions: ['analytics', 'reporting'],
    });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'OUT' } });
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).queryByText('coding')).toBeNull();
    expect(within(listbox).getByText('outreach')).toBeTruthy();
  });
});

describe('ClassificationPicker — novel-value create option (D-12 free-form)', () => {
  it('shows "Use new classification:" option when typing a novel value', () => {
    renderPicker({ baseline: ['coding', 'outreach'], suggestions: [] });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'consulting' } });
    expect(screen.getByText(/Use new classification/i).textContent).toMatch(/consulting/);
  });

  it('does NOT show create option when typed value exactly matches existing', () => {
    renderPicker({ baseline: ['coding', 'outreach'], suggestions: [] });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'coding' } });
    expect(screen.queryByText(/Use new classification/i)).toBeNull();
  });
});

describe('ClassificationPicker — commit behavior', () => {
  it('clicking a baseline option commits value and closes dropdown', () => {
    const onChange = vi.fn();
    renderPicker({ value: '', baseline: ['coding', 'outreach'], suggestions: [], onChange });
    const input = screen.getByLabelText(/Classification/i);
    fireEvent.focus(input);
    const outreachBtn = within(screen.getByRole('listbox')).getByText('outreach');
    fireEvent.mouseDown(outreachBtn);
    expect(onChange).toHaveBeenCalledWith('outreach');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('clicking the create option commits the novel value and closes dropdown', () => {
    const onChange = vi.fn();
    renderPicker({ value: '', baseline: ['coding', 'outreach'], suggestions: [], onChange });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'consulting' } });
    const createBtn = screen.getByText(/Use new classification/i);
    fireEvent.mouseDown(createBtn);
    expect(onChange).toHaveBeenCalledWith('consulting');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('Enter key commits the trimmed input value', () => {
    const onChange = vi.fn();
    renderPicker({ value: '', baseline: ['coding', 'outreach'], suggestions: [], onChange });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '  new-value  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('new-value');
  });
});

describe('ClassificationPicker — outside click', () => {
  it('closes dropdown when clicking outside the container', () => {
    renderPicker({ baseline: ['coding', 'outreach'], suggestions: [] });
    const input = screen.getByLabelText(/Classification/i);
    fireEvent.focus(input);
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('ClassificationPicker — case-sensitive commit (D-12)', () => {
  it("typing 'Coding' (capital C) when 'coding' is baseline creates 'Coding' as a NEW value", () => {
    const onChange = vi.fn();
    renderPicker({ value: '', baseline: ['coding', 'outreach'], suggestions: [], onChange });
    const input = screen.getByLabelText(/Classification/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Coding' } });
    // The create option appears because 'Coding' !== 'coding' (case-sensitive)
    const createBtn = screen.getByText(/Use new classification/i);
    expect(createBtn.textContent).toMatch(/Coding/);
    fireEvent.mouseDown(createBtn);
    expect(onChange).toHaveBeenCalledWith('Coding');
  });
});

describe('ClassificationPicker — readonly mode (D-06)', () => {
  it('renders "(from .team-sync.yml)" annotation and no input when readOnly=true', () => {
    const onChange = vi.fn();
    renderPicker({
      value: 'data-team',
      baseline: ['coding', 'outreach'],
      suggestions: [],
      readOnly: true,
      onChange,
    });
    expect(screen.getByText(/data-team/)).toBeTruthy();
    expect(screen.getByText(/from \.team-sync\.yml/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Classification/i)).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ClassificationPicker — length limit', () => {
  it('holds at most TEXT.classification (40) characters', () => {
    renderPicker();
    expect((screen.getByLabelText(/Classification/i) as HTMLInputElement).maxLength).toBe(40);
  });
});
