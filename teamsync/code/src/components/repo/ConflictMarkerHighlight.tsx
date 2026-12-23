/**
 * ConflictMarkerHighlight — thin component-namespace alias for the
 * `conflictMarkerDecorations` CodeMirror ViewPlugin from Plan 12-03's
 * `@/lib/codemirror/extensions` module (CONTEXT D-09).
 *
 * This file is NOT a React component — it's a re-export of the CM6
 * ViewPlugin Extension. The naming convention exists so CodeFileEditor.tsx
 * can `import { ConflictMarkerHighlight } from './ConflictMarkerHighlight'`
 * alongside its other component imports, while the actual decoration logic
 * (scan-on-doc-change → mark conflict-marker lines with .cm-conflict-marker)
 * stays inside extensions.ts where the regex + RangeSetBuilder live.
 *
 * Note: there is no 'use client' directive here because this file does not
 * import React and is not used as a JSX element. It re-exports a value that
 * CodeFileEditor passes into its extensions array (which IS in a 'use client'
 * file). The ViewPlugin itself is browser-only by virtue of depending on
 * EditorView, but Next.js will tree-shake it out of the server bundle for
 * any consumer that only references it from a 'use client' boundary.
 */

import { conflictMarkerDecorations } from '@/lib/codemirror/extensions';

export const ConflictMarkerHighlight = conflictMarkerDecorations;
export default ConflictMarkerHighlight;
