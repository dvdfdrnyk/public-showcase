// @vitest-environment jsdom
/**
 * Tests for RenameFileModal.tsx (Plan 12-04 T3).
 *
 * Three real assertions covering D-17 validation + RESEARCH Q17 prefill
 * flow. it.todo placeholders for the visual UAT scenarios (focus, Esc,
 * click-outside, selection-of-basename) deferred to Plan 12-06.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RenameFileModal } from './RenameFileModal';
import { TEXT } from '@/lib/limits';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

function renderModal(overrides: {
  currentFullPath?: string;
  sectionPathPrefix?: string;
  existingFilenames?: string[];
  prefillSuffix?: string;
  onConfirm?: (full: string) => void;
} = {}) {
  const onConfirm = overrides.onConfirm ?? vi.fn();
  const onCancel = vi.fn();
  render(
    <RenameFileModal
      isOpen={true}
      currentFullPath={overrides.currentFullPath ?? 'docs/architecture.md'}
      sectionPathPrefix={overrides.sectionPathPrefix ?? 'docs/'}
      existingFilenames={overrides.existingFilenames ?? []}
      prefillSuffix={overrides.prefillSuffix}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  const input = screen.getByLabelText(/New filename/i) as HTMLInputElement;
  const submitBtn = screen.getByRole('button', { name: /Rename|Save copy/i });
  return { input, submitBtn, onConfirm, onCancel };
}

describe('RenameFileModal (Plan 12-04 T3 — D-17 + Q17 prefill)', () => {
  it('rejects filenames containing path separators', () => {
    const { input, submitBtn, onConfirm } = renderModal();
    fireEvent.change(input, { target: { value: 'sub/new.md' } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toMatch(/path separator/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('blocks renaming to an EXISTING name in the same section', () => {
    const { input, submitBtn, onConfirm } = renderModal({
      currentFullPath: 'docs/architecture.md',
      existingFilenames: ['readme.md', 'glossary.md'],
    });
    fireEvent.change(input, { target: { value: 'readme.md' } });
    fireEvent.click(submitBtn);
    // Approved by David (2026-12-21).
    expect(screen.getByRole('alert').textContent).toBe('A file with that name already exists.');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('pre-fills with -copy suffix for Save-as-new-file flow (Q17)', () => {
    const onConfirm = vi.fn();
    const { input, submitBtn } = renderModal({
      currentFullPath: 'docs/architecture.md',
      prefillSuffix: '-copy',
      onConfirm,
    });
    // Initial input value should be 'architecture-copy.md'.
    expect(input.value).toBe('architecture-copy.md');
    // Submit without editing → onConfirm gets 'docs/architecture-copy.md'.
    fireEvent.click(submitBtn);
    expect(onConfirm).toHaveBeenCalledWith('docs/architecture-copy.md');
  });

  it('the name field stops at TEXT.repoPath characters and drops control characters as typed', () => {
    const { input } = renderModal();
    expect(input.maxLength).toBe(TEXT.repoPath);
    fireEvent.change(input, { target: { value: 'new\u0007name.md' } });
    expect(input.value).toBe('newname.md');
  });

  it.each([
    ['.', /"\." or "\.\." segments/],
    ['..', /"\." or "\.\." segments/],
    ['a\\b.md', /path separators/i],
  ])('refuses %j (a rename to it would leave the folder or name no file)', (value, message) => {
    const { input, submitBtn, onConfirm } = renderModal();
    fireEvent.change(input, { target: { value } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('refuses a full path over TEXT.repoPath', () => {
    const { input, submitBtn, onConfirm } = renderModal();
    fireEvent.change(input, { target: { value: `${'a'.repeat(1_020)}.md` } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toBe('Path must be 1,024 characters or fewer.');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('"Save as new file" refuses "." and ".." the same way', () => {
    const { input, submitBtn, onConfirm } = renderModal({ prefillSuffix: '-copy' });
    fireEvent.change(input, { target: { value: '..' } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toBe('Path cannot contain "." or ".." segments');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('a prefilled name holding a control character is refused on submit', () => {
    const { submitBtn, onConfirm } = renderModal({
      currentFullPath: 'docs/odd\u0001name.md',
      prefillSuffix: '-copy',
    });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toBe('Filename cannot contain path separators');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.todo('blocks no-op rename to the current filename');
  it.todo('selects the basename portion on open (cursor convenience)');
  it.todo('Esc key calls onCancel');
  it.todo('click-outside calls onCancel');
});

describe('RenameFileModal asks before a changed name is discarded (A1, v2.0.11)', () => {
  const exits = () => [screen.getByRole('button', { name: 'Cancel' })];

  it('the prefilled name, unchanged: Escape, a backdrop click and Cancel close it at once', () => {
    const { onCancel } = renderModal();
    expectClosesAtOnce(onCancel, exits);
  });

  it('a changed name: they ask "Discard?"; Discard closes it', () => {
    const { input, onCancel } = renderModal();
    fireEvent.change(input, { target: { value: 'overview.md' } });
    expectAsksBeforeDiscarding(onCancel, exits);
  });
});
