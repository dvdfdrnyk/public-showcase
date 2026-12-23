/**
 * GET /api/machine/projects — machine-facing project list (SR-06, SR-11).
 * Dormant until the `withAuth` machine branch ships (plan 21-07).
 *
 * SR-11 field list: title, slug, description, status, tracking_mode, tags,
 * created_at, updated_at, plus `active_workers`/`contributors` — each member
 * individually re-projected through `projectMachineAccount` (SR-10 opt-in PII
 * gate) so an embedded member's `email`/`github_login` follows the SAME
 * per-account consent rule as the roster route. Deliberately excludes:
 * `github_repos` (repo identity, no credentials live there but it is
 * workspace-internal plumbing beyond the documented minimum), `todos` /
 * `section_claims` (workspace-internal), and any host-only annotation. No
 * route here ever queries `Account`/`Project` with a raw or negative
 * projection (G-06).
 */
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { projectMachineAccount } from '@/lib/machine-projection';
import { fenceUntrusted } from '@/lib/machine-content';
import Project from '@/models/Project';
import { NextResponse } from 'next/server';

/** Positive projection — active_workers/contributors are ObjectId refs here;
 * `.populate()` below re-selects each ref through its OWN positive field
 * list before this route ever sees a member document. */
const PROJECT_FIELDS = {
  title: 1,
  slug: 1,
  description: 1,
  status: 1,
  tracking_mode: 1,
  tags: 1,
  active_workers: 1,
  contributors: 1,
  created_at: 1,
  updated_at: 1,
} as const;

/** Same positive field list `getMachineRoster` reads (machine-projection.ts),
 * minus `role`/`working_on_today` (not relevant on an embedded member row). */
// No avatar_url: SR-11 leaves avatar URLs out of machine responses.
const MEMBER_SELECT = 'name status tag_color email github_login machine_access_opt_in';

interface GatableMember {
  email?: string | null;
  github_login?: string | null;
  machine_access_opt_in?: boolean;
}

function projectMembers<T extends { active_workers?: GatableMember[]; contributors?: GatableMember[] }>(
  doc: T,
) {
  const { active_workers, contributors, title, description, ...rest } = doc as T & {
    title?: string;
    description?: string;
  };
  return {
    ...rest,
    // Human-authored, so fenced as untrusted data for machine callers (SR-08).
    title: fenceUntrusted(title ?? ''),
    description: fenceUntrusted(description ?? ''),
    active_workers: (active_workers ?? []).map((m) => projectMachineAccount(m)),
    contributors: (contributors ?? []).map((m) => projectMachineAccount(m)),
  };
}

export const GET = withAuth(async (_req, _context, _user) => {
  await connectDB();
  const projects = await Project.find({}, PROJECT_FIELDS)
    .populate('active_workers', MEMBER_SELECT)
    .populate('contributors', MEMBER_SELECT)
    .lean();
  return NextResponse.json({ projects: projects.map((p) => projectMembers(p)) });
});
