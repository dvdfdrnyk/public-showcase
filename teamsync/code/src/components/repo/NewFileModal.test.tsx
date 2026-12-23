// @vitest-environment jsdom
/**
 * Tests for NewFileModal.tsx (Plan 12-04 T3; nested-subpath relaxation
 * 2026-07-06).
 *
 * D-16 validation rules — now allowing nested subpaths with path-traversal
 * guards — plus it.todo placeholders for the visual UAT scenarios (focus,
 * click-outside dismiss, Esc) deferred to Plan 12-06.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NewFileModal, dropControlCharacters, validateNewFilename } from './NewFileModal';
import { TEXT } from '@/lib/limits';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

function renderModal(overrides: {
  existingFilenames?: string[];
  sectionPathPrefix?: string;
  onCreate?: (full: string) => void;
} = {}) {
  const onCreate = overrides.onCreate ?? vi.fn();
  const onCancel = vi.fn();
  render(
    <NewFileModal
      isOpen={true}
      sectionPathPrefix={overrides.sectionPathPrefix ?? 'docs/'}
      existingFilenames={overrides.existingFilenames ?? []}
      onCreate={onCreate}
      onCancel={onCancel}
    />,
  );
  const input = screen.getByLabelText(/Filename/i) as HTMLInputElement;
  const submitBtn = screen.getByRole('button', { name: /Create/i });
  return { input, submitBtn, onCreate, onCancel };
}

describe('NewFileModal (Plan 12-04 T3 — D-16 validation)', () => {
  it('accepts nested subpaths and composes the full path', () => {
    const { input, submitBtn, onCreate } = renderModal({ sectionPathPrefix: 'apps/' });
    fireEvent.change(input, { target: { value: 'api/tools/foo.md' } });
    fireEvent.click(submitBtn);
    expect(onCreate).toHaveBeenCalledWith('apps/api/tools/foo.md');
  });

  it('auto-appends .md keyed off the final segment (not intermediate dots)', () => {
    const { input, submitBtn, onCreate } = renderModal({ sectionPathPrefix: 'apps/' });
    fireEvent.change(input, { target: { value: 'api.v2/tools/foo' } });
    fireEvent.click(submitBtn);
    expect(onCreate).toHaveBeenCalledWith('apps/api.v2/tools/foo.md');
  });

  it('auto-appends .md when input has no extension', () => {
    const { input, submitBtn, onCreate } = renderModal({ sectionPathPrefix: 'docs/' });
    fireEvent.change(input, { target: { value: 'architecture' } });
    fireEvent.click(submitBtn);
    expect(onCreate).toHaveBeenCalledWith('docs/architecture.md');
  });

  it('blocks duplicates against existingFilenames', () => {
    const { input, submitBtn, onCreate } = renderModal({
      existingFilenames: ['architecture.md', 'readme.md'],
      sectionPathPrefix: 'docs/',
    });
    fireEvent.change(input, { target: { value: 'architecture.md' } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert').textContent).toMatch(/already exists/i);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('the name field stops at TEXT.repoPath characters and drops control characters as typed', () => {
    const { input } = renderModal();
    expect(input.maxLength).toBe(TEXT.repoPath);
    fireEvent.change(input, { target: { value: 'fo\u0000o\u001f.md' } });
    expect(input.value).toBe('foo.md');
  });

  it.each([
    ['..', /"\." or "\.\." segments/],
    ['a/../b.md', /"\." or "\.\." segments/],
    ['api\\tools\\foo.md', /path separators/i],
  ])('refuses %j inline and keeps Create disabled', (value, message) => {
    const { input, submitBtn, onCreate } = renderModal();
    fireEvent.change(input, { target: { value } });
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(submitBtn);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('refuses a full path over TEXT.repoPath with the length message', () => {
    const { input, submitBtn, onCreate } = renderModal({ sectionPathPrefix: 'docs/' });
    // 1,020 typed + 'docs/' + '.md' = 1,028 > 1,024.
    fireEvent.change(input, { target: { value: 'a'.repeat(1_020) } });
    expect(screen.getByRole('alert').textContent).toBe('Path must be 1,024 characters or fewer.');
    expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(submitBtn);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it.todo('focuses the input on open');
  it.todo('click-outside the modal calls onCancel');
  it.todo('Esc key calls onCancel');
  it.todo('renders nothing when isOpen=false');
});

describe('validateNewFilename (nested subpaths + path-traversal guards)', () => {
  const SUB = { allowSubpaths: true } as const;

  it('allows a plain filename and auto-appends .md', () => {
    expect(validateNewFilename('foo', [], 'docs/', SUB)).toEqual({
      ok: true,
      filename: 'foo.md',
    });
  });

  it('allows a nested subpath, appending .md to the final segment', () => {
    expect(validateNewFilename('api/tools/foo', [], 'apps/', SUB)).toEqual({
      ok: true,
      filename: 'api/tools/foo.md',
    });
  });

  it('keeps an explicit extension on the final segment', () => {
    expect(validateNewFilename('api/tools/foo.ts', [], 'apps/', SUB)).toEqual({
      ok: true,
      filename: 'api/tools/foo.ts',
    });
  });

  it('rejects a leading slash (absolute path escape)', () => {
    const r = validateNewFilename('/etc/passwd', [], 'apps/', SUB);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/start with/i);
  });

  it('rejects a ".." traversal segment', () => {
    const r = validateNewFilename('api/../../secret.md', [], 'apps/', SUB);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/"\.\." segments|\.\./);
  });

  it('rejects a bare "." segment', () => {
    const r = validateNewFilename('api/./foo.md', [], 'apps/', SUB);
    expect(r.ok).toBe(false);
  });

  it('rejects empty segments (double slash / trailing slash)', () => {
    expect(validateNewFilename('api//foo.md', [], 'apps/', SUB).ok).toBe(false);
    expect(validateNewFilename('api/tools/', [], 'apps/', SUB).ok).toBe(false);
  });

  it('rejects empty input', () => {
    const r = validateNewFilename('   ', [], 'apps/', SUB);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/required/i);
  });

  it('still blocks duplicates (direct-child match, case-sensitive)', () => {
    const r = validateNewFilename('readme', ['readme.md'], 'docs/', SUB);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/already exists/i);
  });

  it('STRICT mode (default, used by rename) still rejects any "/"', () => {
    const r = validateNewFilename('sub/foo.md', [], 'docs/');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/path separator/i);
  });
});

describe('validateNewFilename matches the server (isSafeRepoPath) in both modes', () => {
  const SUB = { allowSubpaths: true } as const;
  const modes = [
    ['strict', undefined],
    ['subpaths', SUB],
  ] as const;

  it.each(modes)('%s: refuses "." and ".."', (_mode, options) => {
    for (const name of ['.', '..', ' .. ']) {
      const r = validateNewFilename(name, [], 'docs/', options);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe('Path cannot contain "." or ".." segments');
    }
  });

  it.each(modes)('%s: refuses a backslash and control characters', (_mode, options) => {
    for (const name of ['a\\b.md', '..\\secret', 'foo\u0000.md', 'foo\tbar.md', 'foo\u007f.md']) {
      const r = validateNewFilename(name, [], 'docs/', options);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe('Filename cannot contain path separators');
    }
  });

  it.each(modes)('%s: checks the full path (prefix + name + .md) against TEXT.repoPath', (_mode, options) => {
    const prefix = 'docs/';
    // Exactly at the limit once '.md' is appended: allowed.
    const fits = 'a'.repeat(TEXT.repoPath - prefix.length - 3);
    expect(validateNewFilename(fits, [], prefix, options)).toEqual({ ok: true, filename: `${fits}.md` });
    const r = validateNewFilename(`${fits}b`, [], prefix, options);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('Path must be 1,024 characters or fewer.');
  });

  it('still allows names with dots that are not "." or ".."', () => {
    expect(validateNewFilename('...md', [], 'docs/')).toEqual({ ok: true, filename: '...md' });
    expect(validateNewFilename('.env', [], 'docs/')).toEqual({ ok: true, filename: '.env' });
    expect(validateNewFilename('a..b/c', [], 'docs/', SUB)).toEqual({ ok: true, filename: 'a..b/c.md' });
  });

  it('refuses when the section prefix itself is not a safe path', () => {
    const r = validateNewFilename('foo.md', [], '../');
    expect(r.ok).toBe(false);
  });
});

describe('dropControlCharacters', () => {
  it('keeps everything but C0 controls and DEL', () => {
    expect(dropControlCharacters('a\u0000b\nc\td\u007fe é')).toBe('abcde é');
  });
});

describe('NewFileModal asks before a typed name is discarded (A1, v2.0.11)', () => {
  const exits = () => [screen.getByRole('button', { name: 'Cancel' })];

  it('empty: Escape, a backdrop click and Cancel close it at once', () => {
    const { onCancel } = renderModal();
    expectClosesAtOnce(onCancel, exits);
  });

  it('with a name typed: they ask "Discard?"; Discard closes it', () => {
    const { input, onCancel } = renderModal();
    fireEvent.change(input, { target: { value: 'notes' } });
    expectAsksBeforeDiscarding(onCancel, exits);
  });
});
