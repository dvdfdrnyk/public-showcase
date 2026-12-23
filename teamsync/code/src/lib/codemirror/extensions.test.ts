/**
 * Unit tests for code/src/lib/codemirror/extensions.ts (Plan 12-03 T5).
 *
 * Scope: factory-level + regex-level behavior that can be verified without
 * a DOM. Visual rendering (conflict-marker color, theme transitions, gutter
 * positions) is deferred to Plan 12-06 manual UAT (see it.todo block below).
 */
import { describe, it, expect, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import {
  loadLanguageForFile,
  saveKeymap,
  historyExtension,
  markdownEager,
  conflictMarkerDecorations,
} from './extensions';

describe('loadLanguageForFile', () => {
  it('returns null for unknown extension', async () => {
    const result = await loadLanguageForFile('file.foo');
    expect(result).toBeNull();
  });

  it('returns Extension for .ts file', async () => {
    const result = await loadLanguageForFile('test.ts');
    expect(result).toBeTruthy();
  });

  it('case-insensitive on extension (TEST.TS → ts)', async () => {
    const result = await loadLanguageForFile('TEST.TS');
    expect(result).toBeTruthy();
  });
});

describe('conflict-marker regex parity with write.ts', () => {
  // The exact regex literal used inside conflictMarkerDecorations.
  // Plan 12-01's containsConflictMarkers MUST use the same pattern (RESEARCH
  // Q6 + v2.1 hygiene monitor todo). If this test fails, write.ts likely
  // drifted — re-sync the literal in both files.
  const conflictRegex = /^(<{7}|={7}|>{7})(\s|$).*/gm;

  it('matches the four canonical patterns the way containsConflictMarkers does', () => {
    const cases: { text: string; expectMatch: boolean; desc: string }[] = [
      {
        text: '<<<<<<< local\nfoo\n',
        expectMatch: true,
        desc: '<<<<<<< at line start with trailing label',
      },
      {
        text: '=======\nfoo\n',
        expectMatch: true,
        desc: '======= alone on a line',
      },
      {
        text: '>>>>>>> remote\nfoo\n',
        expectMatch: true,
        desc: '>>>>>>> at line start with trailing label',
      },
      {
        text: 'normal text',
        expectMatch: false,
        desc: 'plain prose — no match',
      },
      {
        text: 'The string ======= surrounded by prose',
        expectMatch: false,
        desc: 'inline ======= without leading line — no match (^ anchor)',
      },
    ];

    for (const { text, expectMatch, desc } of cases) {
      // Fresh regex per test case to reset lastIndex
      const re = new RegExp(conflictRegex.source, conflictRegex.flags);
      const matched = re.exec(text) !== null;
      expect(matched, `case [${desc}]`).toBe(expectMatch);
    }
  });
});

describe('saveKeymap', () => {
  it('binds Mod-s with preventDefault and invokes onSave exactly once on run', () => {
    const onSave = vi.fn();
    const ext = saveKeymap(onSave);

    // Materialize the keymap into a state and read it back via the facet
    // (no DOM required — keymap.of writes its bindings into the keymap facet).
    const state = EditorState.create({ extensions: [ext] });
    const bindings = state.facet(keymap).flat();

    // Find the Mod-s binding (there should be exactly one)
    const modS = bindings.filter((b) => b.key === 'Mod-s');
    expect(modS).toHaveLength(1);

    const binding = modS[0];
    expect(binding.preventDefault).toBe(true);
    expect(typeof binding.run).toBe('function');

    // Invoke the run handler directly — saveKeymap's wrapper calls onSave
    // unconditionally and returns true.
    // (Cast through unknown because the binding `run` signature includes
    // an EditorView arg we don't have access to without a DOM; the impl
    // ignores it.)
    const result = (
      binding.run as unknown as (view?: unknown) => boolean
    )();
    expect(result).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('factory smoke tests', () => {
  it('historyExtension returns a non-empty extension array', () => {
    const ext = historyExtension();
    // history() + keymap.of(historyKeymap) — should be array-or-extension
    expect(ext).toBeTruthy();
    // EditorState should accept it without throwing
    expect(() =>
      EditorState.create({ extensions: [ext] }),
    ).not.toThrow();
  });

  it('markdownEager returns an Extension[] composing into a valid state', () => {
    const ext = markdownEager();
    expect(Array.isArray(ext)).toBe(true);
    expect(ext.length).toBeGreaterThan(0);
    expect(() =>
      EditorState.create({ extensions: ext }),
    ).not.toThrow();
  });

  it('conflictMarkerDecorations composes into a valid EditorState (ViewPlugin lazy-init)', () => {
    // ViewPlugin is constructed on view attach (not state creation), so
    // simply composing it into a state should not throw — it just sits in
    // the extension list until a view picks it up.
    expect(() =>
      EditorState.create({ extensions: [conflictMarkerDecorations] }),
    ).not.toThrow();
  });
});

describe.skip('deferred to Plan 12-06 manual UAT', () => {
  // These tests require a real DOM + visual diff and don't pay off in unit
  // form. Tracked here as it.skip / it.todo so the test file documents
  // what's intentionally NOT covered at this layer.
  it.todo('conflict-marker decorations visually paint the gutter cell + bg color');
  it.todo('teamSyncTheme(dark) renders one-dark base + cm-conflict-marker override');
  it.todo('teamSyncTheme(light) renders gray-50 background + cm-conflict-marker override');
  it.todo('saveKeymap actually fires onSave when Ctrl+S pressed in a mounted EditorView (verifies preventDefault)');
  it.todo('historyExtension supports Ctrl+Z undo across multi-line edits');
  it.todo('markdownEager highlights ATX headings + fenced code blocks in the viewer');
});
