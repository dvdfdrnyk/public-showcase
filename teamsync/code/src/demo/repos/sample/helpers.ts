import { createHash } from 'crypto';
import { serializeFrontmatter } from '@/lib/inbox/frontmatter';
import { SNAPSHOT_FORMAT, type RepoSnapshot, type SnapshotFile, type SnapshotIssue, type SnapshotLabel } from '../types';
import type { PersonKey } from '../../fixtures';

/**
 * Helpers for writing the made-up 23 Street sample repos (spec R2-1): one per
 * seeded sample project, fictional names and content only, never on GitHub.
 * Every date is a number of days from SAMPLE_CAPTURED_AT, which each copy
 * reads as its own "now" (lib/demo-repos.ts), so due dates land in the past,
 * present and future of every visitor's copy.
 */

/** A made-up owner that is no GitHub account (checked 2026-12-18). */
export const SAMPLE_OWNER = 'teamsync-sample-co';
export const SAMPLE_CAPTURED_AT = '2026-12-01T12:00:00.000Z';

/** The sample team's made-up GitHub handles (no GitHub accounts; checked 2026-12-18). */
export const DEMO_LOGINS: Record<PersonKey, string> = {
  ada: 'ada-brightwater-demo',
  jonah: 'jonah-vell-demo',
  mira: 'mira-okafor-demo',
  theo: 'theo-marlowe-demo',
  sana: 'sana-quill-demo',
  visitor: 'teamsync-demo-visitor',
};

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** An ISO time `days` (and `hours`) from the capture time. */
export function at(days: number, hours = 0): string {
  return new Date(Date.parse(SAMPLE_CAPTURED_AT) + days * DAY + hours * HOUR).toISOString();
}

/** A `YYYY-MM-DD` day `days` from the capture time. */
export function day(days: number): string {
  return at(days).slice(0, 10);
}

/** A file, with git's blob sha. */
export function file(path: string, content: string): SnapshotFile {
  const bytes = Buffer.byteLength(content);
  return { path, size: bytes, sha: createHash('sha1').update(`blob ${bytes}\0${content}`).digest('hex'), content };
}

type Unit = 'hours' | 'days' | 'weeks' | 'months';
type Estimate = { value: number; unit: Unit } | { low: number; high: number; unit: Unit };

export interface TaskSpec {
  n: number;
  title: string;
  text: string;
  by: PersonKey;
  to?: PersonKey[];
  labels?: string[];
  /** Days from capture it was opened (negative: before). */
  opened: number;
  /** Days from capture it was closed, if closed. */
  closed?: number;
  notPlanned?: boolean;
  estimate?: Estimate;
  actual?: { value: number; unit: Unit };
  /** Days from capture it is due. */
  due?: number;
  /** [who, hours after opening, text] */
  comments?: Array<[PersonKey, number, string]>;
  /** Numbers of its sub-issues. */
  sub?: number[];
  rollup?: 'auto' | 'manual';
}

/** A task (GitHub issue) with its front matter written the way the app writes it. */
export function task(repo: string, spec: TaskSpec): SnapshotIssue {
  const frontmatter: Record<string, unknown> = {};
  if (spec.due !== undefined) frontmatter.due_date = day(spec.due);
  if (spec.estimate) frontmatter.estimated_time = { manual: spec.estimate };
  if (spec.actual) frontmatter.actual_time = spec.actual;
  if (spec.rollup) frontmatter.rollup = spec.rollup;
  const opened = at(spec.opened, 9);
  const comments = (spec.comments ?? []).map(([who, hours, body], i) => {
    const t = new Date(Date.parse(opened) + hours * HOUR).toISOString();
    return { id: spec.n * 1000 + i + 1, user: DEMO_LOGINS[who], body, created_at: t, updated_at: t };
  });
  const closedAt = spec.closed !== undefined ? at(spec.closed, 16) : null;
  const last = [opened, ...comments.map((c) => c.created_at), ...(closedAt ? [closedAt] : [])].sort().at(-1)!;
  return {
    number: spec.n,
    title: spec.title,
    body: serializeFrontmatter(frontmatter, spec.text),
    state: closedAt ? 'closed' : 'open',
    state_reason: closedAt ? (spec.notPlanned ? 'not_planned' : 'completed') : null,
    labels: spec.labels ?? [],
    assignees: (spec.to ?? []).map((p) => DEMO_LOGINS[p]),
    user: DEMO_LOGINS[spec.by],
    created_at: opened,
    updated_at: last,
    closed_at: closedAt,
    comments,
    sub_issues: spec.sub ?? [],
    html_url: `https://github.com/${SAMPLE_OWNER}/${repo}/issues/${spec.n}`,
  };
}

export const COMMON_LABELS: SnapshotLabel[] = [
  { name: 'bug', color: 'd73a4a', description: 'Something isn’t working' },
  { name: 'feature', color: 'a2eeef', description: 'New behavior' },
  { name: 'chore', color: 'cfd3d7', description: 'Upkeep' },
  { name: 'docs', color: '0075ca', description: 'Documentation' },
  { name: 'blocked', color: 'b60205', description: 'Waiting on something' },
  { name: 'research', color: 'd4c5f9', description: 'Find out before building' },
];

/**
 * A sample repo snapshot. Markdown lives under docs/ and code under src/ (the
 * coding profile's Docs and Code sections); a generated .team-sync.yml hides
 * the profile sections the repo doesn't use.
 */
export function sampleRepo(
  name: string,
  description: string,
  repoFiles: SnapshotFile[],
  tasks: TaskSpec[],
  labels: SnapshotLabel[] = COMMON_LABELS,
): RepoSnapshot {
  // Every sample repo has the coding scaffold TeamSync sets up (so the repo tab
  // shows no deviation banner); a docs-only repo keeps empty src/ and tests/
  // folders, hidden through its .team-sync.yml.
  for (const required of ['README.md', 'docs/architecture.md', 'docs/development.md']) {
    if (!repoFiles.some((f) => f.path === required)) throw new Error(`sample repo ${name} needs ${required}`);
  }
  const empty = ['src', 'tests'].filter((dir) => !repoFiles.some((f) => f.path.startsWith(`${dir}/`)));
  const yml = ['schema_version: 2', 'classification: coding', ...(empty.length ? ['ignore:', ...empty.map((p) => `  - ${p}`)] : [])];
  const files = [...repoFiles, ...empty.map((dir) => file(`${dir}/.gitkeep`, '')), file('.team-sync.yml', [...yml, ''].join('\n'))];
  return {
    format: SNAPSHOT_FORMAT,
    kind: 'sample',
    owner: SAMPLE_OWNER,
    name,
    description,
    default_branch: 'main',
    source_url: `https://github.com/${SAMPLE_OWNER}/${name}`,
    license: null,
    captured_at: SAMPLE_CAPTURED_AT,
    files: [...files].sort((a, b) => a.path.localeCompare(b.path)),
    labels,
    issues: tasks.map((t) => task(name, t)).sort((a, b) => b.number - a.number),
  };
}
