/**
 * Hand-rolled remark/unified transformer for `[[wikilinks]]` — Phase 19
 * (PC-06 WIKI-03), Plan 19-04 Task 1.
 *
 * CONTEXT OPEN-1 Option A: an in-repo unified transformer (NOT a published
 * `remark-wiki-link` package — LM4). It walks the mdast manually (no
 * `unist-util-visit` import — LM4) and rewrites `text` nodes containing
 * `[[...]]` into interleaved `text` + anchor (`link`) nodes. Each anchor carries
 * `data.hName='a'` + `data.hProperties` so react-markdown emits a real `<a>`
 * with `data-wikilink` / `data-resolved` / `data-path` / `data-paths`
 * attributes (the MarkdownRenderer `components.a` branch reads these).
 *
 * Code-fence safety (Pitfall 1 / Test 5,6): `code` and `inlineCode` mdast nodes
 * are skipped entirely — fenced/inline `[[x]]` is never linkified.
 *
 * Embeds (OPEN-2 / Test 7): `![[...]]` tokens (`isEmbed`) are emitted as literal
 * text — recognized-but-not-rendered. A v2.2.X embed feature upgrades only the
 * render path later.
 *
 * Zero runtime dependency: this module imports only the in-repo `parse`/`resolve`
 * libs (type-only for the resolution union). No `react-markdown`, no `remark-*`,
 * no `unist-*`. The mdast shape is described by a minimal local `MdNode`
 * interface so no `mdast` type package is required either.
 */

import { parseWikilinks } from './parse';
import type { WikilinkResolution } from './resolve';

/**
 * Minimal mdast node shape this transformer reads/writes. Kept local so the
 * module has zero type-package dependency (the real unified pipeline passes
 * richer nodes; we only touch these fields).
 */
export interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, string>;
  };
  /** Anchor href placeholder (react-markdown reads `data.hProperties` instead). */
  url?: string;
}

export interface RemarkWikilinkOptions {
  /** Resolve a bare wikilink target to a repo path / unresolved / ambiguous. */
  resolve: (target: string) => WikilinkResolution;
}

/**
 * Build the `hProperties` attribute bag for a single resolved token.
 * Always carries `data-wikilink` + `data-resolved`; adds `data-path` for a
 * resolved hit and `data-paths` (comma-joined) for an ambiguous hit.
 */
function buildAnchorProperties(
  target: string,
  resolution: WikilinkResolution,
): Record<string, string> {
  const props: Record<string, string> = {
    'data-wikilink': target,
    'data-resolved': resolution.kind,
  };
  if (resolution.kind === 'resolved') {
    props['data-path'] = resolution.path;
  } else if (resolution.kind === 'ambiguous') {
    props['data-paths'] = resolution.paths.join(',');
  }
  return props;
}

/**
 * Transform a single `text` node value into a replacement child array,
 * interleaving literal text segments with anchor nodes for each non-embed
 * wikilink token. Returns `null` when the value contains no wikilinks (caller
 * leaves the original node in place — no allocation, no reflow).
 */
function transformTextValue(
  value: string,
  resolve: (target: string) => WikilinkResolution,
): MdNode[] | null {
  const tokens = parseWikilinks(value);
  if (tokens.length === 0) return null;

  const out: MdNode[] = [];
  let cursor = 0;

  for (const token of tokens) {
    // Literal text preceding this token.
    if (token.start > cursor) {
      out.push({ type: 'text', value: value.slice(cursor, token.start) });
    }

    if (token.isEmbed) {
      // OPEN-2: embeds are recognized-but-not-rendered — keep them literal.
      out.push({ type: 'text', value: token.raw });
    } else {
      const resolution = resolve(token.target);
      out.push({
        type: 'link',
        url: '#',
        data: {
          hName: 'a',
          hProperties: buildAnchorProperties(token.target, resolution),
        },
        children: [{ type: 'text', value: token.alias ?? token.target }],
      });
    }

    cursor = token.end;
  }

  // Trailing literal text after the last token.
  if (cursor < value.length) {
    out.push({ type: 'text', value: value.slice(cursor) });
  }

  return out;
}

/**
 * Recursively walk a parent node's children, splicing anchor nodes into any
 * `text` child that contains wikilinks. `code`/`inlineCode` nodes are skipped
 * (and never descended into — they have no element children anyway).
 */
function walk(
  node: MdNode,
  resolve: (target: string) => WikilinkResolution,
): void {
  // Defensive: the unified pipeline (remark-gfm / rehype-raw / etc.) can hand us
  // a tree with empty or undefined child slots; a hand-rolled walker must not
  // assume every node is present. Reading `.type` off an undefined node here was
  // crashing react-markdown's <Markdown> (caught by error.tsx) when rendering
  // repo/vault content. Skip non-nodes instead of throwing.
  if (!node) return;
  // Pitfall 1: never linkify inside code fences / inline code.
  if (node.type === 'code' || node.type === 'inlineCode') return;

  const children = node.children;
  if (!children) return;

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (!child) continue;
    if (child.type === 'code' || child.type === 'inlineCode') continue;

    if (child.type === 'text' && typeof child.value === 'string') {
      const replacement = transformTextValue(child.value, resolve);
      if (replacement) {
        children.splice(i, 1, ...replacement);
        // Advance past the spliced-in nodes (they contain no further text to
        // re-scan; anchor children are already final).
        i += replacement.length - 1;
      }
      continue;
    }

    walk(child, resolve);
  }
}

/**
 * Factory: returns a unified transformer `(tree) => void` that rewrites
 * `[[...]]` text into anchor nodes using the supplied resolver.
 */
export function remarkWikilink(opts: RemarkWikilinkOptions) {
  const { resolve } = opts;
  return (tree: MdNode): void => {
    walk(tree, resolve);
  };
}
