/**
 * A repo snapshot for the demo copy (spec R2-1): what a GitHub-backed screen
 * shows for one repo, captured once and never fetched at runtime. Two kinds:
 *   - 'sample': a made-up 23 Street repo, one per seeded sample project,
 *     written by hand (src/demo/repos/sample/);
 *   - 'public': a real public repo with a permissive licence, captured by
 *     src/scripts/demo-capture-repo.ts within fixed bounds and kept with its
 *     LICENSE file (src/demo/repos/public/).
 *
 * Every date is read relative to `captured_at`: at read time it moves by the
 * copy's anchor minus `captured_at` (lib/demo-repos.ts), so a sample repo's
 * due dates fall in the past, present and future of each visitor's copy.
 */

export const SNAPSHOT_FORMAT = 1;

export interface RepoSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  kind: 'sample' | 'public';
  owner: string;
  name: string;
  description: string;
  default_branch: string;
  /** Where it came from (public repos), or the made-up address (samples). */
  source_url: string;
  /** The licence and the path of its file in `files`, for public repos. */
  license: { spdx: string; path: string } | null;
  /** ISO time every other date is read relative to. */
  captured_at: string;
  /** Every path in the tree; `content` only for text files within the bounds. */
  files: SnapshotFile[];
  labels: SnapshotLabel[];
  issues: SnapshotIssue[];
}

export interface SnapshotFile {
  path: string;
  size: number;
  sha: string;
  content?: string;
}

export interface SnapshotLabel {
  name: string;
  color: string;
  description?: string;
}

export interface SnapshotComment {
  id: number;
  user: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface SnapshotIssue {
  number: number;
  title: string;
  /** For a sample repo: the body, front matter included. For a public repo: a link to the original. */
  body: string;
  state: 'open' | 'closed';
  state_reason: 'completed' | 'not_planned' | 'reopened' | null;
  labels: string[];
  assignees: string[];
  user: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  comments: SnapshotComment[];
  /** Numbers of this issue's sub-issues, in order. */
  sub_issues: number[];
  html_url: string;
}
