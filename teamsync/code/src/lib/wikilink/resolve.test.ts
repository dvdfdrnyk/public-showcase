import { describe, it, expect } from 'vitest';
import {
  buildBasenameIndex,
  resolveWikilink,
  type WikilinkResolution,
} from './resolve';

/**
 * Phase 19 (PC-06 WIKI-02) resolver tests — Plan 19-01 Task 2.
 *
 * Obsidian filename-match semantics: case-insensitive, extension-optional,
 * basename-level resolution with exact-path disambiguation. The resolver is a
 * pure string lookup over a prebuilt Map; `.obsidian/` filtering is the
 * caller's contract (the 19-02 index builder filters before calling).
 */
describe('buildBasenameIndex + resolveWikilink', () => {
  it('Test 1: resolved unique basename', () => {
    const idx = buildBasenameIndex(['docs/Foo.md', 'notes/Bar.md']);
    const r = resolveWikilink('Foo', idx);
    expect(r).toEqual({ kind: 'resolved', path: 'docs/Foo.md' });
  });

  it('Test 2: case-insensitive lookup', () => {
    const idx = buildBasenameIndex(['docs/Foo.md', 'notes/Bar.md']);
    const r = resolveWikilink('foo', idx);
    expect(r).toEqual({ kind: 'resolved', path: 'docs/Foo.md' });
  });

  it('Test 3: extension-optional (target carries .md)', () => {
    const idx = buildBasenameIndex(['docs/Foo.md', 'notes/Bar.md']);
    const r = resolveWikilink('Foo.md', idx);
    expect(r).toEqual({ kind: 'resolved', path: 'docs/Foo.md' });
  });

  it('Test 4: unresolved when no basename matches', () => {
    const idx = buildBasenameIndex(['docs/Foo.md', 'notes/Bar.md']);
    const r = resolveWikilink('Nope', idx);
    expect(r).toEqual({ kind: 'unresolved' });
  });

  it('Test 5: ambiguous returns all candidates', () => {
    const idx = buildBasenameIndex(['a/Foo.md', 'b/Foo.md']);
    const r = resolveWikilink('Foo', idx);
    expect(r.kind).toBe('ambiguous');
    if (r.kind === 'ambiguous') {
      expect(r.paths.sort()).toEqual(['a/Foo.md', 'b/Foo.md']);
    }
  });

  it('Test 6: exact path key disambiguates an ambiguous basename', () => {
    const idx = buildBasenameIndex(['docs/Foo.md', 'other/Foo.md']);
    const r = resolveWikilink('docs/Foo', idx);
    expect(r).toEqual({ kind: 'resolved', path: 'docs/Foo.md' });
  });

  it('Test 7: heading-bearing target resolves the file part', () => {
    const idx = buildBasenameIndex(['docs/Foo.md', 'notes/Bar.md']);
    const r = resolveWikilink('Foo#Section', idx);
    expect(r).toEqual({ kind: 'resolved', path: 'docs/Foo.md' });
  });
});

// Type-only: the discriminated union exports correctly.
const _resolved: WikilinkResolution = { kind: 'resolved', path: 'x' };
const _unresolved: WikilinkResolution = { kind: 'unresolved' };
const _ambiguous: WikilinkResolution = { kind: 'ambiguous', paths: [] };
void _resolved;
void _unresolved;
void _ambiguous;
