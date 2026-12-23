'use client';

import { useId, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { defaultSchema } from 'hast-util-sanitize';
import { remarkWikilink } from '@/lib/wikilink/remark-wikilink';
import type { WikilinkResolution } from '@/lib/wikilink/resolve';
import DisambiguationPicker from '@/components/wikilink/DisambiguationPicker';
import Collapse from '@/components/ui/Collapse';
import { findMentions } from '@/lib/mention-match';
import { displayNameKey } from '@/lib/display-name';
import GithubLink from '@/components/links/GithubLink';

const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'u', 'span'],
  attributes: {
    ...defaultSchema.attributes,
    // Wikilink anchors carry data-* attributes (WIKI-03) — allow them through
    // the sanitizer so the components.a branch can read them. Values are
    // repo-relative paths / resolution kinds only (T-19-11).
    a: [
      ...(defaultSchema.attributes?.a ?? []),
      'dataWikilink',
      'dataResolved',
      'dataPath',
      'dataPaths',
    ],
    // No `style` on anything: inline styles in a reply could cover the page
    // with a fake sign-in box. Mention chips carry their colour in
    // data-mention-color instead, and the span component below turns a valid
    // hex value into a style React builds itself.
    span: ['dataMentionColor'],
  },
  protocols: {
    ...defaultSchema.protocols,
  },
};

/**
 * Wikilink render handlers threaded through the renderer tree (Phase 19
 * WIKI-03). All optional — when `resolve` is absent, wikilink rendering is OFF
 * and behavior is byte-identical to pre-Phase-19 (back-compat — LM5).
 */
interface WikilinkHandlers {
  /** Resolver closure (target → resolution). Presence enables the plugin. */
  resolve?: (target: string) => WikilinkResolution;
  /** Navigate to a resolved/selected wikilink target (caller opens file view). */
  onNavigate?: (path: string, heading?: string | null) => void;
  /** Open the disambiguation picker for an ambiguous wikilink. */
  onAmbiguous?: (target: string, paths: string[]) => void;
}

const MENTION_REGEX = /@([a-zA-Z][^\s@]*)/g;

interface MentionAccount {
  name: string;
  tag_color: string;
}

export interface SectionClaimEntry {
  heading: string;
  account_ids: string[];
}

export interface ClaimContext {
  currentUserId: string;
  accounts: Array<{ _id: string; name: string; tagColor?: string; avatarUrl?: string | null }>;
  claims: SectionClaimEntry[];
  onClaim: (heading: string) => void;
  onUnclaim: (heading: string) => void;
  /** Replace any existing claimer with the current user (single-user subtask claim) */
  onClaimSingle: (heading: string) => void;
}

interface MarkdownRendererProps {
  body: string;
  onImageClick?: (src: string) => void;
  mentionAccounts?: MentionAccount[];
  collapsible?: boolean;
  /**
   * WIKI-03: when provided, `[[wikilinks]]` are rendered as in-app links via
   * the remarkWikilink transformer. When ABSENT, wikilink rendering is OFF and
   * behavior is byte-identical to pre-Phase-19 (back-compat — LM5).
   */
  resolveWikilink?: (target: string) => WikilinkResolution;
  /**
   * Called when a resolved/selected wikilink is clicked. The caller decides how
   * to open the file view. No-op when absent.
   */
  onWikilinkNavigate?: (path: string, heading?: string | null) => void;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_MENTION_COLOR = '#A39C8F';

function applyMentionColors(text: string, accounts: MentionAccount[]): string {
  // Looked up by the same key mentions match on (lib/display-name.ts), so
  // @ＤＡＮＡ gets Dana's colour.
  const colorMap = new Map(accounts.map((a) => [displayNameKey(a.name), a.tag_color]));
  const chip = (name: string) => {
    const stored = colorMap.get(displayNameKey(name));
    const color = stored && HEX_COLOR.test(stored) ? stored : DEFAULT_MENTION_COLOR;
    return `<span data-mention-color="${color}">@${name}</span>`;
  };
  // Known names first, whole (they can contain spaces: "@Dana Smith", as the
  // composer inserts them; lib/mention-match.ts). Any other @word keeps the
  // single-word chip in the default colour, as before.
  let out = '';
  let cursor = 0;
  for (const m of findMentions(text, accounts.map((a) => a.name))) {
    out += text.slice(cursor, m.start).replace(MENTION_REGEX, (_match, name: string) => chip(name));
    out += chip(text.slice(m.start + 1, m.end));
    cursor = m.end;
  }
  return out + text.slice(cursor).replace(MENTION_REGEX, (_match, name: string) => chip(name));
}

/** Split markdown body by ## headings into sections. */
function splitSections(body: string): { heading: string | null; content: string }[] {
  const lines = body.split('\n');
  const sections: { heading: string | null; content: string }[] = [];
  let heading: string | null = null;
  let contentLines: string[] = [];

  for (const line of lines) {
    const h2Match = line.match(/^## (.+)/);
    if (h2Match) {
      const prevContent = contentLines.join('\n').trim();
      if (heading !== null || prevContent) {
        sections.push({ heading, content: prevContent });
      }
      heading = h2Match[1].trim();
      contentLines = [];
    } else {
      contentLines.push(line);
    }
  }

  const lastContent = contentLines.join('\n').trim();
  if (heading !== null || lastContent) {
    sections.push({ heading, content: lastContent });
  }

  return sections;
}

/** Split a section's content by ### headings into sub-sections. */
function splitSubSections(content: string): { heading: string | null; content: string }[] {
  const lines = content.split('\n');
  const sections: { heading: string | null; content: string }[] = [];
  let heading: string | null = null;
  let contentLines: string[] = [];

  for (const line of lines) {
    const h3Match = line.match(/^### (.+)/);
    if (h3Match) {
      const prevContent = contentLines.join('\n').trim();
      if (heading !== null || prevContent) {
        sections.push({ heading, content: prevContent });
      }
      heading = h3Match[1].trim();
      contentLines = [];
    } else {
      contentLines.push(line);
    }
  }

  const lastContent = contentLines.join('\n').trim();
  if (heading !== null || lastContent) {
    sections.push({ heading, content: lastContent });
  }

  return sections;
}

/**
 * Which image sources a reply, thread or repo document may load: one of our
 * uploaded files (/api/files/<24-hex id>) or an https URL. A relative or other
 * same-origin src would make every viewer's browser send a GET, with their
 * session cookie, to any path in the app (for example a host-only admin route),
 * each time the page is viewed.
 */
const FILE_IMAGE_SRC = /^\/api\/files\/[0-9a-f]{24}$/i;
export function safeImageSrc(src: string | undefined): string | undefined {
  if (!src) return undefined;
  if (FILE_IMAGE_SRC.test(src)) return src;
  try {
    return new URL(src).protocol === 'https:' ? src : undefined;
  } catch {
    return undefined;
  }
}

const mdComponents = (
  onImageClick?: (src: string) => void,
  wikilink?: WikilinkHandlers,
) => ({
  img({ src, alt }: { src?: string | Blob; alt?: string }) {
    const resolvedSrc = safeImageSrc(typeof src === 'string' ? src : undefined);
    // An image the app won't load shows its alt text instead.
    if (!resolvedSrc) return alt ? <span>{alt}</span> : null;
    return (
      <img
        src={resolvedSrc}
        alt={alt ?? ''}
        className={`max-w-lg w-full${onImageClick ? ' cursor-pointer' : ''}`}
        onClick={onImageClick && resolvedSrc ? () => onImageClick(resolvedSrc as string) : undefined}
      />
    );
  },
  p({ children }: { children?: React.ReactNode }) {
    return <p className="mb-2 last:mb-0 text-[#EFECE7]">{children}</p>;
  },
  code({ children, className }: { children?: React.ReactNode; className?: string }) {
    const isBlock = className?.startsWith('language-');
    if (isBlock) {
      return (
        <pre className="bg-[#121212] border border-[#2E2E2E] px-3 py-2 overflow-x-auto text-xs font-mono text-[#EFECE7] mb-2">
          <code>{children}</code>
        </pre>
      );
    }
    return (
      <code className="bg-[#121212] border border-[#2E2E2E] px-1 py-0.5 text-xs font-mono text-[#EFECE7]">
        {children}
      </code>
    );
  },
  u({ children }: { children?: React.ReactNode }) {
    return <u className="underline">{children}</u>;
  },
  span({ children, ...rest }: React.HTMLAttributes<HTMLSpanElement>) {
    // A mention chip (applyMentionColors): the colour is re-checked here, since
    // anyone can type the same attribute into a reply.
    const color = (rest as Record<string, string | undefined>)['data-mention-color'];
    if (color && HEX_COLOR.test(color)) {
      return (
        <span
          style={{ color, backgroundColor: `${color}28`, padding: '1px 5px', borderRadius: 3, fontWeight: 500 }}
        >
          {children}
        </span>
      );
    }
    return <span>{children}</span>;
  },
  a({ href, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
    // WIKI-03: a `data-wikilink` attribute marks an anchor produced by the
    // remarkWikilink transformer. Render it as an in-app link instead of an
    // external link. Non-wikilink anchors fall through to the existing
    // external-link rendering (unchanged — LM5 back-compat).
    const props = rest as Record<string, string | undefined>;
    const wikiTarget = props['data-wikilink'] as string | undefined;
    if (wikiTarget !== undefined) {
      const resolved = props['data-resolved'] as string | undefined;

      if (resolved === 'resolved') {
        const path = props['data-path'] as string | undefined;
        return (
          <a
            href="#"
            className="text-[#EFECE7] underline hover:text-[#A39C8F] transition-colors cursor-pointer"
            onClick={(e) => {
              e.preventDefault();
              if (path) wikilink?.onNavigate?.(path);
            }}
          >
            {children}
          </a>
        );
      }

      if (resolved === 'ambiguous') {
        const paths = ((props['data-paths'] as string | undefined) ?? '')
          .split(',')
          .filter(Boolean);
        return (
          <a
            href="#"
            className="text-[#EFECE7] underline decoration-dotted hover:text-[#A39C8F] transition-colors cursor-pointer"
            title={`Multiple notes named "${wikiTarget}"`}
            onClick={(e) => {
              e.preventDefault();
              wikilink?.onAmbiguous?.(wikiTarget, paths);
            }}
          >
            {children}
          </a>
        );
      }

      // Unresolved — muted/broken style, non-navigating.
      return (
        <span
          className="text-[#A39C8F] underline decoration-dashed cursor-default"
          title="Unresolved note"
        >
          {children}
        </span>
      );
    }

    // Every other link: a github.com one opens its TeamSync page when it has
    // one, or stays GitHub (plain text in the demo copy); any other host is a
    // new-tab link as before (v2.0.10 row 8, C2; components/links/GithubLink).
    return (
      <GithubLink href={href} className="text-[#EFECE7] underline hover:text-[#A39C8F] transition-colors">
        {children}
      </GithubLink>
    );
  },
  ul({ children }: { children?: React.ReactNode }) {
    // list-OUTSIDE + pl-5 (not list-inside with no padding) so NESTED lists
    // indent: list-inside + zero left-padding rendered sub-items at the parent's
    // x-position with the same marker, collapsing the hierarchy visually. Each
    // nested <ul> gets this same class, so every level adds another pl-5 step;
    // nested levels switch to a circle marker (GitHub-like) for extra contrast.
    return <ul className="list-disc list-outside pl-5 mb-2 text-[#EFECE7] space-y-0.5 marker:text-[#A39C8F] [&_ul]:mb-0 [&_ul]:mt-0.5 [&_ul]:list-[circle] [&_ol]:mb-0 [&_ol]:mt-0.5">{children}</ul>;
  },
  ol({ children }: { children?: React.ReactNode }) {
    return <ol className="list-decimal list-outside pl-5 mb-2 text-[#EFECE7] space-y-0.5 marker:text-[#A39C8F] [&_ul]:mb-0 [&_ul]:mt-0.5 [&_ul]:list-[circle] [&_ol]:mb-0 [&_ol]:mt-0.5">{children}</ol>;
  },
  blockquote({ children }: { children?: React.ReactNode }) {
    return (
      <blockquote className="border-l-2 border-[#383838] pl-3 text-[#A39C8F] italic mb-2">
        {children}
      </blockquote>
    );
  },
  h1({ children }: { children?: React.ReactNode }) {
    return <h1 className="text-2xl font-bold text-[#EFECE7] mb-3 mt-4 leading-tight">{children}</h1>;
  },
  h2({ children }: { children?: React.ReactNode }) {
    return <h2 className="text-xl font-semibold text-[#EFECE7] mb-2 mt-3 leading-tight">{children}</h2>;
  },
  h3({ children }: { children?: React.ReactNode }) {
    return <h3 className="text-lg font-semibold text-[#EFECE7] mb-2 mt-3 leading-tight">{children}</h3>;
  },
  h4({ children }: { children?: React.ReactNode }) {
    return <h4 className="text-base font-medium text-[#EFECE7] mb-1 mt-2">{children}</h4>;
  },
  h5({ children }: { children?: React.ReactNode }) {
    return <h5 className="text-sm font-medium text-[#A39C8F] mb-1 mt-2 uppercase tracking-widest">{children}</h5>;
  },
  h6({ children }: { children?: React.ReactNode }) {
    return <h6 className="text-xs font-medium text-[#A39C8F] mb-1 mt-2 uppercase tracking-widest">{children}</h6>;
  },
});

function renderMarkdown(
  content: string,
  onImageClick?: (src: string) => void,
  wikilink?: WikilinkHandlers,
) {
  // Append the hand-rolled wikilink transformer ONLY when a resolver is
  // supplied. When absent, remarkPlugins is exactly [remarkGfm, remarkBreaks]
  // as before (back-compat — LM5 / Pitfall).
  // remarkWikilink is a unified ATTACHER (opts → transformer). It MUST be
  // registered as an [attacher, options] tuple so react-markdown/unified calls
  // it with the options and installs the returned transformer. Passing
  // `remarkWikilink({ resolve })` (the transformer itself) instead makes unified
  // treat the transformer as an attacher and invoke it with the options rather
  // than the mdast tree — the real tree is never walked and `[[wikilinks]]` pass
  // through as literal text (silent breakage; the hand-built unit tests missed
  // it because they call the transformer on a tree directly).
  const remarkPlugins = wikilink?.resolve
    ? [
        remarkGfm,
        remarkBreaks,
        // Runtime value is the [attacher, options] tuple unified needs; the cast
        // only satisfies react-markdown's Pluggable typing (remarkWikilink is
        // typed over the module's local MdNode, not mdast Root).
        [remarkWikilink, { resolve: wikilink.resolve }] as unknown as typeof remarkGfm,
      ]
    : [remarkGfm, remarkBreaks];

  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema]]}
      components={mdComponents(onImageClick, wikilink)}
    >
      {content}
    </ReactMarkdown>
  );
}

/**
 * A section header that opens and closes its body: a button to assistive tech
 * and the keyboard (Enter, Space), with `aria-expanded` (row 9).
 */
function expanderToggle(expanded: boolean, controls: string, toggle: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    'aria-expanded': expanded,
    'aria-controls': controls,
    onClick: toggle,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    },
  };
}

interface CollapsibleSubSectionProps {
  heading: string;
  content: string;
  collapseAllToken: number;
  onImageClick?: (src: string) => void;
  wikilink?: WikilinkHandlers;
}

function CollapsibleSubSection({ heading, content, collapseAllToken, onImageClick, wikilink }: CollapsibleSubSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const contentId = useId();
  const [lastCollapseToken, setLastCollapseToken] = useState(collapseAllToken);

  // Collapse when the parent bumps the "collapse all" token. Done as a
  // render-phase state adjustment — React's recommended alternative to an
  // effect for resetting state in response to a changing prop — so there is no
  // post-render setState cascade (react-hooks/set-state-in-effect). It only
  // fires on a client interaction (the token starts at 0 on both SSR and the
  // first client render), so there is no hydration concern.
  if (collapseAllToken !== lastCollapseToken) {
    setLastCollapseToken(collapseAllToken);
    if (collapseAllToken > 0) setIsExpanded(false);
  }

  return (
    <div className="border border-[#2E2E2E] bg-[#1C1C1C] mb-2 hover:border-[#383838] transition-colors">
      <div
        className="px-3 py-2 cursor-pointer select-none flex items-center gap-2"
        {...expanderToggle(isExpanded, contentId, () => setIsExpanded((prev) => !prev))}
      >
        <span className="flex-1 text-sm font-medium text-[#EFECE7] leading-tight min-w-0">
          {heading}
        </span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`text-[#A39C8F] transition-transform duration-250 flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`}
        >
          <path d="M2 4l4 4 4-4" />
        </svg>
      </div>
      {/* B3, row 9: the height, then the fade (closing: the fade, then the height), 200 ms. */}
      <Collapse open={isExpanded} id={contentId}>
          {content && (
            <div className="border-t border-[#2E2E2E] px-3 py-3">
              {renderMarkdown(content, onImageClick, wikilink)}
            </div>
          )}
      </Collapse>
    </div>
  );
}

interface CollapsibleSectionProps {
  heading: string;
  content: string;
  collapseAllToken: number;
  onImageClick?: (src: string) => void;
  wikilink?: WikilinkHandlers;
}

function CollapsibleSection({ heading, content, collapseAllToken, onImageClick, wikilink }: CollapsibleSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const contentId = useId();
  const [lastCollapseToken, setLastCollapseToken] = useState(collapseAllToken);

  // Collapse when the parent bumps the "collapse all" token. Done as a
  // render-phase state adjustment — React's recommended alternative to an
  // effect for resetting state in response to a changing prop — so there is no
  // post-render setState cascade (react-hooks/set-state-in-effect). It only
  // fires on a client interaction (the token starts at 0 on both SSR and the
  // first client render), so there is no hydration concern.
  if (collapseAllToken !== lastCollapseToken) {
    setLastCollapseToken(collapseAllToken);
    if (collapseAllToken > 0) setIsExpanded(false);
  }

  const subSections = splitSubSections(content);
  const hasSubSections = subSections.some((s) => s.heading !== null);

  return (
    <div className="border border-[#2E2E2E] bg-[#232323] mb-3 hover:border-[#383838] transition-colors">
      {/* Header — clicking expands/collapses, same pattern as ThreadCard */}
      <div
        className="px-4 py-3 cursor-pointer select-none flex items-center gap-3"
        {...expanderToggle(isExpanded, contentId, () => setIsExpanded((prev) => !prev))}
      >
        {/* Heading — grows to fill available space */}
        <span className="flex-1 text-base font-semibold text-[#EFECE7] leading-tight min-w-0">
          {heading}
        </span>

        {/* Right group: chevron */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`text-[#A39C8F] transition-transform duration-250 ${isExpanded ? 'rotate-180' : ''}`}
          >
            <path d="M2 4l4 4 4-4" />
          </svg>
        </div>
      </div>

      {/* Content — B3, row 9: the height, then the fade (closing: the fade,
          then the height), 200 ms in all, as ThreadCard. */}
      <Collapse open={isExpanded} id={contentId}>
          <div className="border-t border-[#2E2E2E] px-4 py-4">
            {hasSubSections ? (
              <>
                {subSections.map((sub, i) =>
                  sub.heading === null ? (
                    sub.content ? (
                      <div key={i} className="mb-3">
                        {renderMarkdown(sub.content, onImageClick, wikilink)}
                      </div>
                    ) : null
                  ) : (
                    <CollapsibleSubSection
                      key={i}
                      heading={sub.heading}
                      content={sub.content}
                      collapseAllToken={collapseAllToken}
                      onImageClick={onImageClick}
                      wikilink={wikilink}
                    />
                  )
                )}
              </>
            ) : (
              content && renderMarkdown(content, onImageClick, wikilink)
            )}
          </div>
      </Collapse>
    </div>
  );
}

interface CollapsibleBodyProps {
  sections: { heading: string | null; content: string }[];
  onImageClick?: (src: string) => void;
  wikilink?: WikilinkHandlers;
}

function CollapsibleBody({ sections, onImageClick, wikilink }: CollapsibleBodyProps) {
  const [collapseAllToken, setCollapseAllToken] = useState(0);
  const hasCollapsible = sections.some((s) => s.heading !== null);

  return (
    <div className="text-sm text-[#EFECE7] leading-relaxed">
      {hasCollapsible && (
        <div className="flex justify-end mb-2">
          <button
            type="button"
            onClick={() => setCollapseAllToken((n) => n + 1)}
            className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors"
          >
            Collapse All
          </button>
        </div>
      )}
      {sections.map((section, i) =>
        section.heading === null ? (
          section.content ? (
            <div key={i} className="mb-2">
              {renderMarkdown(section.content, onImageClick, wikilink)}
            </div>
          ) : null
        ) : (
          <CollapsibleSection
            key={i}
            heading={section.heading}
            content={section.content}
            collapseAllToken={collapseAllToken}
            onImageClick={onImageClick}
            wikilink={wikilink}
          />
        )
      )}
    </div>
  );
}

/**
 * Lightweight renderer for description fields.
 * Supports bold, italic, underline, and newlines only — no headings, lists, or code blocks.
 */
export function DescriptionRenderer({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          // Wrap in a span instead of a block element so callers control layout
          p({ children }) { return <span className="block">{children}</span>; },
          // Allow inline formatting
          strong({ children }) { return <strong className="font-semibold">{children}</strong>; },
          em({ children }) { return <em className="italic">{children}</em>; },
          u({ children }) { return <u className="underline">{children}</u>; },
          // Strip block-level elements — render only their text content
          h1({ children }) { return <span>{children}</span>; },
          h2({ children }) { return <span>{children}</span>; },
          h3({ children }) { return <span>{children}</span>; },
          h4({ children }) { return <span>{children}</span>; },
          h5({ children }) { return <span>{children}</span>; },
          h6({ children }) { return <span>{children}</span>; },
          ul({ children }) { return <span>{children}</span>; },
          ol({ children }) { return <span>{children}</span>; },
          li({ children }) { return <span>{children} </span>; },
          blockquote({ children }) { return <span>{children}</span>; },
          code({ children }) { return <span>{children}</span>; },
          pre({ children }) { return <span>{children}</span>; },
          img() { return null; },
          a({ children }) { return <span>{children}</span>; },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/**
 * Renders GitHub-Flavored Markdown with XSS sanitization.
 * Resolves attachment:<file_id> image src values to /api/files/<file_id> URLs.
 * When collapsible=true, splits the body by ## headings and renders each as a collapsible section.
 */
export function MarkdownRenderer({ body, onImageClick, mentionAccounts, collapsible, resolveWikilink, onWikilinkNavigate }: MarkdownRendererProps) {
  // Disambiguation picker state (WIKI-03 / Pitfall 3): the ambiguous anchor
  // carries its candidate list inline, so a selection navigates directly —
  // no re-resolve. State lives here so it survives across section re-renders.
  const [picker, setPicker] = useState<{ target: string; paths: string[] } | null>(null);

  // Assemble the wikilink handler bundle ONLY when a resolver is supplied.
  // When undefined, the renderer paths receive `undefined` → wikilink rendering
  // is fully OFF (back-compat — LM5).
  const wikilink: WikilinkHandlers | undefined = resolveWikilink
    ? {
        resolve: resolveWikilink,
        onNavigate: onWikilinkNavigate,
        onAmbiguous: (target, paths) => setPicker({ target, paths }),
      }
    : undefined;

  // Pre-resolve attachment: URLs before sanitization to avoid protocol stripping
  // Only a real GridFS file id (24 hex) is resolved; see safeImageSrc.
  let resolvedBody = body.replace(/\(attachment:([0-9a-fA-F]{24})\)/g, '(/api/files/$1)');
  // Colorize @mention tokens when account data is available
  if (mentionAccounts && mentionAccounts.length > 0) {
    resolvedBody = applyMentionColors(resolvedBody, mentionAccounts);
  }

  // The picker is mounted alongside whichever body variant renders.
  const pickerEl = wikilink ? (
    <DisambiguationPicker
      open={picker !== null}
      target={picker?.target ?? ''}
      paths={picker?.paths ?? []}
      onSelect={(path) => onWikilinkNavigate?.(path)}
      onClose={() => setPicker(null)}
    />
  ) : null;

  if (collapsible) {
    const sections = splitSections(resolvedBody);
    // If there's only one section with no heading, fall back to flat rendering
    if (sections.length > 1 || sections[0]?.heading !== null) {
      return (
        <>
          <CollapsibleBody sections={sections} onImageClick={onImageClick} wikilink={wikilink} />
          {pickerEl}
        </>
      );
    }
  }

  return (
    <div className="text-sm text-[#EFECE7] leading-relaxed">
      {renderMarkdown(resolvedBody, onImageClick, wikilink)}
      {pickerEl}
    </div>
  );
}
