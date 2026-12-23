import type { ProjectCompletion } from '@/lib/completion';

export interface SectionClaim {
  heading: string;
  account_ids: string[];
}

export interface ProjectTag {
  slug: string;
  label: string;
}

export interface SubTodoItem {
  _id: string;
  text: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface ChildTodoItem {
  _id: string;
  text: string;
  subtodos: SubTodoItem[];
}

export interface TodoItem {
  _id: string;
  text: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
  subtodos: SubTodoItem[];
  children?: ChildTodoItem[];
}

export interface ProjectListItem {
  _id: string;
  title: string;
  /**
   * E-08/v2.0.4 slug URLs: human-readable id segment (`/projects/23-street`).
   * Optional on the wire type — docs created before the slug backfill read
   * back as undefined, and callers fall back to `_id`.
   */
  slug?: string;
  description?: string;
  project_body?: string;
  status: 'active' | 'archived';
  tracking_mode: 'auto' | 'manual' | 'hybrid';
  paths: { path: string; type: string; branch: string | null }[];
  // D-05 + D-NEW-9: list endpoints may project these out for v1-mode docs,
  // so both are optional on the wire-level list type.
  github_repos?: Array<{ owner: string; name: string; default_branch: string }>;
  classification?: string | null;
  /**
   * Phase 19 (PC-06 WIKI-08): `.obsidian/` commit handling. Additive + optional
   * on the wire-level list type (the Project model defaults it to 'gitignored',
   * so docs written before this field read back as undefined → treated as
   * 'gitignored' at the point of use).
   */
  obsidian_commit_mode?: 'gitignored' | 'committed';
  /**
   * E-11 Phase 5 (SPEC §4.7 / §4.1): per-project changelog versioning convention.
   * `changelog_mode` — 'version' (one md per version tag) or 'date' (date-bucketed,
   * the DEFAULT). `changelog_cadence_days` — bucket width in days (date mode only;
   * default 7 = per-week). `changelog_label` — optional short label appended to date
   * buckets. All optional on the wire type: the Project model defaults them, so a
   * doc written before this field reads back undefined → treated as the defaults at
   * the point of use.
   */
  changelog_mode?: 'version' | 'date';
  changelog_cadence_days?: number;
  changelog_label?: string;
  tags: ProjectTag[];
  active_workers: string[];
  contributors: string[];
  /** The account that created the project; it and a host may delete it. */
  created_by?: string;
  activity_score: number;
  created_at: string;
  updated_at: string;
  sparkline_data?: number[];   // intensity values 0-4, last 7 days, oldest first
  sort_tier?: number;          // 0=new, 1=active, 2=dormant (server-computed)
  /**
   * Full todo tree. Present on the project DETAIL payload (used by TodoSection
   * + the edit/markdown-import merge in ProjectForm). E-14 follow-up: the
   * /projects LIST + 30s-poll payloads are LEAN — they OMIT `todos` and ship
   * only the `completion` counts below (the card bar reads those). Callers that
   * need the full tree off a list item must re-fetch the single project (see
   * ProjectForm's edit+import guard).
   */
  todos?: TodoItem[];
  /**
   * E-14: compact leaf-only completion rollup (done/total/percent) attached to
   * each LIST + poll item server-side so the card bar renders without shipping
   * the full `todos` array. Absent on the detail payload (which derives the
   * metric live from `todos`).
   */
  completion?: ProjectCompletion;
  section_claims?: SectionClaim[];
}

export interface AccountListItem {
  _id: string;
  name: string;
  tag_color: string;
  avatar_url?: string;
  working_on_today: string[];
  pinned_projects?: string[];
}
