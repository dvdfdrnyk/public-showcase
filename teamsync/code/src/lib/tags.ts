import Project from '@/models/Project';
import { COUNT, TEXT, hasForbiddenCharacters } from '@/lib/limits';
import { normalizeSlug } from './slugify';

export { normalizeSlug as normalizeTagSlug };
const normalizeTagSlug = normalizeSlug;

/**
 * The update filter's "the project still has room for one more tag" clause:
 * the tag at index COUNT.tagsPerProject - 1 doesn't exist yet. A schema
 * validator on `$push` sees only the pushed items, so the cap is enforced in
 * the filter, atomically with the push.
 */
const ROOM_FOR_ONE_MORE_TAG = { [`tags.${COUNT.tagsPerProject - 1}`]: { $exists: false } };

export type AddTagResult =
  | { ok: true; tag: { slug: string; label: string } }
  | { ok: false; reason: 'not_found' | 'full' };

/**
 * Adds the tag `userInput` names to a project (idempotent by slug). The label
 * of a slug another project already uses is reused, so the workspace-wide tag
 * list shows one label per slug. `full` when the project already holds
 * COUNT.tagsPerProject tags; `not_found` when the project doesn't exist.
 */
export async function addTagToProject(projectId: string, userInput: string): Promise<AddTagResult> {
  const slug = normalizeTagSlug(userInput);
  const existing = await Project.findOne({ 'tags.slug': slug }, { 'tags.$': 1 }).lean();
  // Another project's label for the slug is reused only when it fits today's
  // limits: a label saved before them (up to 50 characters) would fail the
  // schema's cap, so the label typed here is used instead.
  const reusable = existing ? (existing as { tags: { label: string }[] }).tags[0].label : undefined;
  const label =
    typeof reusable === 'string' && reusable.length <= TEXT.tagLabel && !hasForbiddenCharacters(reusable)
      ? reusable
      : userInput.trim();
  // Idempotent by slug: only push when THIS project doesn't already carry the slug.
  // ($addToSet can't dedupe here — Mongoose stamps each tag subdocument with a unique _id,
  // so the whole-object comparison never matches an existing {slug,label}. The `$ne` filter
  // is the real guard against duplicate-slug tags.)
  const pushed = await Project.updateOne(
    { _id: projectId, 'tags.slug': { $ne: slug }, ...ROOM_FOR_ONE_MORE_TAG },
    { $push: { tags: { slug, label } } },
  );
  if (pushed.modifiedCount === 0) {
    // Nothing pushed: the project is gone, already carries the slug, or is full.
    const current = await Project.findById(projectId, { 'tags.slug': 1 }).lean<{ tags?: Array<{ slug?: string }> }>();
    if (!current) return { ok: false, reason: 'not_found' };
    if (!(current.tags ?? []).some((t) => t.slug === slug)) return { ok: false, reason: 'full' };
    return { ok: true, tag: { slug, label } };
  }
  // Keep tags slug-sorted (no-op $each just re-sorts the existing array).
  await Project.updateOne({ _id: projectId }, { $push: { tags: { $each: [], $sort: { slug: 1 } } } });
  return { ok: true, tag: { slug, label } };
}

export async function getAllTags(): Promise<{ _id: string; label: string }[]> {
  return Project.aggregate([
    { $unwind: '$tags' },
    { $group: { _id: '$tags.slug', label: { $first: '$tags.label' } } },
    { $sort: { _id: 1 } },
  ]);
}
