'use client';

/**
 * InteractionsTimeline — outreach profile Interactions section renderer
 * (CONTEXT D-06 + D-08; PATTERNS §12).
 *
 * Renders a vertical chronological timeline of interaction `.md` files.
 * Frontmatter (`date`, `contact_ref`, `kind`) drives each card's header;
 * body renders below via the existing MarkdownRenderer (PATTERNS §22).
 *
 * Sort: `frontmatter.date` DESC (most recent first), per D-06.
 *
 * Files with missing required frontmatter (`date` or `contact_ref`) fall back
 * to a raw-markdown render and sort to the end. Server-side telemetry
 * (Plan 11-03 T1, MED-5) emits `frontmatter_missing` audits — the client
 * does not duplicate the emission.
 *
 * Kind-badge colors use inline `style={{}}` per PATTERNS Convention #8
 * (Tailwind v4 inline runtime CSS for dynamic values).
 */

import { useEffect, useState } from 'react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { parseFrontmatter } from '@/lib/github/profile-schemas';

type InteractionKind = 'call' | 'email' | 'meeting' | 'note';

interface InteractionFrontmatter {
  date?: string;
  contact_ref?: string;
  kind?: InteractionKind;
}

interface InteractionsTimelineProps {
  project_id: string;
  interaction_paths: string[];
}

interface LoadedInteraction {
  path: string;
  frontmatter: InteractionFrontmatter;
  body: string;
  raw_fallback: boolean;
}

const KIND_COLORS: Record<InteractionKind, string> = {
  call: '#5B9BD5',
  email: '#70AD47',
  meeting: '#A569BD',
  note: '#A39C8F',
};

async function fetchInteraction(
  project_id: string,
  path: string,
): Promise<LoadedInteraction | null> {
  try {
    const res = await fetch(
      `/api/projects/${project_id}/repo/file?path=${encodeURIComponent(path)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: string };
    if (typeof data.content !== 'string') return null;
    const { frontmatter, body } = parseFrontmatter(data.content);
    const fm = frontmatter as InteractionFrontmatter;
    const raw_fallback =
      typeof fm.date !== 'string' || typeof fm.contact_ref !== 'string';
    return { path, frontmatter: fm, body, raw_fallback };
  } catch {
    return null;
  }
}

function sortByDateDesc(a: LoadedInteraction, b: LoadedInteraction): number {
  // Fallback entries (no date) sort to the bottom.
  if (a.raw_fallback && !b.raw_fallback) return 1;
  if (!a.raw_fallback && b.raw_fallback) return -1;
  if (a.raw_fallback && b.raw_fallback) return 0;
  // DESC: b - a (string comparator on ISO dates works for YYYY-MM-DD style).
  return (b.frontmatter.date ?? '').localeCompare(a.frontmatter.date ?? '');
}

export function InteractionsTimeline({
  project_id,
  interaction_paths,
}: InteractionsTimelineProps) {
  const [loading, setLoading] = useState(true);
  const [interactions, setInteractions] = useState<LoadedInteraction[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (interaction_paths.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resolve interactions from paths on mount/prop change (async data load); genuine effect
      setLoading(false);
      setInteractions([]);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    setInteractions([]);
    (async () => {
      const results = await Promise.all(
        interaction_paths.map((p) => fetchInteraction(project_id, p)),
      );
      if (cancelled) return;
      const loaded = results.filter((r): r is LoadedInteraction => r !== null);
      loaded.sort(sortByDateDesc);
      setInteractions(loaded);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [project_id, interaction_paths]);

  if (interaction_paths.length === 0) {
    return (
      <p className="text-[#A39C8F] text-sm">
        No interactions yet. Add markdown files to the interactions/ folder.
      </p>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        {interaction_paths.map((p) => (
          <div
            key={p}
            className="animate-pulse bg-[#2E2E2E] h-16 rounded"
            data-testid="interaction-skeleton"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {interactions.map((interaction) => (
        <InteractionCard key={interaction.path} interaction={interaction} />
      ))}
    </div>
  );
}

function InteractionCard({ interaction }: { interaction: LoadedInteraction }) {
  const { frontmatter, body, raw_fallback, path } = interaction;

  if (raw_fallback) {
    return (
      <div className="border-l-2 border-[#2E2E2E] pl-4 py-2">
        <p style={{ color: '#A39C8F', fontSize: 11, lineHeight: '16px', marginBottom: 4 }}>{path}</p>
        <MarkdownRenderer body={body} />
      </div>
    );
  }

  const kind = frontmatter.kind ?? 'note';
  const kindColor = KIND_COLORS[kind] ?? KIND_COLORS.note;

  return (
    <div className="border-l-2 border-[#2E2E2E] pl-4 py-2">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 6,
        }}
      >
        <span style={{ color: '#EFECE7', fontSize: 13, lineHeight: '18px', fontWeight: 500 }}>
          {frontmatter.date}
        </span>
        <span
          style={{
            color: kindColor,
            backgroundColor: kindColor + '28',
            padding: '1px 6px',
            borderRadius: 3,
            fontSize: 11, lineHeight: '16px',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          }}
        >
          {kind}
        </span>
        <span style={{ color: '#A39C8F', fontSize: 12, lineHeight: '16px' }}>
          {frontmatter.contact_ref}
        </span>
      </div>
      {body.trim() && <MarkdownRenderer body={body} />}
    </div>
  );
}
