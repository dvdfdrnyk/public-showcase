/**
 * Unit tests for RepoWorkbench's pure tab-strip helpers:
 *   - moveItem              — drag-to-reorder array move.
 *   - keepTabs              — which tabs survive a context-menu close mode.
 *   - resolveActiveAfterClose — active-tab tracking after a removal.
 *
 * The heavy child components (CodeMirror-backed editor/viewer, the section
 * views) are mocked so importing RepoWorkbench for its exported helpers stays
 * light — same approach RepoTabContent.test.tsx uses for ProjectRepoView.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('./CodeFileTree', () => ({ CodeFileTree: () => null }));
vi.mock('./CodeFileEditor', () => ({ CodeFileEditor: () => null }));
vi.mock('./FileContentPane', () => ({ FileContentPane: () => null }));
vi.mock('./NewFileModal', () => ({ NewFileModal: () => null }));
vi.mock('./ContactsGrid', () => ({ ContactsGrid: () => null }));
vi.mock('./InteractionsTimeline', () => ({ InteractionsTimeline: () => null }));
vi.mock('./NotesList', () => ({ NotesList: () => null }));

import { moveItem, keepTabs, resolveActiveAfterClose } from './RepoWorkbench';

type Tab = { key: string };
const tabs = (...keys: string[]): Tab[] => keys.map((key) => ({ key }));

describe('moveItem (tab drag-reorder)', () => {
  it('moves an item forward', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('moves an item backward', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('is a no-op (copy) when from === to', () => {
    const src = ['a', 'b', 'c'];
    const out = moveItem(src, 1, 1);
    expect(out).toEqual(src);
    expect(out).not.toBe(src); // fresh array so setState always re-renders
  });

  it('returns an unchanged copy for out-of-range indices', () => {
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });

  it('preserves membership so an active key stays valid after reorder', () => {
    const reordered = moveItem(tabs('a', 'b', 'c'), 2, 0);
    expect(reordered.map((t) => t.key)).toEqual(['c', 'a', 'b']);
    expect(reordered.some((t) => t.key === 'b')).toBe(true);
  });
});

describe('keepTabs (context-menu close modes)', () => {
  const docs = tabs('a', 'b', 'c', 'd');

  it('"this" removes only the target', () => {
    expect(keepTabs(docs, 'b', 'this').map((t) => t.key)).toEqual(['a', 'c', 'd']);
  });

  it('"others" keeps only the target', () => {
    expect(keepTabs(docs, 'b', 'others').map((t) => t.key)).toEqual(['b']);
  });

  it('"all" removes everything', () => {
    expect(keepTabs(docs, 'b', 'all')).toEqual([]);
  });

  it('"right" keeps the target and everything to its left', () => {
    expect(keepTabs(docs, 'b', 'right').map((t) => t.key)).toEqual(['a', 'b']);
    expect(keepTabs(docs, 'd', 'right').map((t) => t.key)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('returns an unchanged copy when the target is unknown', () => {
    expect(keepTabs(docs, 'zzz', 'others').map((t) => t.key)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });
});

describe('resolveActiveAfterClose (active-tab tracking)', () => {
  it('keeps the previously-active tab when it survived', () => {
    expect(resolveActiveAfterClose(tabs('a', 'c', 'd'), 'c')).toBe('c');
  });

  it('falls back to the last survivor when the active tab was closed', () => {
    expect(resolveActiveAfterClose(tabs('a', 'c', 'd'), 'b')).toBe('d');
  });

  it('returns null when no tabs survive', () => {
    expect(resolveActiveAfterClose([], 'x')).toBeNull();
  });

  it('close-others makes the target active even if it was not', () => {
    const survivors = keepTabs(tabs('a', 'b', 'c'), 'b', 'others');
    expect(resolveActiveAfterClose(survivors, 'a')).toBe('b');
  });

  it('close-to-the-right re-homes an active tab that was in the closed range', () => {
    const survivors = keepTabs(tabs('a', 'b', 'c', 'd'), 'b', 'right');
    // 'd' was active and got closed → falls back to the last survivor 'b'.
    expect(resolveActiveAfterClose(survivors, 'd')).toBe('b');
  });
});
