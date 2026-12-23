/**
 * maxDocLength: a CodeMirror change that would take the document past the
 * limit is refused; shorter changes, deletions and values set from outside go
 * through.
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { ExternalChange } from '@uiw/react-codemirror';
import { maxDocLength } from './codemirror-max-length';

function editor(doc: string, max: number) {
  return EditorState.create({ doc, extensions: [maxDocLength(max)] });
}

describe('maxDocLength', () => {
  it('lets typing through up to the limit, and stops it there', () => {
    let state = editor('abc', 5);
    state = state.update({ changes: { from: 3, insert: 'de' }, userEvent: 'input.type' }).state;
    expect(state.doc.toString()).toBe('abcde');
    state = state.update({ changes: { from: 5, insert: 'f' }, userEvent: 'input.type' }).state;
    expect(state.doc.toString()).toBe('abcde');
  });

  it('refuses a paste that would not fit', () => {
    const state = editor('abc', 5).update({ changes: { from: 0, insert: 'xyz' }, userEvent: 'input.paste' }).state;
    expect(state.doc.toString()).toBe('abc');
  });

  it('allows a replacement that keeps the document within the limit', () => {
    const state = editor('abcde', 5).update({ changes: { from: 0, to: 2, insert: 'XY' } }).state;
    expect(state.doc.toString()).toBe('XYcde');
  });

  it('allows deleting from a document that is already over the limit', () => {
    const state = editor('abcdefg', 5).update({ changes: { from: 0, to: 1 } }).state;
    expect(state.doc.toString()).toBe('bcdefg');
  });

  it('lets a value set from outside through (the editor is never blanked)', () => {
    const state = editor('', 5).update({ changes: { from: 0, insert: 'abcdefgh' }, annotations: [ExternalChange.of(true)] }).state;
    expect(state.doc.toString()).toBe('abcdefgh');
  });
});
