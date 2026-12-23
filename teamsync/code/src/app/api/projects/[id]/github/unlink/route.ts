import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import Project from '@/models/Project';
import { canDeleteProject } from '@/lib/project-permissions';

/**
 * POST /api/projects/[id]/github/unlink
 *
 * Severs the team-sync ↔ repo association explicitly (audited via D-10).
 * Does NOT delete content from the GitHub repo — only clears the linked
 * fields on the Project doc so the project reverts to v1-mode rendering.
 *
 * D-NEW-9 + Phase 16 D-10 alignment: clears BOTH `github_repos` (to `[]`) AND
 * `classification` (to `null`) atomically. The pair forms the v2-mode signal;
 * both must return to their sentinel state on unlink so the v1/v2 detector
 * (`!project.github_repos.length`) consistently reports v1.
 *
 * Audit: `repo_unlink` (D-NEW-7 — no try/catch wrapper around recordAudit).
 * Authorization: the project's creator OR role==='host'. Repo continues to exist on
 * GitHub untouched.
 *
 * Spec: see Plan 10-04 T5 acceptance criteria.
 */
export const POST = withAuth(async (_req, context, user) => {
  const { id } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }
  await connectDB();

  const project = await Project.findById(id);
  if (!project) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  // The project's creator or a host (Phase 10 plan 10-04: "Authorize (creator
  // OR host)"). It used to check contributor-or-host: projects start with no
  // contributors, so a non-host creator got 403, while anyone who claimed a
  // section (which adds them as a contributor) could unlink.
  if (!canDeleteProject(user as unknown as { _id: unknown; role?: string }, project.created_by)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  if (!project.github_repos || project.github_repos.length === 0) {
    return NextResponse.json({ error: 'not_linked' }, { status: 400 });
  }

  // Capture owner+name for the audit row BEFORE the field is cleared.
  const cleared = project.github_repos[0];
  const owner = cleared.owner;
  const name = cleared.name;

  // D-NEW-9 + Phase 16 D-10: clear BOTH fields atomically. Reverts the project
  // to v1-mode.
  await Project.updateOne(
    { _id: id },
    { $set: { github_repos: [], classification: null } },
  );

  // D-NEW-7: recordAudit never throws; no try/catch wrapper.
  await recordAudit({
    account_id: (user as unknown as { _id: mongoose.Types.ObjectId })._id,
    action: 'repo_unlink',
    repo: { owner, name },
    success: true,
  });

  const updatedProject = await Project.findById(id).lean();
  return NextResponse.json({ project: updatedProject }, { status: 200 });
});
