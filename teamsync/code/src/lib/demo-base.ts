import { createHash } from 'crypto';
import { existsSync, readFileSync, readdirSync } from 'fs';
import path from 'path';
import { gunzipSync } from 'zlib';
import type { Db } from 'mongodb';
import { connectDemoDatabase, demoConnection } from './demo-db';
import { SAMPLE_REPOS } from '@/demo/repos/sample';
import type { RepoSnapshot, SnapshotIssue } from '@/demo/repos/types';
import { DEMO_MEMORY_REGISTRY, type MemoryRegistrySnapshot } from '@/demo/memory/registry';

/**
 * `demo_base`: the demo copy's shared, read-only repo snapshots (spec R2-1)
 * and its sample memory library (the Memory page).
 * One database for every code, loaded from the bundled snapshots (the sample
 * repos in src/demo/repos/sample/, the captured public ones in
 * src/demo/repos/public/, the memory library in src/demo/memory/) the first
 * time the demo copy needs it, and loaded again only when the snapshots
 * change (a hash of them all, kept in `meta`).
 * A load writes the new rows beside the old under the new hash, switches
 * `meta`, then removes the old rows, so a reader never sees half a load.
 *
 * Collections: meta, repos, repo_files, repo_issues, memory_files.
 */

export const DEMO_BASE_DB = 'demo_base';

/** Where the captured public snapshots are (DEMO_REPOS_DIR overrides, for the container). */
function publicDir(): string {
  return process.env.DEMO_REPOS_DIR ?? path.join(process.cwd(), 'src', 'demo', 'repos', 'public');
}

/** Every bundled snapshot: the sample repos, then the public ones. */
export function bundledSnapshots(): RepoSnapshot[] {
  const dir = publicDir();
  const captured = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.json.gz'))
        .sort()
        .map((f) => JSON.parse(gunzipSync(readFileSync(path.join(dir, f))).toString('utf8')) as RepoSnapshot)
    : [];
  return [...SAMPLE_REPOS, ...captured];
}

/** The bundled sample memory library: a snapshot of its registry repo (src/demo/memory/). */
export function bundledMemoryRegistry(): MemoryRegistrySnapshot {
  return DEMO_MEMORY_REGISTRY;
}

/** The version of a set of snapshots: a hash of the repos and the memory library together. */
export function snapshotVersion(repos: RepoSnapshot[], memory: MemoryRegistrySnapshot): string {
  return createHash('sha256').update(JSON.stringify({ repos, memory })).digest('hex').slice(0, 16);
}

export interface BaseRepo {
  _id: string;
  v: string;
  kind: RepoSnapshot['kind'];
  owner: string;
  name: string;
  description: string;
  default_branch: string;
  source_url: string;
  license: RepoSnapshot['license'];
  captured_at: Date;
  labels: RepoSnapshot['labels'];
}

export interface BaseFile {
  v: string;
  repo: string;
  path: string;
  size: number;
  sha: string;
  content?: string;
}

export interface BaseIssue extends Omit<SnapshotIssue, 'created_at' | 'updated_at' | 'closed_at' | 'comments'> {
  v: string;
  repo: string;
  created_at: Date;
  updated_at: Date;
  closed_at: Date | null;
  comments: Array<{ id: number; user: string; body: string; created_at: Date; updated_at: Date }>;
}

/** One file of the sample memory library's registry repo. */
export interface BaseMemoryFile {
  v: string;
  path: string;
  size: number;
  sha: string;
  content?: string;
}

const HOLDER = Symbol.for('teamsync.demo-base');

function baseDb(): Db {
  return demoConnection().getClient().db(DEMO_BASE_DB);
}

async function load(): Promise<string> {
  await connectDemoDatabase();
  const snapshots = bundledSnapshots();
  const memory = bundledMemoryRegistry();
  const v = snapshotVersion(snapshots, memory);
  const db = baseDb();
  const meta = await db.collection<{ _id: string; v: string }>('meta').findOne({ _id: 'manifest' });
  if (meta?.v === v) return v;

  const repos: BaseRepo[] = [];
  const files: BaseFile[] = [];
  const issues: BaseIssue[] = [];
  for (const s of snapshots) {
    const repo = `${s.owner}/${s.name}`;
    repos.push({
      _id: `${v}:${repo}`,
      v,
      kind: s.kind,
      owner: s.owner,
      name: s.name,
      description: s.description,
      default_branch: s.default_branch,
      source_url: s.source_url,
      license: s.license,
      captured_at: new Date(s.captured_at),
      labels: s.labels,
    });
    for (const f of s.files) files.push({ v, repo, ...f });
    for (const i of s.issues) {
      issues.push({
        ...i,
        v,
        repo,
        created_at: new Date(i.created_at),
        updated_at: new Date(i.updated_at),
        closed_at: i.closed_at ? new Date(i.closed_at) : null,
        comments: i.comments.map((c) => ({ ...c, created_at: new Date(c.created_at), updated_at: new Date(c.updated_at) })),
      });
    }
  }
  const memoryFiles: BaseMemoryFile[] = memory.files.map((f) => ({ v, ...f }));
  await db.collection('repo_files').createIndex({ v: 1, repo: 1, path: 1 }, { unique: true });
  await db.collection('repo_issues').createIndex({ v: 1, repo: 1, number: 1 }, { unique: true });
  await db.collection('memory_files').createIndex({ v: 1, path: 1 }, { unique: true });
  await db.collection('repos').deleteMany({ v });
  await db.collection('repo_files').deleteMany({ v });
  await db.collection('repo_issues').deleteMany({ v });
  await db.collection('memory_files').deleteMany({ v });
  if (repos.length) await db.collection<BaseRepo>('repos').insertMany(repos);
  if (files.length) await db.collection<BaseFile>('repo_files').insertMany(files);
  if (issues.length) await db.collection<BaseIssue>('repo_issues').insertMany(issues);
  if (memoryFiles.length) await db.collection<BaseMemoryFile>('memory_files').insertMany(memoryFiles);
  await db.collection<{ _id: string; v: string; loaded_at: Date }>('meta').updateOne(
    { _id: 'manifest' },
    { $set: { v, loaded_at: new Date() } },
    { upsert: true },
  );
  for (const name of ['repos', 'repo_files', 'repo_issues', 'memory_files']) await db.collection(name).deleteMany({ v: { $ne: v } });
  return v;
}

/** Loads demo_base if needed (once per process); resolves to the current snapshot version. */
export function demoBaseVersion(): Promise<string> {
  const g = globalThis as typeof globalThis & { [HOLDER]?: Promise<string> };
  if (!g[HOLDER]) {
    g[HOLDER] = load().catch((err) => {
      delete g[HOLDER];
      throw err;
    });
  }
  return g[HOLDER];
}

/** Forgets the loaded version, so the next use checks again (tests). */
export function forgetDemoBase(): void {
  delete (globalThis as typeof globalThis & { [HOLDER]?: Promise<string> })[HOLDER];
}

/** The curated repos, for the import picker. */
export async function baseRepos(): Promise<BaseRepo[]> {
  const v = await demoBaseVersion();
  return baseDb().collection<BaseRepo>('repos').find({ v }).sort({ kind: 1, owner: 1, name: 1 }).toArray();
}

/** One curated repo, or null when it isn't one. */
export async function baseRepo(owner: string, name: string): Promise<BaseRepo | null> {
  const v = await demoBaseVersion();
  return baseDb().collection<BaseRepo>('repos').findOne({ _id: `${v}:${owner}/${name}` });
}

/** A repo's files (every path; content where the snapshot has it). */
export async function baseFiles(repo: string, options: { withContent?: boolean } = {}): Promise<BaseFile[]> {
  const v = await demoBaseVersion();
  return baseDb()
    .collection<BaseFile>('repo_files')
    .find({ v, repo }, options.withContent ? {} : { projection: { content: 0 } })
    .sort({ path: 1 })
    .toArray();
}

/** One file of a repo, or null. */
export async function baseFile(repo: string, filePath: string): Promise<BaseFile | null> {
  const v = await demoBaseVersion();
  return baseDb().collection<BaseFile>('repo_files').findOne({ v, repo, path: filePath });
}

/** A repo's issues, as captured (no copy's changes, no date move). */
export async function baseIssues(repo: string): Promise<BaseIssue[]> {
  const v = await demoBaseVersion();
  return baseDb().collection<BaseIssue>('repo_issues').find({ v, repo }).sort({ number: -1 }).toArray();
}

/** Every file of the sample memory library (the Memory page, lib/memory-registry/demo.ts). */
export async function baseMemoryFiles(): Promise<BaseMemoryFile[]> {
  const v = await demoBaseVersion();
  return baseDb().collection<BaseMemoryFile>('memory_files').find({ v }).sort({ path: 1 }).toArray();
}
