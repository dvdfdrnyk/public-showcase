/**
 * GET /api/machine/projects/:id — machine-facing project detail (SR-06,
 * SR-11). Dormant until the `withAuth` machine branch ships (plan 21-07).
 *
 * Same SR-11 field list + SR-10 member-gating as `GET /api/machine/projects`
 * (see that route's header comment) — this is the single-project detail
 * variant. Accepts the raw ObjectId only (mirrors the project-scoped inbox
 * routes' `Project.findById`, NOT the slug-or-id resolution the human
 * `/api/projects/[id]` route uses — kept intentionally narrow/predictable for
 * a machine caller).
 */
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { projectMachineAccount } from '@/lib/machine-projection';
import { fenceUntrusted } from '@/lib/machine-content';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';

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

export const GET = withAuth(async (_req, context, _user) => {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  await connectDB();
  const project = await Project.findById(id, PROJECT_FIELDS)
    .populate('active_workers', MEMBER_SELECT)
    .populate('contributors', MEMBER_SELECT)
    .lean();
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ project: projectMembers(project) });
});
