/**
 * Per-extension dynamic-import map for CodeMirror 6 lazy language packages
 * (Phase 12 Plan 12-03 T2 — D-11 + RESEARCH Q3).
 *
 * Each entry returns a Promise<Extension> that resolves to the configured
 * language extension. Markdown is NOT in this map — it is loaded eagerly
 * via `markdownEager()` in `./extensions.ts` because every writable file in
 * v2 is overwhelmingly likely to be markdown.
 *
 * Adding a new language:
 *   1. `npm install --save @codemirror/lang-<name>` (preserve other deps; see
 *      Plan 12-03 T1 for the include rules).
 *   2. Add a key here mapping the file-extension(s) to the dynamic-import.
 *   3. No consumer changes required — `loadLanguageForFile` reads this map.
 */
import type { Extension } from '@codemirror/state';

export const LANGUAGE_LOADERS: Record<string, () => Promise<Extension>> = {
  ts: () =>
    import('@codemirror/lang-javascript').then((m) =>
      m.javascript({ typescript: true }),
    ),
  tsx: () =>
    import('@codemirror/lang-javascript').then((m) =>
      m.javascript({ typescript: true, jsx: true }),
    ),
  js: () => import('@codemirror/lang-javascript').then((m) => m.javascript()),
  jsx: () =>
    import('@codemirror/lang-javascript').then((m) =>
      m.javascript({ jsx: true }),
    ),
  json: () => import('@codemirror/lang-json').then((m) => m.json()),
  yaml: () => import('@codemirror/lang-yaml').then((m) => m.yaml()),
  yml: () => import('@codemirror/lang-yaml').then((m) => m.yaml()),
  html: () => import('@codemirror/lang-html').then((m) => m.html()),
  css: () => import('@codemirror/lang-css').then((m) => m.css()),
};

/**
 * Load and return the CodeMirror language Extension for a given file path.
 * Returns `null` for unknown extensions; the caller renders the file as
 * plain text with no syntax highlighting.
 *
 * Case-insensitive on the file extension (e.g. `README.MD` → `md` — but
 * markdown is eager, not here; e.g. `Main.TS` → resolves the ts loader).
 */
export async function loadLanguageForFile(
  path: string,
): Promise<Extension | null> {
  const ext = getExtensionForPath(path);
  const loader = LANGUAGE_LOADERS[ext];
  return loader ? await loader() : null;
}

/**
 * Extract the lowercase file-extension from a path.
 *   `foo/bar.TS` → `ts`
 *   `README`     → `''`
 *   `archive.tar.gz` → `gz`
 *
 * Public so component code can branch on extension without re-implementing
 * the parse (e.g. to decide whether to render as Markdown vs. CodeMirror).
 */
export function getExtensionForPath(path: string): string {
  return path.split('.').pop()?.toLowerCase() ?? '';
}
