import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { getActivitySortedProjects } from '@/lib/projects';
import { computeTodoCompletion } from '@/lib/completion';
import Project from '@/models/Project';
import { readProjectInput, escapeRegex } from '@/lib/project-input';
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { COUNT, TEXT, isUrlSegment } from '@/lib/limits';

/** Result cap for one projects list. */
const MAX_PROJECTS_LISTED = 500;
const STATUSES: readonly string[] = ['active', 'paused', 'archived'];
const TRACKING_MODES: readonly string[] = ['auto', 'manual', 'hybrid'];

export const GET = withAuth(async (req, _context, _user) => {
  await connectDB();
  const { searchParams } = new URL(req.url);
  const search = searchParams.get('search');
  // Bounded filter: at most COUNT.tagsPerProject tags, each a tag slug by the
  // URL allowlist's rule (lib/limits.ts), which refused anything else already.
  const tags = searchParams.getAll('tags').slice(0, COUNT.tagsPerProject).filter((t) => isUrlSegment('tagSlug', t));
  const trackingMode = searchParams.get('tracking_mode');
  const status = searchParams.get('status');
  const contributedBy = searchParams.get('contributed_by');

  // Enum filters: a value outside the enum is a bad request, not an empty list.
  if (status !== null && !STATUSES.includes(status)) {
    return NextResponse.json({ error: 'status must be active, paused or archived' }, { status: 400 });
  }
  if (trackingMode !== null && !TRACKING_MODES.includes(trackingMode)) {
    return NextResponse.json({ error: 'tracking_mode must be auto, manual or hybrid' }, { status: 400 });
  }

  const filter: Record<string, unknown> = {};
  filter.status = status ?? 'active';
  // The search box is matched literally: regex metacharacters are escaped, so
  // a crafted pattern can't make Mongo backtrack, and length is capped.
  if (search) filter.title = { $regex: escapeRegex(search.slice(0, TEXT.search)), $options: 'i' };
  if (tags.length) filter['tags.slug'] = { $in: tags };
  if (trackingMode) filter.tracking_mode = trackingMode;
  if (contributedBy) {
    if (!mongoose.isObjectIdOrHexString(contributedBy)) {
      return NextResponse.json({ error: 'contributed_by must be an account id' }, { status: 400 });
    }
    filter.contributors = new mongoose.Types.ObjectId(contributedBy);
  }

  // Response shape (per ProjectListItem type):
  // { projects: [ { _id, title, description?, status, tracking_mode, paths, tags,
  //   active_workers, contributors, activity_score, created_at, updated_at,
  //   sparkline_data?: number[], sort_tier?: number, completion: {completed,total,percent} } ] }
  // _id is serialized as string by NextResponse.json via MongoDB ObjectId .toString()
  //
  // E-14 lean-payload follow-up: attach the leaf-only `completion` rollup and
  // STRIP the full `todos` array. This mirrors the SSR list page (projects/
  // page.tsx) so the card bar renders identically on the poll refresh without
  // shipping the per-project todo tree over the wire every 30s.
  const projects = (await getActivitySortedProjects(filter))
    .slice(0, MAX_PROJECTS_LISTED)
    .map(({ todos, ...rest }) => ({ ...rest, completion: computeTodoCompletion(todos) }));
  // Cache-Control: `private` only — this is an authenticated, filter-scoped list
  // (search/tags/status/contributor params are part of the URL, so the browser
  // cache keys per distinct query automatically). Never `public`/`s-maxage`: a
  // shared cache must not serve one authenticated user's project list to another.
  // Short 10s max-age because activity_score / active_workers / sparkline data is
  // near-real-time; 10s only de-dupes rapid back/forward + filter toggles while
  // keeping the live feel. `must-revalidate` avoids serving a stale list past 10s.
  return NextResponse.json(
    { projects },
    { headers: { 'Cache-Control': 'private, max-age=10, must-revalidate' } },
  );
});

export const POST = withAuth(async (req, _context, user) => {
  await connectDB();
  // Malformed JSON is a bad request: readProjectInput refuses a non-object.
  const body = (await req.json().catch(() => undefined)) as Record<string, unknown> | undefined;
  // Only the fields the project form sets (lib/project-input.ts). Server-managed
  // fields (created_by, contributors, active_workers, github_repos, slug,
  // status, todos, section claims, scores, timestamps) are never taken from
  // the body: GitHub linking goes through the link and import routes, and the
  // creator joins as a contributor only through add_creator_as_contributor.
  const input = readProjectInput(body, 'create');
  if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400 });
  const fields = input.fields;
  const trackingMode = fields.tracking_mode ?? ((fields.paths?.length ?? 0) > 0 ? 'auto' : 'manual');
  const project = await Project.create({
    ...fields,
    tracking_mode: trackingMode,
    created_by: user._id,
    contributors: body?.add_creator_as_contributor === true ? [user._id] : [],
  });
  return NextResponse.json({ project }, { status: 201 });
});
