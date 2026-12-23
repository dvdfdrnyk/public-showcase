import { createHash } from 'crypto';
import { isDemoMode } from './demo';
import { baseFile, baseFiles, baseIssues, baseRepo, baseRepos, demoBaseVersion, type BaseIssue, type BaseRepo } from './demo-base';
import { demoCodeState } from './demo-codes';
import { registerProcessMap } from './process-maps';
import { getRequestContext } from './request-context';
import { parseFrontmatter } from './github/profile-schemas';
import { serializeFrontmatter } from './inbox/frontmatter';
import { buildIndex, type BuildIndexResult } from './wikilink/index-builder';
import { detectSections } from './github/detectSections';
import { heuristicClassification } from './github/heuristicClassification';
import { parseAndValidate } from './github/team-sync-yml';
import { toYmlProblems, type YmlProblem } from './yml-problem-text';
import { sortChangelogEntries, type ChangelogEntry } from '@/jobs/utils/changelog-ingest';
import { DEMO_LOGINS } from '@/demo/repos/sample';
import { DEMO_PEOPLE } from '@/demo/fixtures';
import type { TreeEntry } from '@/models/RepoCache';
import RepoChange, { type RepoChangeDocument } from '@/models/RepoChange';
import Account from '@/models/Account';
import { readableTextColor } from './color';
import { TEXT } from './limits';

/**
 * The demo copy's GitHub (spec R2-1): every GitHub-backed screen reads the
 * shared repo snapshots in `demo_base` (lib/demo-base.ts), with the copy's own
 * task changes (`repo_changes`, per code) laid over them. Nothing here talks
 * to GitHub: the GitHub chokepoints stay switched off, and the lib-gates and
 * routes call these functions in demo mode instead (repo tree and files,
 * wikilinks, changelogs, tasks and sub-tasks, "My Inbox", the import catalog
 * and repo access).
 *
 * Dates: a snapshot's dates are read relative to its capture time and moved
 * to the copy's "now" (the code's anchor, lib/demo-codes.ts), so each copy's
 * sample tasks fall due in its own past, present and future. A copy's own
 * changes live in the copy, where a return visit's move (R2-2) shifts them.
 */

const DAY_MS = 86_400_000;
const utcDay = (ms: number) => Math.floor(ms / DAY_MS);

// ── Repos and access ─────────────────────────────────────────────────────────

/** A curated repo the demo serves, or null. Demo mode only. */
export async function demoRepo(owner: string, name: string): Promise<BaseRepo | null> {
  if (!isDemoMode()) return null;
  return baseRepo(owner, name);
}

/** Repo access as the app's access check reports it: readable, never writable. */
export async function demoRepoAccess(
  owner: string,
  name: string,
): Promise<{ access: boolean; default_branch: string | null; can_push: false }> {
  const repo = await baseRepo(owner, name);
  return repo ? { access: true, default_branch: repo.default_branch, can_push: false } : { access: false, default_branch: null, can_push: false };
}

/** A curated repo's id in the catalog: what the link menu sends. */
export function demoCatalogId(owner: string, name: string): string {
  return `${owner}/${name}`;
}

/**
 * The curated repo a catalog id names, or null. Only an exact id from the
 * catalog is accepted: anything else a request sends (another repo, a
 * tampered or malformed id) names nothing.
 */
export async function demoCatalogEntry(id: unknown): Promise<{ owner: string; name: string; default_branch: string } | null> {
  if (typeof id !== 'string' || id.length > 200) return null;
  const entry = (await baseRepos()).find((r) => demoCatalogId(r.owner, r.name) === id);
  return entry ? { owner: entry.owner, name: entry.name, default_branch: entry.default_branch } : null;
}

/** The import picker's catalog: every curated repo. */
export async function demoCatalog(): Promise<
  Array<{ id: string; owner: string; name: string; description: string; default_branch: string; kind: BaseRepo['kind']; source_url: string; license: string | null }>
> {
  return (await baseRepos()).map((r) => ({
    id: demoCatalogId(r.owner, r.name),
    owner: r.owner,
    name: r.name,
    description: r.description,
    default_branch: r.default_branch,
    kind: r.kind,
    source_url: r.source_url,
    license: r.license?.spdx ?? null,
  }));
}

// ── Dates ────────────────────────────────────────────────────────────────────

/**
 * How far a snapshot's dates move for this copy: as if it was captured when
 * the copy was seeded, then moved with the copy on each return visit (by the
 * same ms and calendar days as the copy's own dates). Outside a code: to now.
 */
async function copyShift(capturedAt: Date): Promise<{ ms: number; days: number }> {
  const codeId = getRequestContext()?.demoCodeId;
  const anchor = codeId ? (await demoCodeState(codeId))?.anchor : null;
  const captured = capturedAt.getTime();
  if (!anchor) return { ms: Date.now() - captured, days: utcDay(Date.now()) - utcDay(captured) };
  return {
    ms: anchor.seededAt + anchor.offsetMs - captured,
    days: utcDay(anchor.seededAt) - utcDay(captured) + anchor.offsetDays,
  };
}

function shiftDay(day: string, days: number): string {
  const d = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(d) ? day : new Date(d + days * DAY_MS).toISOString().slice(0, 10);
}

// ── Tree and files ───────────────────────────────────────────────────────────

function sha(text: string): string {
  return createHash('sha1').update(text).digest('hex');
}

/** The repo tree as the cache layer returns it (getOrFetchTree's shape). */
export async function demoTree(owner: string, name: string) {
  const repo = `${owner}/${name}`;
  const v = await demoBaseVersion();
  const files = await baseFiles(repo);
  const dirs = new Set<string>();
  for (const f of files) {
    const parts = f.path.split('/');
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
  }
  const entries: TreeEntry[] = [
    ...[...dirs].sort().map((path) => ({ path, sha: sha(`tree:${repo}:${path}`), type: 'tree' as const })),
    ...files.map((f) => ({ path: f.path, sha: f.sha, type: 'blob' as const, size: f.size })),
  ];
  return {
    sha: sha(`${v}:${repo}`),
    entries,
    truncated: false,
    fetched_at: new Date(),
    source: 'cache_hit' as const,
    rate_limit: null,
  };
}

/** One file as the cache layer returns it (getOrFetchBlob's shape), or null when the snapshot has no content for it. */
export async function demoBlob(owner: string, name: string, path: string) {
  const f = await baseFile(`${owner}/${name}`, path);
  if (!f || typeof f.content !== 'string') return null;
  return { sha: f.sha, content: f.content, fetched_at: new Date(), truncated: false, source: 'cache_hit' as const, rate_limit: null };
}

// ── Wikilinks ────────────────────────────────────────────────────────────────

// The repos are shared and read-only, so one index per repo serves every code.
const wikilinkIndexes = registerProcessMap('demo.wikilinkIndexes', 'shared', new Map<string, Promise<BuildIndexResult>>());

/** A repo's wikilink index, built once per process from the snapshot. */
export function demoWikilinkIndex(owner: string, name: string): Promise<BuildIndexResult> {
  return demoBaseVersion().then((v) => {
    const key = `${v}:${owner}/${name}`;
    let index = wikilinkIndexes.get(key);
    if (!index) {
      index = buildIndex({
        fetchTree: () => demoTree(owner, name),
        fetchFile: async (path) => (await demoBlob(owner, name, path))?.content ?? '',
      });
      index.catch(() => wikilinkIndexes.delete(key));
      wikilinkIndexes.set(key, index);
    }
    return index;
  });
}

/** The paths that link to `path`. */
export async function demoBacklinks(owner: string, name: string, path: string): Promise<string[]> {
  return (await demoWikilinkIndex(owner, name)).reverse[path] ?? [];
}

// ── Changelogs ───────────────────────────────────────────────────────────────

/** A repo's `.teamsync/changelog/` buckets, newest first; date buckets moved to the copy's now. */
export async function demoChangelogs(owner: string, name: string): Promise<ChangelogEntry[]> {
  const repo = await baseRepo(owner, name);
  if (!repo) return [];
  const { days } = await copyShift(repo.captured_at);
  const files = (await baseFiles(`${owner}/${name}`, { withContent: true }))
    .filter((f) => f.path.startsWith('.teamsync/changelog/') && f.path.endsWith('.md') && typeof f.content === 'string')
    .map((f) => {
      const base = f.path.slice('.teamsync/changelog/'.length);
      const dated = /^(\d{4}-\d{2}-\d{2})(.*)$/.exec(base);
      return { name: dated ? `${shiftDay(dated[1], days)}${dated[2]}` : base, content: f.content! };
    });
  return sortChangelogEntries(files);
}

// ── Tasks (issues) ───────────────────────────────────────────────────────────

/** Initials on a coloured disc, so made-up people need no real avatar. */
const COLOR_BY_LOGIN = new Map<string, string>(
  DEMO_PEOPLE.map((p) => [DEMO_LOGINS[p.key], p.tagColor] as [string, string]),
);
const NAME_BY_LOGIN = new Map<string, string>(DEMO_PEOPLE.map((p) => [DEMO_LOGINS[p.key], p.name] as [string, string]));
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * Each demo person's disc color in this copy (v2.0.10 row 2c): the copy's own
 * tag colors, so the visitor's disc matches the color drawn for its copy (and
 * any color picked in Settings); the fixture's color where the copy has none.
 * One small query on the copy's accounts, next to the copy's task changes.
 */
async function copyDiscColors(): Promise<Map<string, string>> {
  const colors = new Map(COLOR_BY_LOGIN);
  try {
    const rows = await Account.find(
      { github_login: { $in: [...COLOR_BY_LOGIN.keys()] } },
      { github_login: 1, tag_color: 1 },
    ).lean<Array<{ github_login?: unknown; tag_color?: unknown }>>();
    for (const row of rows ?? []) {
      // Only a stored hex color goes into the SVG.
      if (typeof row.github_login === 'string' && typeof row.tag_color === 'string' && HEX_COLOR.test(row.tag_color)) {
        colors.set(row.github_login, row.tag_color);
      }
    }
  } catch {
    // The fixture's colors.
  }
  return colors;
}

function discAvatar(login: string, colors: ReadonlyMap<string, string> = COLOR_BY_LOGIN): string {
  const name = NAME_BY_LOGIN.get(login) ?? login.replace(/[-_]+/g, ' ');
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const color = colors.get(login) ?? '#6B6B6B';
  // Dark or light initials by contrast, as Avatar draws them (row 2b).
  const text = readableTextColor(color);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20" fill="${color}"/><text x="20" y="25" font-family="sans-serif" font-size="15" fill="${text}" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** A GitHub-style numeric id for a repo's issue, and back. */
function idBase(repo: string): number {
  return (parseInt(sha(repo).slice(0, 6), 16) % 9000 + 1000) * 1_000_000;
}
function issueId(repo: string, number: number): number {
  return idBase(repo) + number;
}
function numberFromId(repo: string, id: number): number | null {
  const n = id - idBase(repo);
  return n > 0 && n < 1_000_000 ? n : null;
}

/** An issue as GitHub's REST API returns it (the fields the lib-gates read). */
export interface RawIssue {
  id: number;
  node_id: string;
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  state_reason: string | null;
  labels: Array<{ name: string; color: string }>;
  assignees: Array<{ login: string; avatar_url: string }>;
  user: { login: string; avatar_url: string };
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  repository_url: string;
  comments: number;
  sub_issues_summary: { total: number; completed: number; percent_completed: number };
}

interface Effective {
  raw: RawIssue;
  subIssues: number[];
}

/** Every task of a repo as this copy sees it: the snapshot, moved to the copy's now, with the copy's changes laid over. */
async function effectiveIssues(owner: string, name: string): Promise<Map<number, Effective>> {
  const repoName = `${owner}/${name}`;
  const repo = await baseRepo(owner, name);
  if (!repo) return new Map();
  const { ms, days } = await copyShift(repo.captured_at);
  const colors = new Map(repo.labels.map((l) => [l.name, l.color]));
  const moved = (d: Date | null) => (d ? new Date(d.getTime() + ms).toISOString() : null);
  const [changeDocs, discColors] = await Promise.all([
    RepoChange.find({ repo: repoName }).lean<RepoChangeDocument[]>(),
    copyDiscColors(),
  ]);
  const changes = new Map(changeDocs.map((c) => [c.number, c] as [number, RepoChangeDocument]));
  const avatar = (login: string) => discAvatar(login, discColors);

  const out = new Map<number, Effective>();
  const build = (base: BaseIssue | null, change: RepoChangeDocument | undefined, number: number): Effective => {
    const f = change?.fields ?? {};
    // The body: the copy's text and front matter if it changed them, else the
    // snapshot's, with its due date moved to the copy's now.
    const parsed = base ? parseFrontmatter(base.body) : { frontmatter: {}, body: '' };
    const baseFm = { ...parsed.frontmatter };
    if (typeof baseFm.due_date === 'string') baseFm.due_date = shiftDay(baseFm.due_date, days);
    const fm = (f.frontmatter as Record<string, unknown> | undefined) ?? baseFm;
    const text = f.text ?? parsed.body;
    const body = f.frontmatter !== undefined || f.text !== undefined || !base ? serializeFrontmatter(fm, text) : serializeFrontmatter(baseFm, parsed.body);
    const state = f.state ?? base?.state ?? 'open';
    const closedAt = f.closed_at !== undefined ? (f.closed_at ? new Date(f.closed_at).toISOString() : null) : moved(base?.closed_at ?? null);
    const labels = (f.labels ?? base?.labels ?? []).map((l) => ({ name: l, color: colors.get(l) ?? 'cfd3d7' }));
    const assignees = (f.assignees ?? base?.assignees ?? []).map((login) => ({ login, avatar_url: avatar(login) }));
    const author = base?.user ?? DEMO_LOGINS.visitor;
    const createdAt = base ? moved(base.created_at)! : new Date(change!.created_at).toISOString();
    const updatedCandidates = [base ? moved(base.updated_at)! : createdAt, change ? new Date(change.updated_at).toISOString() : ''];
    return {
      raw: {
        id: issueId(repoName, number),
        node_id: `DEMO_${repoName}_${number}`,
        number,
        title: f.title ?? base?.title ?? '',
        body,
        state,
        state_reason: f.state_reason !== undefined ? f.state_reason : (base?.state_reason ?? null),
        labels,
        assignees,
        user: { login: author, avatar_url: avatar(author) },
        created_at: createdAt,
        updated_at: updatedCandidates.sort().at(-1)!,
        closed_at: state === 'closed' ? (closedAt ?? createdAt) : null,
        html_url: base?.html_url ?? `${repo.source_url}/issues/${number}`,
        repository_url: `https://api.github.com/repos/${repoName}`,
        comments: (base?.comments.length ?? 0) + (change?.comments.length ?? 0),
        sub_issues_summary: { total: 0, completed: 0, percent_completed: 0 },
      },
      subIssues: change?.sub_issues ?? base?.sub_issues ?? [],
    };
  };
  for (const base of await baseIssues(repoName)) out.set(base.number, build(base, changes.get(base.number), base.number));
  for (const change of changes.values()) if (change.created && !out.has(change.number)) out.set(change.number, build(null, change, change.number));
  for (const e of out.values()) {
    const children = e.subIssues.map((n) => out.get(n)).filter((c): c is Effective => Boolean(c));
    const completed = children.filter((c) => c.raw.state === 'closed').length;
    e.raw.sub_issues_summary = {
      total: children.length,
      completed,
      percent_completed: children.length ? Math.round((completed / children.length) * 100) : 0,
    };
  }
  return out;
}

class DemoGitHubError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'DemoGitHubError';
  }
}

function sortedNewestFirst(list: Effective[]): RawIssue[] {
  return list.map((e) => e.raw).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.number - a.number);
}

async function nextNumber(owner: string, name: string): Promise<number> {
  const all = await effectiveIssues(owner, name);
  return Math.max(0, ...all.keys()) + 1;
}

/**
 * GitHub refuses (422) an issue whose title or body is over its limits
 * (TEXT.issueTitle, TEXT.issueBody); the copy's task store does the same, so
 * a demo task can't grow past what a real one could.
 */
function assertIssueText(params: Record<string, unknown>): void {
  if (params.title !== undefined && String(params.title).length > TEXT.issueTitle) {
    throw new DemoGitHubError(422, 'Validation Failed: title is too long');
  }
  if (params.body !== undefined && String(params.body).length > TEXT.issueBody) {
    throw new DemoGitHubError(422, 'Validation Failed: body is too long');
  }
}

/** Splits an issue body into the copy's stored fields: the text and the front matter. */
function bodyFields(body: string): { text: string; frontmatter: Record<string, unknown> } {
  const { frontmatter, body: text } = parseFrontmatter(body);
  return { text, frontmatter };
}

/**
 * Answers the GitHub REST routes the inbox lib-gates use (lib/inbox/issues.ts)
 * for a curated repo, from the snapshot and this copy's changes. Throws an
 * error with `status: 404` where GitHub would.
 */
export async function demoIssuesRequest(route: string, params: Record<string, unknown>): Promise<{ data: unknown }> {
  const owner = String(params.owner);
  const name = String(params.repo);
  const repoName = `${owner}/${name}`;
  if (!(await baseRepo(owner, name))) throw new DemoGitHubError(404, 'Not Found');
  const n = params.issue_number !== undefined ? Number(params.issue_number) : null;
  const now = new Date();

  const all = await effectiveIssues(owner, name);
  const one = (num: number | null) => {
    const e = num !== null ? all.get(num) : undefined;
    if (!e) throw new DemoGitHubError(404, 'Not Found');
    return e;
  };

  switch (route) {
    case 'GET /repos/{owner}/{repo}/issues': {
      const state = (params.state as string | undefined) ?? 'open';
      const assignee = params.assignee as string | undefined;
      const labels = typeof params.labels === 'string' && params.labels ? params.labels.split(',').map((l) => l.trim()) : [];
      const perPage = Math.min(100, Number(params.per_page ?? 30) || 30);
      const page = Math.max(1, Number(params.page ?? 1) || 1);
      const list = sortedNewestFirst([...all.values()]).filter(
        (i) =>
          (state === 'all' || i.state === state) &&
          (!assignee || (assignee === 'none' ? i.assignees.length === 0 : assignee === '*' ? i.assignees.length > 0 : i.assignees.some((a) => a.login === assignee))) &&
          labels.every((l) => i.labels.some((x) => x.name === l)),
      );
      return { data: list.slice((page - 1) * perPage, page * perPage) };
    }
    case 'GET /repos/{owner}/{repo}/issues/{issue_number}':
      return { data: one(n).raw };
    case 'POST /repos/{owner}/{repo}/issues': {
      assertIssueText(params);
      for (let attempt = 0; attempt < 3; attempt++) {
        const number = await nextNumber(owner, name);
        try {
          await RepoChange.create({
            repo: repoName,
            number,
            created: true,
            fields: {
              title: String(params.title ?? ''),
              ...bodyFields(String(params.body ?? '')),
              state: 'open',
              state_reason: null,
              labels: (params.labels as string[] | undefined) ?? [],
              assignees: (params.assignees as string[] | undefined) ?? [],
            },
            created_at: now,
            updated_at: now,
          });
          return { data: (await effectiveIssues(owner, name)).get(number)!.raw };
        } catch (err) {
          if ((err as { code?: number }).code !== 11000) throw err;
        }
      }
      throw new DemoGitHubError(409, 'Could not number the new task');
    }
    case 'PATCH /repos/{owner}/{repo}/issues/{issue_number}': {
      assertIssueText(params);
      const e = one(n);
      const set: Record<string, unknown> = { updated_at: now };
      if (params.title !== undefined) set['fields.title'] = String(params.title);
      if (params.body !== undefined) {
        const { text, frontmatter } = bodyFields(String(params.body));
        set['fields.text'] = text;
        set['fields.frontmatter'] = frontmatter;
      }
      if (params.state !== undefined && params.state !== e.raw.state) {
        set['fields.state'] = params.state;
        set['fields.state_reason'] = params.state === 'closed' ? 'completed' : 'reopened';
        set['fields.closed_at'] = params.state === 'closed' ? now : null;
      }
      if (params.labels !== undefined) set['fields.labels'] = params.labels;
      if (params.assignees !== undefined) set['fields.assignees'] = params.assignees;
      await RepoChange.updateOne(
        { repo: repoName, number: e.raw.number },
        { $set: set, $setOnInsert: { created: false, comments: [], created_at: now } },
        { upsert: true },
      );
      return { data: (await effectiveIssues(owner, name)).get(e.raw.number)!.raw };
    }
    case 'GET /repos/{owner}/{repo}/issues/{issue_number}/parent': {
      const child = one(n).raw.number;
      const parent = [...all.values()].find((e) => e.subIssues.includes(child));
      if (!parent) throw new DemoGitHubError(404, 'Not Found');
      return { data: parent.raw };
    }
    case 'GET /repos/{owner}/{repo}/issues/{issue_number}/sub_issues': {
      const parent = one(n);
      return { data: parent.subIssues.map((c) => all.get(c)?.raw).filter(Boolean) };
    }
    case 'POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues':
    case 'DELETE /repos/{owner}/{repo}/issues/{issue_number}/sub_issue': {
      const parent = one(n);
      const child = numberFromId(repoName, Number(params.sub_issue_id));
      if (child === null || !all.has(child) || child === parent.raw.number) throw new DemoGitHubError(404, 'Not Found');
      const adding = route.startsWith('POST');
      const setList = async (num: number, list: number[]) =>
        RepoChange.updateOne(
          { repo: repoName, number: num },
          { $set: { sub_issues: list, updated_at: now }, $setOnInsert: { created: false, fields: {}, comments: [], created_at: now } },
          { upsert: true },
        );
      if (adding) {
        // A task has one parent: move it from any other.
        for (const other of all.values()) {
          if (other.raw.number !== parent.raw.number && other.subIssues.includes(child)) {
            await setList(other.raw.number, other.subIssues.filter((c) => c !== child));
          }
        }
        await setList(parent.raw.number, [...parent.subIssues.filter((c) => c !== child), child]);
      } else {
        await setList(parent.raw.number, parent.subIssues.filter((c) => c !== child));
      }
      return { data: parent.raw };
    }
    default:
      throw new DemoGitHubError(404, `The demo has no answer for ${route}`);
  }
}

/** "My Inbox": open tasks assigned to `login` across the repos linked to this copy's projects (GitHub search's item shape). */
export async function demoAssignedIssues(login: string, repos: Array<{ owner: string; name: string }>): Promise<RawIssue[]> {
  const items: RawIssue[] = [];
  for (const r of repos) {
    if (!(await baseRepo(r.owner, r.name))) continue;
    for (const e of (await effectiveIssues(r.owner, r.name)).values()) {
      if (e.raw.state === 'open' && e.raw.assignees.some((a) => a.login === login)) items.push(e.raw);
    }
  }
  return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

// ── Import ───────────────────────────────────────────────────────────────────

/**
 * The import probe's answer for a curated repo (the fields /api/github/import/preview
 * sends, without the project-side ones), read from its snapshot. Null when it isn't one.
 */
export async function demoImportPreview(owner: string, name: string) {
  const repo = await baseRepo(owner, name);
  if (!repo) return null;
  const tree = await demoTree(owner, name);
  const readme_present = tree.entries.some((e) => e.type === 'blob' && e.path.toLowerCase() === 'readme.md');
  let yml_status: 'exists_valid' | 'exists_malformed' | 'missing' = 'missing';
  let yml_classification: string | undefined;
  let yml_sections: Array<{ name: string; path: string; render: string }> | undefined;
  let yml_errors: YmlProblem[] | undefined;
  const yml = await demoBlob(owner, name, '.team-sync.yml');
  if (yml) {
    const { config, errors } = parseAndValidate(yml.content);
    const errorRows = errors.filter((e) => e.severity === 'error');
    if (errorRows.length > 0 || !config) {
      yml_status = 'exists_malformed';
      // Never the validator's message (lib/yml-problem-text.ts).
      yml_errors = toYmlProblems(errorRows);
    } else {
      yml_status = 'exists_valid';
      yml_classification = config.classification;
      yml_sections = (config.sections ?? []).map((s) => ({ name: s.name, path: s.path, render: s.render }));
    }
  }
  const depthOne = tree.entries.filter((e) => !e.path.includes('/')).map((e) => ({ path: e.path, type: e.type }));
  return {
    owner,
    name,
    default_branch: repo.default_branch,
    app_installed: true,
    access: true,
    can_push: false,
    repo_description: repo.description,
    readme_present,
    yml_status,
    ...(yml_classification !== undefined ? { yml_classification } : {}),
    ...(yml_sections !== undefined ? { yml_sections } : {}),
    ...(yml_errors !== undefined ? { yml_errors } : {}),
    detected_sections: detectSections({ tree_entries: depthOne }),
    heuristic_classification: heuristicClassification({ tree_entries: depthOne }),
  };
}
