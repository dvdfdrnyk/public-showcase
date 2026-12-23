/**
 * Wikilink tokenizer — Phase 19 (PC-06 WIKI-01), Plan 19-01 Task 1.
 *
 * The single source of `[[...]]` grammar. Both the index builder (19-02) and
 * the remark transformer (19-04) call `parseWikilinks` so render + scan can
 * never drift (see 19-RESEARCH.md Pattern 1).
 *
 * SERVER-SAFE: this module is plain TS over a string — it MUST NOT import
 * `react-markdown`, any `remark-*`, any `unist-*`, or any ESM-only package, so
 * the server-side index builder does not drag ESM into the esbuild bundle
 * (LM1 / 19-RESEARCH.md Pitfall 7). Pure function, no IO.
 *
 * Code-fence safety is NOT this module's concern: the tokenizer is a regex over
 * raw text. The REMARK consumer applies it only to `text` AST nodes (never
 * `code`/`inlineCode`), so fenced `[[x]]` is never linkified on render. The
 * index consumer scans raw text — indexing a fenced `[[x]]` is a harmless
 * forward edge that simply will not render as a link ("index is a superset"
 * stance; 19-RESEARCH.md Pattern 1).
 */

export interface WikilinkToken {
  /** Full matched text, e.g. "[[Foo|Bar]]" or "![[img.png]]". */
  raw: string;
  /** Target (basename or path, pre-resolution), trimmed, e.g. "Foo". */
  target: string;
  /** Display text after `|`, trimmed, or null. */
  alias: string | null;
  /** `#heading` part stripped of the leading `#`, trimmed, or null (OPEN-3). */
  heading: string | null;
  /** True when preceded by `!` → `![[...]]` (OPEN-2). */
  isEmbed: boolean;
  /** Char offset of the match start in the source string. */
  start: number;
  /** Char offset one past the match end (`start + raw.length`). */
  end: number;
}

/**
 * Grammar (19-RESEARCH.md Operation 1):
 *   - group 1: optional leading `!` (embed marker)
 *   - `[[`
 *   - group 2: target chars, excluding `]`, `|`, `#`
 *   - group 3: optional `#heading`, excluding `]`, `|`
 *   - group 4: optional `|alias`, excluding `]`
 *   - `]]`
 *
 * Every part also excludes `[` and newlines and is length-bounded. Without
 * that, a run of `[` characters with no closing `]]` made each start position
 * scan to the end of the text (quadratic: about 1.3 s of blocked event loop at
 * 40k characters, minutes for a 1 MB repo file), in the server index build and
 * in the browser renderer alike (threat T-19-01). Obsidian doesn't allow `[`
 * or a line break in a link either.
 */
const WIKILINK_RE = /(!?)\[\[([^[\]|#\n]{1,500})(#[^[\]|\n]{0,500})?(\|[^[\]\n]{0,500})?\]\]/g;

export function parseWikilinks(text: string): WikilinkToken[] {
  const out: WikilinkToken[] = [];
  for (const m of text.matchAll(WIKILINK_RE)) {
    out.push({
      raw: m[0],
      target: m[2].trim(),
      heading: m[3] ? m[3].slice(1).trim() : null,
      alias: m[4] ? m[4].slice(1).trim() : null,
      isEmbed: m[1] === '!',
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }
  return out;
}
