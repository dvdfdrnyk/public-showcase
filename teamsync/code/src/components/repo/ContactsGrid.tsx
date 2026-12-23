'use client';

/**
 * ContactsGrid — outreach profile Contacts section renderer (CONTEXT D-06 + D-08).
 *
 * Renders a CSS-grid of contact cards. Each card is derived from a single
 * `.md` file in `contacts/` with YAML frontmatter (`name`, `email`, `phone`,
 * `org`, `last_contacted`, `avatar?`). Body below frontmatter renders as the
 * card's notes via the existing MarkdownRenderer (PATTERNS §22).
 *
 * Visual styling is intentionally minimal per D-07 — borders, padding, and
 * default Tailwind utilities matching the v1 aesthetic. The Claude Design
 * audit wave (future `/gsd:ui-phase 11`) refines visuals.
 *
 * Frontmatter validation:
 *   - Missing required `name` → card falls back to "raw markdown" render of
 *     the body only (per D-08). Server-side telemetry (Plan 11-03 T1, MED-5)
 *     emits the `frontmatter_missing` AuditLog deviation; this component
 *     does NOT duplicate that audit emission.
 */

import { useEffect, useState } from 'react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { parseFrontmatter } from '@/lib/github/profile-schemas';

interface ContactFrontmatter {
  name?: string;
  email?: string;
  phone?: string;
  org?: string;
  last_contacted?: string;
  avatar?: string;
}

interface ContactsGridProps {
  project_id: string;
  /** Tree paths like 'contacts/jane.md' — passed through from /structure response. */
  contact_paths: string[];
}

interface LoadedContact {
  path: string;
  frontmatter: ContactFrontmatter;
  body: string;
  /** True when required `name` field is missing — caller renders raw fallback. */
  raw_fallback: boolean;
}

interface ContactsGridState {
  loading: boolean;
  contacts: LoadedContact[];
  /** Soft errors per path — fetch failures are logged then skipped silently. */
  errored_paths: string[];
}

async function fetchContact(
  project_id: string,
  path: string,
): Promise<LoadedContact | null> {
  try {
    const res = await fetch(
      `/api/projects/${project_id}/repo/file?path=${encodeURIComponent(path)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: string };
    if (typeof data.content !== 'string') return null;
    const { frontmatter, body } = parseFrontmatter(data.content);
    const fm = frontmatter as ContactFrontmatter;
    const raw_fallback = typeof fm.name !== 'string' || fm.name.length === 0;
    return { path, frontmatter: fm, body, raw_fallback };
  } catch {
    return null;
  }
}

export function ContactsGrid({ project_id, contact_paths }: ContactsGridProps) {
  const [state, setState] = useState<ContactsGridState>({
    loading: true,
    contacts: [],
    errored_paths: [],
  });

  useEffect(() => {
    let cancelled = false;
    if (contact_paths.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resolve contacts from paths on mount/prop change (async data load); genuine effect
      setState({ loading: false, contacts: [], errored_paths: [] });
      return () => {
        cancelled = true;
      };
    }
    setState({ loading: true, contacts: [], errored_paths: [] });
    (async () => {
      const results = await Promise.all(
        contact_paths.map((p) => fetchContact(project_id, p)),
      );
      if (cancelled) return;
      const contacts: LoadedContact[] = [];
      const errored: string[] = [];
      results.forEach((r, i) => {
        if (r === null) errored.push(contact_paths[i]);
        else contacts.push(r);
      });
      setState({ loading: false, contacts, errored_paths: errored });
    })();
    return () => {
      cancelled = true;
    };
  }, [project_id, contact_paths]);

  if (contact_paths.length === 0) {
    return (
      <p className="text-[#A39C8F] text-sm">
        No contacts yet. Add markdown files to the contacts/ folder.
      </p>
    );
  }

  if (state.loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {contact_paths.map((p) => (
          <div
            key={p}
            className="animate-pulse bg-[#2E2E2E] h-32 rounded"
            data-testid="contact-skeleton"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {state.contacts.map((c) => (
        <ContactCard key={c.path} contact={c} />
      ))}
    </div>
  );
}

function ContactCard({ contact }: { contact: LoadedContact }) {
  const { frontmatter, body, raw_fallback, path } = contact;

  if (raw_fallback) {
    // Required `name` missing → render body only (D-08 fallback mode).
    return (
      <div
        style={{
          border: '1px solid #2E2E2E',
          backgroundColor: '#1C1C1C',
          padding: 16,
          borderRadius: 4,
        }}
      >
        <p style={{ color: '#A39C8F', fontSize: 11, lineHeight: '16px', marginBottom: 8 }}>{path}</p>
        <MarkdownRenderer body={body} />
      </div>
    );
  }

  return (
    <div
      style={{
        border: '1px solid #2E2E2E',
        backgroundColor: '#1C1C1C',
        padding: 16,
        borderRadius: 4,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {frontmatter.avatar && (
          <img
            src={frontmatter.avatar}
            alt={frontmatter.name ?? ''}
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              objectFit: 'cover',
              border: '1px solid #2E2E2E',
            }}
          />
        )}
        <h3
          style={{
            color: '#EFECE7',
            fontSize: 15,
            fontWeight: 600,
            margin: 0,
            lineHeight: '18px',
          }}
        >
          {frontmatter.name}
        </h3>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          color: '#A39C8F',
          fontSize: 12, lineHeight: '16px',
        }}
      >
        {frontmatter.email && <span>{frontmatter.email}</span>}
        {frontmatter.phone && <span>{frontmatter.phone}</span>}
        {frontmatter.org && <span>{frontmatter.org}</span>}
        {frontmatter.last_contacted && (
          <span style={{ fontSize: 11, lineHeight: '16px' }}>
            Last contacted: {frontmatter.last_contacted}
          </span>
        )}
      </div>
      {body.trim() && (
        <div style={{ borderTop: '1px solid #2E2E2E', paddingTop: 8 }}>
          <MarkdownRenderer body={body} />
        </div>
      )}
    </div>
  );
}
