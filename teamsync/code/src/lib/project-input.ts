import { validateTrackedPaths, type TrackedPath } from '@/lib/tracked-paths';
import { PROJECT_NOT_SAVED } from '@/lib/project-save-error';
import { normalizeSlug } from '@/lib/slugify';
import { COUNT, RANGE, TEXT, hasForbiddenCharacters, tooLongMessage, tooManyMessage } from '@/lib/limits';

/**
 * The project fields a member may set through POST /api/projects (create) and
 * PATCH /api/projects/:id (update): exactly what the project form edits, plus
 * `status` for archive and restore. Everything else on a project is managed by
 * the server and set only by its own route:
 *   - created_by: the caller, at create;
 *   - contributors: add_creator_as_contributor at create, then the today and
 *     reply routes (lib/contributors.ts);
 *   - active_workers: no request sets it;
 *   - github_repos, classification, repo_url: the link and import routes, after
 *     their GitHub checks;
 *   - tags, todos, section claims, obsidian mode: their own routes;
 *   - slug, scores, timestamps, _id: the server.
 * Unknown and server-managed keys are ignored, so a crafted body can't set them.
 *
 * Every limit comes from lib/limits.ts.
 */

export interface ProjectTag {
  slug: string;
  label: string;
}

export interface ProjectInput {
  title?: string;
  description?: string;
  project_body?: string;
  tracking_mode?: 'auto' | 'manual' | 'hybrid';
  paths?: TrackedPath[];
  tags?: ProjectTag[];
  status?: 'active' | 'paused' | 'archived';
  changelog_mode?: 'version' | 'date';
  changelog_cadence_days?: number;
  changelog_label?: string | null;
}

const TRACKING_MODES = ['auto', 'manual', 'hybrid'] as const;
const STATUSES = ['active', 'paused', 'archived'] as const;

type Result = { ok: true; fields: ProjectInput } | { ok: false; error: string };

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}

/** Escapes a string for literal use inside a MongoDB $regex. */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A project's tag list as a request sends it (the project form, the GitHub
 * import), rebuilt: each tag becomes `{ slug, label }` with the label trimmed
 * and the slug normalized (from the slug sent, or from the label when none
 * is), the same slug the add-tag route makes. Duplicate slugs keep the first
 * tag; at most COUNT.tagsPerProject tags. Nothing else a tag object carries
 * is kept.
 */
export function readTagList(raw: unknown): { ok: true; tags: ProjectTag[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: PROJECT_NOT_SAVED };
  if (raw.length > COUNT.tagsPerProject) {
    return { ok: false, error: tooManyMessage('A project', COUNT.tagsPerProject, 'tags') };
  }
  const bySlug = new Map<string, ProjectTag>();
  for (const item of raw) {
    const t = item as Record<string, unknown> | null;
    if (!t || typeof t !== 'object' || typeof t.label !== 'string') return { ok: false, error: PROJECT_NOT_SAVED };
    if (t.slug !== undefined && typeof t.slug !== 'string') return { ok: false, error: PROJECT_NOT_SAVED };
    const label = t.label.trim();
    if (!label || hasForbiddenCharacters(label)) return { ok: false, error: PROJECT_NOT_SAVED };
    if (label.length > TEXT.tagLabel) return { ok: false, error: tooLongMessage('Tags', TEXT.tagLabel) };
    const slug = normalizeSlug(typeof t.slug === 'string' && t.slug !== '' ? t.slug : label);
    if (!slug) return { ok: false, error: PROJECT_NOT_SAVED };
    if (slug.length > TEXT.tagSlug) return { ok: false, error: tooLongMessage('Tags', TEXT.tagSlug) };
    if (!bySlug.has(slug)) bySlug.set(slug, { slug, label });
  }
  return { ok: true, tags: [...bySlug.values()].sort((x, y) => x.slug.localeCompare(y.slug)) };
}

/**
 * `changelog_cadence_days`: a whole number of days within
 * RANGE.changelogCadenceDays. Shared with the GitHub import route.
 */
export function readCadence(value: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < RANGE.changelogCadenceDays.min) {
    return { ok: false, error: 'Cadence must be a positive whole number of days.' };
  }
  if (value > RANGE.changelogCadenceDays.max) return { ok: false, error: PROJECT_NOT_SAVED };
  return { ok: true, value };
}

/** `changelog_label`: null, or one line of at most TEXT.changelogLabel characters. */
export function readChangelogLabel(value: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: PROJECT_NOT_SAVED };
  if (value.length > TEXT.changelogLabel) {
    return { ok: false, error: tooLongMessage('Changelog label', TEXT.changelogLabel) };
  }
  if (hasForbiddenCharacters(value)) return { ok: false, error: PROJECT_NOT_SAVED };
  return { ok: true, value };
}

/**
 * `storedPaths`: on update, the paths the project already has (see
 * validateTrackedPaths' `alreadyStored`), so re-sending them keeps the form usable.
 */
export function readProjectInput(
  body: unknown,
  mode: 'create' | 'update',
  options: { storedPaths?: ReadonlySet<string> } = {},
): Result {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: PROJECT_NOT_SAVED };
  }
  const b = body as Record<string, unknown>;
  const fields: ProjectInput = {};

  if (b.title !== undefined || mode === 'create') {
    if (typeof b.title !== 'string' || !b.title.trim()) {
      return { ok: false, error: `Title is required and must be ${TEXT.projectTitle} characters or fewer.` };
    }
    if (b.title.length > TEXT.projectTitle) {
      return { ok: false, error: tooLongMessage('Title', TEXT.projectTitle) };
    }
    // One line: no control, direction or zero-width characters (lib/limits.ts).
    if (hasForbiddenCharacters(b.title)) return { ok: false, error: PROJECT_NOT_SAVED };
    fields.title = b.title;
  }
  if (b.description !== undefined) {
    if (typeof b.description !== 'string' || b.description.length > TEXT.projectDescription) {
      return { ok: false, error: tooLongMessage('Description', TEXT.projectDescription) };
    }
    fields.description = b.description;
  }
  if (b.project_body !== undefined) {
    if (typeof b.project_body !== 'string' || b.project_body.length > TEXT.projectBody) {
      return { ok: false, error: tooLongMessage('Body', TEXT.projectBody) };
    }
    fields.project_body = b.project_body;
  }
  if (b.tracking_mode !== undefined) {
    if (!isOneOf(b.tracking_mode, TRACKING_MODES)) {
      return { ok: false, error: PROJECT_NOT_SAVED };
    }
    fields.tracking_mode = b.tracking_mode;
  }
  if (b.paths !== undefined) {
    const paths = validateTrackedPaths(b.paths, { alreadyStored: options.storedPaths });
    if (!paths.ok) return { ok: false, error: paths.error };
    fields.paths = paths.paths;
  }
  if (mode === 'create' && b.tags !== undefined) {
    const tags = readTagList(b.tags);
    if (!tags.ok) return tags;
    fields.tags = tags.tags;
  }
  if (mode === 'update' && b.status !== undefined) {
    if (!isOneOf(b.status, STATUSES)) {
      return { ok: false, error: PROJECT_NOT_SAVED };
    }
    fields.status = b.status;
  }
  // E-11 Phase 5 (SPEC §4.7): $set updates skip mongoose validators, so the
  // model's enum/min/maxlength rules are re-checked here for both paths.
  if (b.changelog_mode !== undefined) {
    if (!isOneOf(b.changelog_mode, ['version', 'date'] as const)) {
      return { ok: false, error: PROJECT_NOT_SAVED };
    }
    fields.changelog_mode = b.changelog_mode;
  }
  if (b.changelog_cadence_days !== undefined) {
    const cadence = readCadence(b.changelog_cadence_days);
    if (!cadence.ok) return cadence;
    fields.changelog_cadence_days = cadence.value;
  }
  if (b.changelog_label !== undefined) {
    const label = readChangelogLabel(b.changelog_label);
    if (!label.ok) return label;
    fields.changelog_label = label.value;
  }
  return { ok: true, fields };
}
