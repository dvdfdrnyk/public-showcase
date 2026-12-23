/**
 * Wikilink filename-match resolver — Phase 19 (PC-06 WIKI-02), Plan 19-01 Task 2.
 *
 * Obsidian semantics (OQ-15 / 19-RESEARCH.md Pattern 5 + Operation 2):
 *   - basename match (a `[[Foo]]` resolves to any `.../Foo.md`)
 *   - case-insensitive
 *   - extension-optional (`[[Foo]]` and `[[Foo.md]]` both resolve)
 *   - exact-path disambiguation (`[[docs/Foo]]` targets a single file even when
 *     the basename `Foo` is ambiguous across folders)
 *
 * SERVER-SAFE pure module: no `react-markdown` / `remark-*` / `unist-*` import,
 * no IO. Resolution operates only on the supplied paths.
 *
 * CALLER CONTRACT: `buildBasenameIndex` does NO `.obsidian/` filtering. Callers
 * pass ONLY the `.md` paths they want resolvable; the 19-02 index builder filters
 * `.obsidian/` (and any other exclusions) BEFORE calling.
 */

/** Discriminated union for a single wikilink resolution outcome. */
export type WikilinkResolution =
  | { kind: 'resolved'; path: string }
  | { kind: 'unresolved' }
  | { kind: 'ambiguous'; paths: string[] };

/**
 * Build a lookup map from a list of `.md` paths.
 *
 * For each path we register two key kinds (both lowercased, `.md` stripped):
 *   - a BASENAME key (filename only) → may accumulate multiple paths (ambiguous)
 *   - an EXACT-PATH key (full path) → always exactly `[path]` (disambiguator)
 *
 * A bare target `Foo` hits the basename key; a path target `docs/Foo` hits the
 * exact-path key — so `resolveWikilink` needs only a single map lookup.
 */
export function buildBasenameIndex(mdPaths: string[]): Map<string, string[]> {
  const idx = new Map<string, string[]>();
  for (const p of mdPaths) {
    const base = p.split('/').pop()!.replace(/\.md$/i, '').toLowerCase();
    const existing = idx.get(base);
    if (existing) {
      existing.push(p);
    } else {
      idx.set(base, [p]);
    }
    // Exact-path key — always resolves to this single path.
    idx.set(p.toLowerCase().replace(/\.md$/i, ''), [p]);
  }
  return idx;
}

/**
 * Resolve a wikilink target against a prebuilt basename index.
 *
 * Strips a trailing `#heading` (split on the first `#`) and a `.md` extension,
 * lowercases, then looks up the single resulting key:
 *   - 0 candidates → unresolved
 *   - 1 candidate  → resolved
 *   - >1 candidate → ambiguous (all candidates returned)
 */
export function resolveWikilink(
  target: string,
  idx: Map<string, string[]>,
): WikilinkResolution {
  const filePart = target.split('#', 1)[0];
  const key = filePart.replace(/\.md$/i, '').toLowerCase();
  const cands = idx.get(key) ?? [];
  if (cands.length === 0) return { kind: 'unresolved' };
  if (cands.length === 1) return { kind: 'resolved', path: cands[0] };
  return { kind: 'ambiguous', paths: cands };
}
