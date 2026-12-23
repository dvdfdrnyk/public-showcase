'use client';

import Link from 'next/link';
import { useIsDemo } from '@/components/demo/demo-client';
import { DemoLinkRepo, DemoUnlinkRepo } from '@/components/demo/DemoRepoLink';

/**
 * GitHubBackedBadge — small inline badge that surfaces a project's v1/v2 storage
 * state in the projects list and on the project detail page.
 *
 * Locked decisions:
 *   - D-06: v1 + v2 projects are MIXED in the same projects list. The badge is
 *     the per-card signal — there is no separate list view.
 *   - D-15: No bulk migrate, no auto-prompt. Un-migrated v1 projects show a
 *     muted "MongoDB (v1)" badge; migrated v2 projects show a green
 *     "GitHub-backed" badge. The "Migrate to GitHub" CTA is rendered only on
 *     the detail page (via `showMigrateCta={true}`), never on cards — cards are
 *     too small for the CTA and surface area is preserved for sparkline/etc.
 *   - D-NEW-9 (round-2) + Phase 16 D-10: when `project.classification` is set,
 *     the v2 badge tooltip surfaces the classification value ("GitHub:
 *     owner/name (coding)"). The field is now a free-form string per D-10;
 *     this badge displays whatever value is stored. Phase 16 renamed the
 *     underlying field from the Phase 10 enum-bound predecessor.
 *
 * The "Migrate to GitHub" link uses `data-action="migrate-repo"` so that the
 * parent ProjectDetailClient can hook the click via event delegation and open
 * the MigrateRepoWizard — keeps this component presentational and avoids a
 * cross-component callback prop.
 */

interface Props {
  project: {
    _id: string;
    github_repos?: Array<{ owner: string; name: string; default_branch: string }>;
    classification?: string | null;
  };
  size?: 'sm' | 'md';
  /** When true and project is v1-mode, renders an adjacent "Migrate to GitHub" CTA link. */
  showMigrateCta?: boolean;
  /** Demo copy: whether this viewer may unlink the repo (the project's creator or a host). */
  canUnlink?: boolean;
}

export default function GitHubBackedBadge({
  project,
  size = 'sm',
  showMigrateCta = false,
  canUnlink = false,
}: Props) {
  const demo = useIsDemo();
  const isV2 = (project.github_repos?.length ?? 0) >= 1;
  const repo = project.github_repos?.[0];
  const fontSize = size === 'sm' ? '0.625rem' : '0.75rem';
  // A fixed px line height for each size (10/14, 12/16), as for all app text.
  const lineHeight = size === 'sm' ? '14px' : '16px';
  // The pill rule (row 7) sizes a badge as the trimmed capitals plus the
  // padding around them, which comes to one line plus btn-pad-0.5 twice only
  // up to rounding, and the capitals' height changes when the fonts swap in.
  // h-(--btn-h) pins the box to exactly that, so it never moves on load.

  if (isV2 && repo) {
    const classificationSuffix = project.classification ? ` (${project.classification})` : '';
    const badge = (
      <span
        className="inline-flex items-center gap-1 btn-trim btn-pad-0.5 h-(--btn-h) uppercase tracking-[0.15em] whitespace-nowrap"
        style={{
          backgroundColor: '#10B98122',
          color: '#10B981',
          fontSize,
          lineHeight,
        }}
        title={`GitHub: ${repo.owner}/${repo.name}${classificationSuffix}`}
        data-testid="github-backed-badge-v2"
      >
        <span>GitHub-backed</span>
      </span>
    );
    if (demo && showMigrateCta && canUnlink) {
      return (
        <span className="inline-flex items-center gap-2">
          {badge}
          <DemoUnlinkRepo projectId={project._id} />
        </span>
      );
    }
    return badge;
  }

  // The demo copy: no MongoDB badge and no Migrate wizard; the project page
  // offers a curated repo to link instead.
  if (demo) return showMigrateCta ? <DemoLinkRepo projectId={project._id} /> : null;

  // v1-mode below.
  const mongoBadge = (
    <span
      className="inline-flex items-center gap-1 btn-trim btn-pad-0.5 h-(--btn-h) uppercase tracking-[0.15em] whitespace-nowrap"
      style={{
        backgroundColor: '#A39C8F22',
        color: '#A39C8F',
        fontSize,
        lineHeight,
      }}
      title="This project's data lives in MongoDB. Migrate to a GitHub repo to enable v2 features."
      data-testid="github-backed-badge-v1"
    >
      <span>MongoDB (v1)</span>
    </span>
  );

  if (!showMigrateCta) {
    return mongoBadge;
  }

  return (
    <span className="inline-flex items-center gap-2">
      {mongoBadge}
      <Link
        href="#migrate"
        className="text-xs underline hover:opacity-80 transition-opacity"
        style={{ color: '#EFECE7', fontSize, lineHeight }}
        data-action="migrate-repo"
        data-testid="migrate-repo-cta"
      >
        Migrate to GitHub
      </Link>
    </span>
  );
}
