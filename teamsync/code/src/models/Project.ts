import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import normalizeSlug from '@/lib/slugify';
import { COUNT, RANGE, TEXT } from '@/lib/limits';
import { GITHUB_LIMITS, maxItems, wholeNumber } from './validators';


/**
 * Every task, subtask and child section of a todo list, counted together
 * (COUNT.todoNodes). A `$push` of one task is counted alone; the todos routes
 * check the whole tree.
 */
export function countTodoNodes(todos: unknown): number {
  if (!Array.isArray(todos)) return 0;
  let count = 0;
  for (const todo of todos as Array<Partial<TodoItemDocument> | null>) {
    if (!todo) continue;
    count += 1 + (todo.subtodos?.length ?? 0);
    for (const child of todo.children ?? []) count += 1 + (child?.subtodos?.length ?? 0);
  }
  return count;
}

export interface SectionClaimDocument {
  heading: string;
  account_ids: string[];
}

export interface SubTodoDocument {
  _id: string;
  text: string;
  completed: boolean;
  completed_at: Date | null;
  created_at: Date;
}

export interface ChildTodoDocument {
  _id: string;
  text: string;
  subtodos: SubTodoDocument[];
}

export interface TodoItemDocument {
  _id: string;
  text: string;
  completed: boolean;
  completed_at: Date | null;
  created_at: Date;
  subtodos: SubTodoDocument[];
  children: ChildTodoDocument[];
}

export interface ProjectDocument extends Document {
  title: string;
  // v2.0.4 slug URLs: human-readable /projects/<slug> alias. Optional on the
  // interface because docs created before the migration read back without it
  // (sparse-unique index only covers docs that HAVE a slug); the pre('save')
  // hook + create path guarantee every new doc gets one. Frozen at creation —
  // it is NOT regenerated on rename, so links stay stable.
  slug?: string;
  description: string;
  project_body?: string;
  tags: Array<{ slug: string; label: string }>;
  tracking_mode: 'auto' | 'manual' | 'hybrid';
  paths: Array<{ path: string; type: 'local' | 'git'; branch: string | null }>;
  github_repos: Array<{ owner: string; name: string; default_branch: string }>;
  classification: string | null;
  repo_url: string | null;
  active_workers: mongoose.Types.ObjectId[];
  contributors: mongoose.Types.ObjectId[];
  status: 'active' | 'paused' | 'archived';
  created_by: mongoose.Types.ObjectId;
  created_at: Date;
  updated_at: Date;
  todos: TodoItemDocument[];
  section_claims: SectionClaimDocument[];
  // Phase 17 (PC-03 INBOX-07): per-project permission override; v2.1.1 ships 'github_default' only.
  inbox_permission_mode: 'github_default' | 'project_lead_only' | 'rbac';
  // Phase 19 (PC-06 WIKI-08): .obsidian/ commit handling; default 'gitignored'.
  obsidian_commit_mode: 'gitignored' | 'committed';
  // E-11 Phase 5 (SPEC §4.7 / §4.1): per-project changelog versioning convention
  // consumed by the `/teamsync:changelog` command. `changelog_mode` selects the
  // file-naming scheme under `.teamsync/changelog/`: 'version' → one md per version
  // tag (v2.0.5.md); 'date' (DEFAULT) → date-bucketed md per cadence window.
  // `changelog_cadence_days` is the bucket width in days (date mode only; default
  // 7 = per-week). `changelog_label` is an optional short label appended to date
  // buckets (2026-07-01-mvp.md).
  changelog_mode: 'version' | 'date';
  changelog_cadence_days: number;
  changelog_label?: string;
  // Demo copy only: one of the seed's sample projects, which can't be deleted
  // (spec decision 6). Set by the seed alone: no route lets a request write it.
  demo_sample?: boolean;
}

const SectionClaimSchema = new Schema<SectionClaimDocument>(
  {
    // No `trim`: a claim is found by its heading as the body writes it.
    heading: { type: String, required: true, maxlength: TEXT.sectionHeading },
    account_ids: [{ type: String }],
  },
  { _id: false },
);

const SubTodoSchema = new Schema<SubTodoDocument>(
  {
    _id: { type: String },
    text: { type: String, required: true, maxlength: TEXT.todoText },
    completed: { type: Boolean, default: false },
    completed_at: { type: Date, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const ChildTodoSchema = new Schema<ChildTodoDocument>(
  {
    _id: { type: String },
    text: { type: String, required: true, maxlength: TEXT.todoText },
    subtodos: { type: [SubTodoSchema], default: [], validate: maxItems(COUNT.todosNested) },
  },
  { _id: false },
);

const TodoItemSchema = new Schema<TodoItemDocument>(
  {
    _id: { type: String },
    text: { type: String, required: true, maxlength: TEXT.todoText },
    completed: { type: Boolean, default: false },
    completed_at: { type: Date, default: null },
    created_at: { type: Date, default: Date.now },
    subtodos: { type: [SubTodoSchema], default: [], validate: maxItems(COUNT.todosNested) },
    children: { type: [ChildTodoSchema], default: [], validate: maxItems(COUNT.todosNested) },
  },
  { _id: false },
);

const ProjectSchema = new Schema<ProjectDocument>(
  {
    // Limits (lib/limits.ts): the same as the routes'. Update validators run on
    // every update (lib/db.ts), so a `$set` of one of these is checked too.
    title: { type: String, required: true, trim: true, maxlength: TEXT.projectTitle },
    // v2.0.4 slug URLs. No `default` on purpose: leaving it unset (rather than
    // null) keeps pre-migration docs OUT of the sparse-unique index below, so the
    // backfill can run without tripping a duplicate-null key error. New docs get
    // their slug from the pre('save') hook / create path.
    slug: { type: String },
    description: { type: String, default: '', maxlength: TEXT.projectDescription },
    project_body: { type: String, default: '', maxlength: TEXT.projectBody },
    // A `$push` is checked per item only: the tag routes cap the count in their filter.
    tags: {
      type: [
        {
          slug: { type: String, required: true, maxlength: TEXT.tagSlug },
          label: { type: String, required: true, trim: true, maxlength: TEXT.tagLabel },
        },
      ],
      validate: maxItems(COUNT.tagsPerProject),
    },
    tracking_mode: {
      type: String,
      enum: ['auto', 'manual', 'hybrid'],
      default: 'manual',
    },
    paths: {
      type: [
        {
          path: { type: String, required: true, maxlength: TEXT.trackedPath },
          type: { type: String, enum: ['local', 'git'], required: true },
          branch: { type: String, default: null },
        },
      ],
      validate: maxItems(COUNT.trackedPaths),
    },
    // D-05 + D-NEW-9: github_repos.length === 0 ⇒ v1 mode (DB-canonical);
    // length === 1 ⇒ v2 mode (git-canonical). v2.0 routes enforce length=1;
    // pre('save') validator below is the belt-and-suspenders check, and the
    // array validator here covers updates.
    github_repos: {
      type: [{
        owner: { type: String, required: true, maxlength: GITHUB_LIMITS.login },
        name: { type: String, required: true, maxlength: GITHUB_LIMITS.repoName },
        default_branch: { type: String, required: true, maxlength: GITHUB_LIMITS.ref },
      }],
      default: [],
      validate: maxItems(1),
    },
    // D-10 (Phase 16): free-form classification tag — replaces the Phase 10
    // enum-bound field so the import flow (Plan 16-02+) can record arbitrary
    // classification strings beyond the 'coding'/'outreach' scaffold templates.
    // Migrate wizard's route-level enum check (D-11) still constrains the
    // scaffolding path; only the import flow opens free-form values.
    // null remains the v1-mode sentinel; v2-mode requires non-null at the route
    // level (Plan 10-05; same constraint surface, just renamed).
    classification: {
      type: String,
      required: false,
      default: null,
      maxlength: TEXT.classification,
    },
    repo_url: { type: String, default: null },
    active_workers: [{ type: Schema.Types.ObjectId, ref: 'Account' }],
    contributors: [{ type: Schema.Types.ObjectId, ref: 'Account' }],
    status: {
      type: String,
      enum: ['active', 'paused', 'archived'],
      default: 'active',
    },
    created_by: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
    todos: {
      type: [TodoItemSchema],
      default: [],
      validate: [
        maxItems(COUNT.todosTopLevel),
        {
          validator: (todos: unknown) => countTodoNodes(todos) <= COUNT.todoNodes,
          message: `{PATH} can hold at most ${COUNT.todoNodes.toLocaleString('en-US')} tasks, subtasks and sections together.`,
        },
      ],
    },
    section_claims: { type: [SectionClaimSchema], default: [], validate: maxItems(COUNT.sectionClaims) },
    // Phase 17 (PC-03 INBOX-07): per-project permission override; v2.1.1 ships
    // 'github_default' only. LM3: mongoose default ensures existing documents
    // read back as 'github_default' without a Phase 16-style backfill.
    inbox_permission_mode: {
      type: String,
      enum: ['github_default', 'project_lead_only', 'rbac'],
      default: 'github_default',
    },
    // Phase 19 (PC-06 WIKI-08): .obsidian/ commit handling. Additive with a
    // mongoose default so existing Project docs read back as 'gitignored'
    // without a backfill (mirrors the Phase 17 inbox_permission_mode precedent).
    obsidian_commit_mode: {
      type: String,
      enum: ['gitignored', 'committed'],
      default: 'gitignored',
    },
    // E-11 Phase 5 (SPEC §4.7): changelog versioning convention. Additive +
    // defaulted so existing Project docs read back as date-bucketed / weekly with
    // no label (no backfill needed — mirrors the Phase 17/19 precedent above).
    // The enum/min/max/maxlength validators fire on create, save and (with
    // update validators on, lib/db.ts) every update.
    changelog_mode: {
      type: String,
      enum: ['version', 'date'],
      default: 'date',
    },
    demo_sample: { type: Boolean },
    changelog_cadence_days: {
      type: Number,
      default: 7,
      min: RANGE.changelogCadenceDays.min,
      max: RANGE.changelogCadenceDays.max,
      validate: wholeNumber,
    },
    changelog_label: {
      type: String,
      trim: true,
      maxlength: TEXT.changelogLabel,
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);

// v2.0.4 slug URLs: unique among docs that HAVE a slug. Sparse so pre-migration
// docs (no slug field) are excluded — several missing-slug docs don't collide as
// duplicate nulls before the backfill assigns them.
ProjectSchema.index({ slug: 1 }, { unique: true, sparse: true });
ProjectSchema.index({ 'tags.slug': 1 });
ProjectSchema.index({ active_workers: 1 });
ProjectSchema.index({ status: 1, tracking_mode: 1 });
ProjectSchema.index({ contributors: 1 });
// D-05: compound index for branch-protect-audit + repo lookup queries (Plan 10-05).
ProjectSchema.index({ 'github_repos.owner': 1, 'github_repos.name': 1 });

// D-05: belt-and-suspenders rejection of multi-repo writes in v2.0.
// Note: pre('save') does NOT fire on Model.updateOne(); route-level validation
// in Plan 10-05 enforces the same constraint at the API boundary.
// Mongoose 9 PreSaveMiddlewareFunction signature: (this, opts) → void/Promise.
// Throwing from the hook rejects the save and surfaces the error to the caller.
ProjectSchema.pre('save', function (this: ProjectDocument) {
  if (this.github_repos && this.github_repos.length > 1) {
    throw new Error('github_repos length must be 0 or 1 in v2.0');
  }
});

/**
 * Collision-safe slug generator (v2.0.4 slug URLs). Derives the base slug from
 * `title` via the shared `normalizeSlug` (single source of truth — do NOT
 * hand-roll) and appends `-2`, `-3`, … until `slugExists` reports the candidate
 * is free. `slugExists` is injected so the same logic backs BOTH the pre('save')
 * hook (queries this model) and `scripts/backfill-project-slugs.mjs`, and is
 * unit-testable without a DB. Falls back to `'project'` when the title has no
 * slug-safe characters (e.g. an all-symbol title), so the result is never empty.
 */
export async function generateUniqueSlug(
  title: string,
  slugExists: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const base = normalizeSlug(title) || 'project';
  let candidate = base;
  let suffix = 2;
  while (await slugExists(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

// Assign a slug on first save when one is missing. FREEZE-ON-CREATE: an existing
// slug is never regenerated (a `this.slug` truthy check short-circuits), so a
// rename does NOT change the URL — shared links stay valid.
ProjectSchema.pre('save', async function (this: ProjectDocument) {
  if (this.slug) return;
  const model = this.constructor as mongoose.Model<ProjectDocument>;
  this.slug = await generateUniqueSlug(this.title, async (candidate) => {
    const existing = await model.exists({ slug: candidate });
    return existing !== null;
  });
});

const Project = scopedModel(
  mongoose.models.Project ?? mongoose.model<ProjectDocument>('Project', ProjectSchema),
);

export default Project;
