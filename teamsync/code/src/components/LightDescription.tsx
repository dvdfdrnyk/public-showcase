/**
 * LightDescription — a dependency-free renderer for the tiny markdown subset
 * used by project-card / detail-header description blurbs.
 *
 * Why it exists (perf leftovers #4, v2.0.7): `DescriptionRenderer` is a NAMED
 * export of MarkdownRenderer.tsx, so importing it into ProjectCard dragged that
 * module's ENTIRE remark/rehype/react-markdown pipeline (~315 KB — react-markdown,
 * remark-gfm, remark-breaks, rehype-raw, rehype-sanitize, hast-util-sanitize,
 * the wikilink transformer + DisambiguationPicker) onto the /projects first-load
 * JS just to render one-line card blurbs. This component renders the same
 * realistic subset with ZERO third-party deps, keeping the heavy pipeline lazy
 * to the surfaces that render full markdown (threads / overview / repo).
 *
 * Output matches DescriptionRenderer for the subset descriptions actually use:
 *   - paragraphs (blank-line separated)  → <span className="block">
 *   - soft newlines                      → <br/>            (≈ remark-breaks)
 *   - **bold** / __bold__                → <strong className="font-semibold">
 *   - *italic* / _italic_                → <em className="italic">
 *   - ~~strike~~                         → <del>
 *   - `code`                             → <span> (unstyled — matches the
 *                                          DescriptionRenderer `code` handler)
 *   - [text](url)                        → text only (link chrome stripped)
 *   - ![alt](url)                        → removed
 *   - a leading #/list marker per line   → stripped (heading/list → plain text)
 *
 * Emphasis follows CommonMark's flanking rule (no space just inside a
 * delimiter run) so incidental asterisks in prose ("2 * 3 * 4") stay literal,
 * matching the real pipeline. Escapes (\*) and nested tables are out of scope —
 * they don't appear in a one-line card blurb; full markdown lives elsewhere.
 */

interface InlineRule {
  /** Non-global regex; capture group 1 is the inner content. */
  re: RegExp;
  wrap: (inner: React.ReactNode, key: string) => React.ReactNode;
  /** Whether to re-parse the inner content for nested emphasis. */
  recurse: boolean;
}

// Order matters: stronger/longer delimiters are checked first so `**` wins over
// `*` on a tie (earliest-index-wins keeps the first rule that matches at a spot).
const INLINE_RULES: InlineRule[] = [
  {
    re: /\*\*(?!\s)([\s\S]+?)(?<!\s)\*\*/,
    wrap: (inner, key) => <strong key={key} className="font-semibold">{inner}</strong>,
    recurse: true,
  },
  {
    re: /(?<![A-Za-z0-9])__(?!\s)([\s\S]+?)(?<!\s)__(?![A-Za-z0-9])/,
    wrap: (inner, key) => <strong key={key} className="font-semibold">{inner}</strong>,
    recurse: true,
  },
  {
    re: /~~(?!\s)([\s\S]+?)(?<!\s)~~/,
    wrap: (inner, key) => <del key={key}>{inner}</del>,
    recurse: true,
  },
  {
    re: /\*(?!\s)([\s\S]+?)(?<!\s)\*/,
    wrap: (inner, key) => <em key={key} className="italic">{inner}</em>,
    recurse: true,
  },
  {
    re: /(?<![A-Za-z0-9])_(?!\s)([\s\S]+?)(?<!\s)_(?![A-Za-z0-9])/,
    wrap: (inner, key) => <em key={key} className="italic">{inner}</em>,
    recurse: true,
  },
  {
    // Inline code: contents are literal (no nested parse), backticks stripped.
    re: /`([^`]+?)`/,
    wrap: (inner, key) => <span key={key}>{inner}</span>,
    recurse: false,
  },
];

/** Tokenize a single line's inline formatting into React nodes. */
function parseInline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let rest = text;
  let counter = 0;

  while (rest.length > 0) {
    // Find the earliest-matching rule in the remaining string; on a tie the
    // first rule in INLINE_RULES wins (strict `<` keeps the earlier entry).
    let best: { index: number; length: number; inner: string; rule: InlineRule } | null = null;
    for (const rule of INLINE_RULES) {
      const m = rule.re.exec(rest);
      if (m && (best === null || m.index < best.index)) {
        best = { index: m.index, length: m[0].length, inner: m[1], rule };
      }
    }

    if (!best) {
      out.push(rest);
      break;
    }
    if (best.index > 0) out.push(rest.slice(0, best.index));

    const key = `${keyBase}-${counter++}`;
    const inner = best.rule.recurse ? parseInline(best.inner, key) : best.inner;
    out.push(best.rule.wrap(inner, key));
    rest = rest.slice(best.index + best.length);
  }

  return out;
}

/**
 * Strip block-level markers the real pipeline would consume (images, link
 * chrome, leading heading / list markers) before inline tokenizing, so the
 * subset degrades to text the same way DescriptionRenderer does.
 */
function preprocessLine(line: string): string {
  return line
    // ![alt](url) → removed
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // [text](url) → text only
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // leading heading marker (# … ######)
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    // leading unordered/ordered list marker (requires trailing space, so a
    // bare "*italic*" — no space after the marker — is never mistaken for one)
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '');
}

function renderDescription(text: string): React.ReactNode[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  // Blank line(s) separate paragraphs; a single \n inside a block is a soft
  // break (→ <br/>), matching remark-breaks + the DescriptionRenderer `p` split.
  const blocks = normalized.split(/\n[ \t]*\n+/);

  return blocks
    .map((block, bi) => {
      const trimmed = block.replace(/^\n+|\n+$/g, '');
      if (trimmed.trim() === '') return null;

      const lines = trimmed.split('\n');
      const lineNodes: React.ReactNode[] = [];
      lines.forEach((raw, li) => {
        if (li > 0) lineNodes.push(<br key={`br-${bi}-${li}`} />);
        lineNodes.push(...parseInline(preprocessLine(raw), `p${bi}l${li}`));
      });

      return (
        <span key={`p-${bi}`} className="block">
          {lineNodes}
        </span>
      );
    })
    .filter((n): n is React.ReactElement => n !== null);
}

/**
 * Drop-in replacement for `DescriptionRenderer` on description blurbs. Same
 * props ({ text, className }) and same rendered output for the supported subset.
 */
export default function LightDescription({
  text,
  className,
  testId,
  skel,
}: {
  text: string;
  className?: string;
  /** `data-testid`, e.g. `card-description` (the v2.0.10 release check's hook). */
  testId?: string;
  /** The `data-skel` key it shares with its skeleton (row 10). */
  skel?: string;
}) {
  return (
    <div className={className} data-testid={testId} data-skel={skel}>
      {renderDescription(text)}
    </div>
  );
}
