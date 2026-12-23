/**
 * Shared CodeMirror 6 contracts for Phase 11 (read-only viewer) and Phase 12 (editor).
 *
 * Cross-phase contract (per Phase 11 D-NEW-11-B):
 *   - Phase 11 CodeFileTree imports getLangExtension, READ_ONLY_BASIC_SETUP, EDITOR_BASE_EXTENSIONS.
 *   - Phase 12 CodeFileEditor imports getLangExtension, EDITABLE_BASIC_SETUP, EDITOR_BASE_EXTENSIONS.
 *
 * Both consumers MUST also pass `theme="dark"` to the @uiw/react-codemirror
 * component. That opts the editor into the bundled dark syntax-highlight style
 * so language tokens render with visible colors on a dark background;
 * DARK_THEME_EXTENSION (below) then layers gutter / active-line / selection
 * overrides on top to lock in our exact palette.
 *
 * DO NOT inline language/theme/basicSetup logic in either consumer; add to this module
 * so changes propagate to BOTH the viewer and the editor without re-work.
 */

import type { Extension } from '@codemirror/state';
import { RangeSetBuilder } from '@codemirror/state';
import {
  EditorView,
  ViewPlugin,
  Decoration,
  type DecorationSet,
  type ViewUpdate,
  keymap,
} from '@codemirror/view';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { go } from '@codemirror/lang-go';
import { rust } from '@codemirror/lang-rust';
import { markdown } from '@codemirror/lang-markdown';
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands';

/**
 * Returns the appropriate CodeMirror language Extension for a file path.
 * Phase 11 (read-only viewer) and Phase 12 (writable editor) both consume this.
 * Adding a new language: add the case here; both phases pick it up automatically.
 *
 * Notes:
 *   - `@codemirror/lang-javascript` covers .js / .jsx / .ts / .tsx via its
 *     `typescript` and `jsx` options. `@codemirror/lang-typescript` does NOT
 *     exist as a separate package (per RESEARCH Q1 footnote).
 *   - Unknown extensions return `[]` — CodeMirror renders the file as plain
 *     text with no syntax highlight.
 */
export function getLangExtension(path: string): Extension | Extension[] {
  if (/\.(ts|tsx|js|jsx)$/.test(path)) {
    return javascript({
      typescript: /\.tsx?$/.test(path),
      jsx: /\.[jt]sx$/.test(path),
    });
  }
  if (/\.py$/.test(path)) return python();
  if (/\.go$/.test(path)) return go();
  if (/\.rs$/.test(path)) return rust();
  return []; // unknown extension → plain text (no syntax highlight)
}

/**
 * basicSetup object for the read-only file viewer (Phase 11 CodeFileTree).
 * Phase 12 must NOT mutate or extend this; if Phase 12 needs different settings,
 * use EDITABLE_BASIC_SETUP instead.
 */
export const READ_ONLY_BASIC_SETUP = {
  lineNumbers: true,
  foldGutter: true,
  highlightActiveLine: false,
  highlightSelectionMatches: false,
  bracketMatching: true,
  autocompletion: false,
  closeBrackets: false,
} as const;

/**
 * basicSetup object for the writable editor (Phase 12 CodeFileEditor).
 * Differs from READ_ONLY_BASIC_SETUP: highlightActiveLine on, autocompletion on,
 * closeBrackets on.
 */
export const EDITABLE_BASIC_SETUP = {
  lineNumbers: true,
  foldGutter: true,
  highlightActiveLine: true,
  highlightSelectionMatches: true,
  bracketMatching: true,
  autocompletion: true,
  closeBrackets: true,
} as const;

/**
 * Dark-theme extension matching v1 aesthetic (bg #1C1C1C, fg #EFECE7).
 * Phase 12 reuses the same theme so editor + viewer feel like one surface.
 */
export const DARK_THEME_EXTENSION: Extension = EditorView.theme(
  {
    '&': { backgroundColor: '#1C1C1C', color: '#EFECE7' },
    '.cm-gutters': {
      backgroundColor: '#161616',
      color: '#5A5A5A',
      borderRight: '1px solid #2E2E2E',
    },
    '.cm-activeLine': { backgroundColor: '#232323' },
    '.cm-selectionBackground': { backgroundColor: '#3D2A1E' },
  },
  { dark: true },
);

/**
 * Common base extensions for both viewer + editor: line wrapping + theme.
 * Callers compose: [...EDITOR_BASE_EXTENSIONS, getLangExtension(path)]
 * (+ any caller-specific extensions).
 */
export const EDITOR_BASE_EXTENSIONS: Extension[] = [
  EditorView.lineWrapping,
  DARK_THEME_EXTENSION,
];

// =============================================================================
// Phase 12 additions (Plan 12-03 T4) — editor-mode factories.
// Phase 11 contracts above remain unchanged (read-only viewer consumers depend
// on getLangExtension / READ_ONLY_BASIC_SETUP / DARK_THEME_EXTENSION /
// EDITOR_BASE_EXTENSIONS — do not modify).
// =============================================================================

/**
 * Eager bundle: markdown language + default keymap (D-11).
 * Returns an Extension[] (not a single Extension) so callers spread it into
 * the editor's extension array:
 *   extensions={[...markdownEager(), historyExtension(), saveKeymap(onSave)]}
 *
 * Markdown is the ONLY eagerly-loaded language because every writable file
 * in v2 (Notes/Interactions/Contacts) is markdown — paying the ~50KB cost
 * up-front is faster than a 1-tick await on mount.
 */
export function markdownEager(): Extension[] {
  return [markdown(), keymap.of(defaultKeymap)];
}

/**
 * Re-export of the lazy language loader (canonical home: ./language-map.ts).
 * Plan 12-04 consumers import from `@/lib/codemirror/extensions` only — they
 * shouldn't need to know whether a language is lazy or eager.
 */
export { loadLanguageForFile } from './language-map';

/**
 * History extension — undo/redo. Default 100-event depth retained (D-13 +
 * RESEARCH Q2). Mod-Z / Mod-Shift-Z keybindings included via historyKeymap.
 */
export function historyExtension(): Extension {
  return [history(), keymap.of(historyKeymap)];
}

/**
 * Save keymap — binds Mod-s (Ctrl+S on Win/Linux, Cmd+S on Mac) to invoke
 * `onSave`. `preventDefault: true` so the browser's "Save Page" dialog
 * never fires (D-14 + RESEARCH Q14).
 *
 * The caller's onSave closure is expected to no-op when not-dirty or when a
 * save is already in flight; this layer just bridges the key to the
 * callback. Returns `true` to tell CodeMirror the event was handled so no
 * other keybinding consumes it.
 */
export function saveKeymap(onSave: () => void): Extension {
  return keymap.of([
    {
      key: 'Mod-s',
      preventDefault: true,
      run: () => {
        onSave();
        return true;
      },
    },
  ]);
}

/**
 * Conflict-marker decoration regex. Same pattern as `containsConflictMarkers`
 * in `code/src/lib/github/write.ts` (Plan 12-01) — keep these literals in
 * lockstep. RESEARCH Q6 + monitoring todo on the v2.1 hygiene list.
 *
 * Matches any LINE that begins with exactly 7 `<`, `=`, or `>` followed by
 * whitespace or end-of-line. The `gm` flags allow multiple matches per buffer
 * with `^` anchored to line-starts.
 */
const conflictMarker = Decoration.mark({ class: 'cm-conflict-marker' });
const CONFLICT_MARKER_LINE_REGEX = /^(<{7}|={7}|>{7})(\s|$).*/gm;

/**
 * ViewPlugin extension that scans the document on construction + on every
 * docChanged update, building a DecorationSet that applies the
 * `.cm-conflict-marker` class to conflict-marker lines (D-09 + RESEARCH Q1).
 * The class itself is styled by `teamSyncTheme(mode)` in `./theme.ts`.
 *
 * Single shared instance is safe across editor mounts — CM6 ViewPlugins are
 * instantiated per-EditorView under the hood.
 */
export const conflictMarkerDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = this.build(update.view);
    }
    build(view: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      const text = view.state.doc.toString();
      // Clone the regex per scan so the lastIndex state is local to this call.
      const re = new RegExp(
        CONFLICT_MARKER_LINE_REGEX.source,
        CONFLICT_MARKER_LINE_REGEX.flags,
      );
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const from = m.index;
        const to = from + m[0].length;
        builder.add(from, to, conflictMarker);
      }
      return builder.finish();
    }
  },
  { decorations: (v) => v.decorations },
);

/**
 * Re-export of the theme factory (canonical home: ./theme.ts). Plan 12-04
 * consumers import from `@/lib/codemirror/extensions` only.
 */
export { teamSyncTheme } from './theme';
