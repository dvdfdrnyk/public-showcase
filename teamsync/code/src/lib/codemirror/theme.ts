/**
 * Team-sync CodeMirror 6 theme module (Phase 12 Plan 12-03 T3 — D-12 + RESEARCH Q1).
 *
 * Exports a single factory `teamSyncTheme(mode)` that returns a composed
 * CodeMirror Extension for light or dark mode:
 *   - dark mode: layers @codemirror/theme-one-dark + shared conflict-marker overrides
 *   - light mode: layers a custom EditorView.theme (gray-50 background) + the same overrides
 *
 * The conflict-marker CSS class `.cm-conflict-marker` is defined here
 * (NOT in a global stylesheet) because CodeMirror 6 themes use a scoped
 * styling system — a global CSS class would be overridden by CM's
 * shadow-rooted styles. The class is applied by `conflictMarkerDecorations`
 * in `./extensions.ts`. The visual contract is RESEARCH Q1:
 *   - 2px left border #ef4444
 *   - background rgba(248,113,113,0.15)
 *   - 4px left padding (so the border isn't flush with text)
 */
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';

/**
 * Shared cross-mode overrides: conflict-marker decoration style.
 * Layered on top of either light or dark base so both modes share visual
 * treatment for conflict markers in the editor buffer (D-09 + RESEARCH Q1).
 */
const conflictMarkerStyle = EditorView.theme({
  '.cm-conflict-marker': {
    backgroundColor: 'rgba(248, 113, 113, 0.15)',
    borderLeft: '2px solid #ef4444',
    paddingLeft: '4px',
  },
});

/**
 * Light-mode base theme — gray-50 background matching app light surface.
 * Kept intentionally minimal (background, foreground, gutter, active line,
 * selection). Phase 12 polish wave / Claude Design audit can tune further.
 */
const lightTheme: Extension = EditorView.theme(
  {
    '&': {
      backgroundColor: '#fafafa',
      color: '#111827',
    },
    '.cm-content': {
      caretColor: '#111827',
    },
    '.cm-gutters': {
      backgroundColor: '#f3f4f6',
      color: '#6b7280',
      borderRight: '1px solid #e5e7eb',
    },
    '.cm-activeLine': {
      backgroundColor: '#f3f4f6',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#e5e7eb',
    },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: '#bfdbfe',
    },
  },
  { dark: false },
);

/**
 * Returns a CodeMirror theme extension for the requested mode.
 *
 * Compose as the final layer (or first layer — order doesn't matter
 * within a theme stack; later wins on specificity ties):
 *   extensions={[
 *     ...markdownEager(),
 *     historyExtension(),
 *     teamSyncTheme(mode),
 *     conflictMarkerDecorations,
 *   ]}
 */
export function teamSyncTheme(mode: 'light' | 'dark'): Extension {
  return mode === 'dark'
    ? [oneDark, conflictMarkerStyle]
    : [lightTheme, conflictMarkerStyle];
}
