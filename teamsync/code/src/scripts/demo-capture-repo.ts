/**
 * Captures a public GitHub repo as a demo snapshot (spec R2-1), for the
 * demo copy's "Import from GitHub" catalog. Run by an operator, never by the
 * app:
 *
 *   pnpm exec tsx src/scripts/demo-capture-repo.ts <owner>/<name> [--issues N]
 *
 * It reads through the GitHub CLI's existing sign-in (`gh api`) and only reads
 * public data. It refuses a repo without a permissive licence, and keeps the
 * LICENSE file in the snapshot.
 *
 * Bounds: the whole tree (paths and sizes); contents for text files up to
 * 100 KB, at most 400 files (markdown first); the latest N issues (default
 * 100, at most 200; pull requests excluded). An issue keeps its title,
 * labels, state, dates and author handle. Its body and comments are its
 * authors' and not under the repo's licence, so the snapshot links to the
 * original instead of copying the discussion.
 *
 * Writes src/demo/repos/public/<owner>__<name>.json.gz.
 */
import { execFileSync } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { gzipSync } from 'zlib';
import { cleanPublicSnapshot } from '../demo/repos/public-clean';
import { SNAPSHOT_FORMAT, type RepoSnapshot, type SnapshotFile, type SnapshotIssue } from '../demo/repos/types';

const PERMISSIVE = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'CC0-1.0', 'CC-BY-4.0', 'Unlicense']);
const MAX_FILE_BYTES = 100 * 1024;
const MAX_FILES = 400;
const TEXT_EXT = /\.(md|mdx|markdown|txt|ts|tsx|js|jsx|mjs|cjs|json|ya?ml|toml|css|scss|html|svg|sh|gitignore|npmrc|editorconfig|prettierrc)$/i;
const TEXT_NAMES = /^(LICENSE|LICENCE|COPYING|README|CHANGELOG|CONTRIBUTING)(\.[a-z]+)?$/i;

function gh(args: string[]): unknown {
  const out = execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out);
}

function isText(p: string): boolean {
  return TEXT_EXT.test(p) || TEXT_NAMES.test(path.posix.basename(p));
}

function main(): void {
  const [slug, ...rest] = process.argv.slice(2);
  const issuesWanted = Math.min(200, Number(rest[rest.indexOf('--issues') + 1]) || 100);
  if (!slug || !/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new Error('usage: demo-capture-repo.ts <owner>/<name> [--issues N]');
  const [owner, name] = slug.split('/');

  const repo = gh([`repos/${owner}/${name}`]) as {
    private: boolean;
    description: string | null;
    default_branch: string;
    html_url: string;
    license: { spdx_id: string } | null;
  };
  if (repo.private) throw new Error('Refusing: not a public repo');
  const spdx = repo.license?.spdx_id ?? '';
  if (!PERMISSIVE.has(spdx)) throw new Error(`Refusing: licence "${spdx || 'none'}" is not on the permissive list`);
  const capturedAt = new Date().toISOString();

  const tree = gh([`repos/${owner}/${name}/git/trees/${repo.default_branch}?recursive=1`]) as {
    tree: Array<{ path: string; type: string; sha: string; size?: number }>;
    truncated: boolean;
  };
  const blobs = tree.tree.filter((e) => e.type === 'blob');
  const licensePath = blobs.find((e) => /^(LICENSE|LICENCE|COPYING)(\.[a-z]+)?$/i.test(e.path))?.path;
  if (!licensePath) throw new Error('Refusing: no LICENSE file at the root');

  const wanted = blobs
    .filter((e) => isText(e.path) && (e.size ?? 0) <= MAX_FILE_BYTES)
    .sort((a, b) => {
      const rank = (p: string) => (p === licensePath ? 0 : /\.mdx?$/i.test(p) ? 1 : TEXT_NAMES.test(path.posix.basename(p)) ? 2 : 3);
      return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path);
    })
    .slice(0, MAX_FILES);
  const withContent = new Set(wanted.map((e) => e.path));

  const files: SnapshotFile[] = [];
  for (const entry of blobs) {
    const file: SnapshotFile = { path: entry.path, size: entry.size ?? 0, sha: entry.sha };
    if (withContent.has(entry.path)) {
      const blob = gh([`repos/${owner}/${name}/git/blobs/${entry.sha}`]) as { content: string; encoding: string };
      file.content = Buffer.from(blob.content, blob.encoding === 'base64' ? 'base64' : 'utf8').toString('utf8');
    }
    files.push(file);
  }

  const labels = (gh([`repos/${owner}/${name}/labels?per_page=100`]) as Array<{ name: string; color: string; description: string | null }>).map(
    (l) => ({ name: l.name, color: l.color, ...(l.description ? { description: l.description } : {}) }),
  );

  const issues: SnapshotIssue[] = [];
  for (let page = 1; issues.length < issuesWanted && page <= 20; page++) {
    const batch = gh([`repos/${owner}/${name}/issues?state=all&sort=created&direction=desc&per_page=100&page=${page}`]) as Array<{
      number: number;
      title: string;
      state: 'open' | 'closed';
      state_reason: SnapshotIssue['state_reason'];
      labels: Array<{ name: string }>;
      assignees: Array<{ login: string }>;
      user: { login: string } | null;
      created_at: string;
      updated_at: string;
      closed_at: string | null;
      html_url: string;
      pull_request?: unknown;
    }>;
    if (batch.length === 0) break;
    for (const i of batch) {
      if (i.pull_request || issues.length >= issuesWanted) continue;
      issues.push({
        number: i.number,
        title: i.title,
        body: `Captured from [${owner}/${name}#${i.number}](${i.html_url}). The full discussion is on GitHub.`,
        state: i.state,
        state_reason: i.state_reason ?? null,
        labels: i.labels.map((l) => l.name),
        assignees: i.assignees.map((a) => a.login),
        user: i.user?.login ?? 'ghost',
        created_at: i.created_at,
        updated_at: i.updated_at,
        closed_at: i.closed_at,
        comments: [],
        sub_issues: [],
        html_url: i.html_url,
      });
    }
  }

  // No third-party texts, test or spam issues, or real logins (demo/repos/public-clean.ts).
  const snapshot: RepoSnapshot = cleanPublicSnapshot({
    format: SNAPSHOT_FORMAT,
    kind: 'public',
    owner,
    name,
    description: repo.description ?? '',
    default_branch: repo.default_branch,
    source_url: repo.html_url,
    license: { spdx, path: licensePath },
    captured_at: capturedAt,
    files,
    labels,
    issues,
  });
  const json = JSON.stringify(snapshot);
  const out = path.resolve(__dirname, '..', 'demo', 'repos', 'public', `${owner}__${name}.json.gz`);
  mkdirSync(path.dirname(out), { recursive: true });
  const gz = gzipSync(json, { level: 9 });
  writeFileSync(out, gz);
  console.log(
    `${owner}/${name}: ${snapshot.files.length} paths (${withContent.size} with content${tree.truncated ? ', tree truncated by GitHub' : ''}), ` +
      `${snapshot.issues.length} issues, ${labels.length} labels; ${(json.length / 1024).toFixed(0)} KB JSON, ${(gz.length / 1024).toFixed(0)} KB gzipped`,
  );
}

main();
