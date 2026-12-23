/**
 * `maxLength` for a CodeMirror editor (CodeMirror has no attribute for it).
 * A change that would take the document past `max` characters is refused, as
 * a textarea's maxLength stops typing: the keystroke or the paste that would
 * not fit is not applied. Changes that shorten the document, or keep it at or
 * under `max`, go through.
 *
 * A value the page sets from outside (the `value` prop, which
 * @uiw/react-codemirror applies as an `ExternalChange`) always goes through, so
 * a loaded document is never blanked even if it were already longer than
 * `max`; the server stays the authority for what it stores.
 *
 * Measured in characters (UTF-16 units, line breaks count as one), like
 * `String#length` and the server's checks.
 */
import { EditorState, type Extension } from '@codemirror/state';
import { ExternalChange } from '@uiw/react-codemirror';

export function maxDocLength(max: number): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.annotation(ExternalChange)) return tr;
    const next = tr.newDoc.length;
    if (next <= max || next <= tr.startState.doc.length) return tr;
    return [];
  });
}
