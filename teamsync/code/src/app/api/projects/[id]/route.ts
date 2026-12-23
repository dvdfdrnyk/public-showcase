import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { isDemoMode } from '@/lib/demo';
import { demoBlockedResponse } from '@/lib/demo-blocked';
import { deleteUnreferencedFiles } from '@/lib/file-access';
import { resolveProjectByIdOrSlug } from '@/lib/projects';
import { canDeleteProject } from '@/lib/project-permissions';
import { readProjectInput } from '@/lib/project-input';
import Notification from '@/models/Notification';
import Project from '@/models/Project';
import Update from '@/models/Update';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';

export const GET = withAuth(async (_req, context, _user) => {
  const { id } = await context.params;
  await connectDB();
  // v2.0.4: accept BOTH the slug and the raw _id so a direct /api hit mirrors
  // the page route's slug-or-id resolution.
  const project = await resolveProjectByIdOrSlug(id);
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ project });
});

/** Scalar fields the edit form re-sends that are kept as they are when unchanged. */
const KEPT_WHEN_UNCHANGED = [
  'title',
  'description',
  'project_body',
  'changelog_label',
  'changelog_cadence_days',
  'tracking_mode',
  'changelog_mode',
  'status',
] as const;

export const PATCH = withAuth(async (req, context, _user) => {
  const { id } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  await connectDB();

  // Collaborative by design: any member may edit any project's details. Only
  // the fields the project form edits (plus status for archive/restore) are
  // accepted (lib/project-input.ts); server-managed fields such as
  // active_workers, contributors, created_by and github_repos are set only by
  // the server paths that own them, and anything else in the body is ignored.
  // Malformed JSON is a bad request: readProjectInput refuses a non-object.
  let body = (await req.json().catch(() => undefined)) as unknown;
  // The edit form sends every field back on every save. A value equal to the
  // stored one is left out (neither checked nor written), so a title, label or
  // body saved before today's limits never blocks saving another field. And the
  // project's paths already stored are kept without the location rules
  // (lib/tracked-paths.ts).
  let storedPaths: Set<string> | undefined;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const sent = body as Record<string, unknown>;
    const unchangedCandidates = KEPT_WHEN_UNCHANGED.filter((name) => name in sent);
    const wantsPaths = Array.isArray(sent.paths);
    if (unchangedCandidates.length > 0 || wantsPaths) {
      const projection = Object.fromEntries([...unchangedCandidates, ...(wantsPaths ? ['paths'] : [])].map((n) => [n, 1]));
      const current = await Project.findById(id, projection).lean<Record<string, unknown> & { paths?: Array<{ path?: unknown }> }>();
      if (current) {
        const rest = { ...sent };
        for (const name of unchangedCandidates) if (rest[name] === current[name]) delete rest[name];
        body = rest;
        if (wantsPaths) {
          storedPaths = new Set(
            (current.paths ?? []).map((p) => p.path).filter((p): p is string => typeof p === 'string'),
          );
        }
      }
    }
  }
  const input = readProjectInput(body, 'update', { storedPaths });
  if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400 });

  const project =
    Object.keys(input.fields).length === 0
      ? await Project.findById(id).lean()
      : await Project.findByIdAndUpdate(id, { $set: input.fields }, { returnDocument: 'after' }).lean();
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ project });
});

// HARD delete, by the project's creator or a host only (everyone else gets
// 403; lib/project-permissions.ts). Archiving is a separate action
// (PATCH {status:'archived'}, see DeleteProjectModal mode="archive"); DELETE now actually deletes the
// project doc and cascades its threads/notifications. Cascade steps run
// best-effort AFTER the project doc is gone: a cascade failure is logged and
// counted in `_cascade.errors` but never 500s the request (the same
// tolerance as the `_notif` count on thread and reply creation). Intentionally NOT cascaded:
// AuditLog rows (historical record) and repo-keyed caches (RepoCache /
// InboxCache TTL out on their own).
export const DELETE = withAuth(async (_req, context, user) => {
  const { id } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  await connectDB();
  const existing = await Project.findById(id, { created_by: 1, demo_sample: 1 }).lean<{
    created_by?: unknown;
    demo_sample?: boolean;
  }>();
  if (!existing) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  // Demo copy: the sample projects stay (spec decision 6); archive them instead.
  if (isDemoMode() && existing.demo_sample) return demoBlockedResponse('sampleDelete');
  if (!canDeleteProject(user, existing.created_by)) {
    return NextResponse.json({ error: 'Only the person who created this project, or a team admin, can delete it.' }, { status: 403 });
  }
  const project = await Project.findByIdAndDelete(id).lean();
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

  let cascadeErrors = 0;
  const projectId = new mongoose.Types.ObjectId(id as string);

  // 1. GridFS attachments on thread replies: collect the file IDs before the
  //    Update docs are removed. The files themselves go in step 3.
  let fileIds: string[] = [];
  try {
    const threads = await Update.find(
      { project_id: projectId },
      { 'replies.attachments.file_id': 1 },
    ).lean();
    fileIds = threads.flatMap(
      (t: { replies?: { attachments?: { file_id?: string }[] }[] }) =>
        (t.replies ?? []).flatMap((r) =>
          (r.attachments ?? [])
            .map((a) => a.file_id)
            .filter((fid): fid is string => Boolean(fid)),
        ),
    );
  } catch (e) {
    console.error(`Cascade error (attachments, project ${id}):`, e);
    cascadeErrors++;
  }

  // 2. Threads (Update docs — replies are embedded, so this removes them too).
  try {
    await Update.deleteMany({ project_id: projectId });
  } catch (e) {
    console.error(`Cascade error (updates, project ${id}):`, e);
    cascadeErrors++;
  }

  // 3. The attachment files, except any that a reply elsewhere or a profile
  //    picture still uses. After step 2 so this project's own replies don't
  //    count; if step 2 failed, those replies still reference the files and
  //    they are kept.
  try {
    await deleteUnreferencedFiles(fileIds);
  } catch (e) {
    console.error(`Cascade error (attachment files, project ${id}):`, e);
    cascadeErrors++;
  }

  // 4. Project-scoped notifications.
  try {
    await Notification.deleteMany({ project_id: projectId });
  } catch (e) {
    console.error(`Cascade error (notifications, project ${id}):`, e);
    cascadeErrors++;
  }

  return NextResponse.json({ project, _cascade: { errors: cascadeErrors } });
});
