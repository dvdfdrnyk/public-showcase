/**
 * write.ts test scaffolding — Plan 12-01 ships `it.todo` placeholders per
 * RESEARCH Q19 (test contracts visible before implementation tests land).
 * Real test bodies will be filled in by Plan 12-02's route work + a follow-up
 * unit-test wave.
 *
 * D-NEW-12-A coverage MUST appear here so the contract for `suppressAudit`
 * can't drift between Wave 1 (this plan) and Wave 2 (Plan 12-02 rename
 * handler).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import type { Octokit } from '@octokit/rest';
import type { AccountDocument } from '@/models/Account';

// pullAndMerge's side effects outside GitHub: audit rows, cache invalidation,
// and the GitHub App (bot) Octokit for the MERGE commit.
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn() }));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn() }));
vi.mock('@/models/RepoCache', () => ({ default: { updateOne: vi.fn() } }));
vi.mock('@/lib/github-app', () => ({ getInstallationOctokit: vi.fn() }));

import {
  TEAM_SYNC_BOT_AUTHOR,
  ConflictMarkersPresentError,
  RemoteDivergedError,
  pullAndMerge,
} from './write';
import { recordAudit } from '@/lib/audit';
import { getInstallationOctokit } from '@/lib/github-app';

// ─────────────────────────────────────────────────────────────────────────────
// In-memory fake of the GitHub git endpoints pullAndMerge uses. Trees are flat
// (path → blob sha); blob shas are real git blob shas.
// ─────────────────────────────────────────────────────────────────────────────

interface FakeCommit {
  tree: string;
  parents: string[];
  message: string;
  createdBy: 'user' | 'bot';
  author?: { name: string; email: string };
}

function gitBlobSha(content: string): string {
  const buf = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

function makeFakeRepo() {
  const blobs = new Map<string, string>();
  const trees = new Map<string, Record<string, string>>();
  const commits = new Map<string, FakeCommit>();
  const refs = new Map<string, string>();
  let counter = 0;
  const writes: string[] = [];

  function putBlob(content: string): string {
    const sha = gitBlobSha(content);
    blobs.set(sha, content);
    return sha;
  }
  function putTree(entries: Record<string, string>): string {
    const sha = `tree${++counter}`.padEnd(40, '0');
    trees.set(sha, { ...entries });
    return sha;
  }
  function putCommit(c: FakeCommit): string {
    const sha = `commit${++counter}`.padEnd(40, '0');
    commits.set(sha, c);
    return sha;
  }
  /** Seed helper: commit `files` on top of `parent` (no octokit involved). */
  function seedCommit(parent: string | null, files: Record<string, string>): string {
    const base = parent ? trees.get(commits.get(parent)!.tree)! : {};
    const entries = { ...base };
    for (const [p, content] of Object.entries(files)) entries[p] = putBlob(content);
    return putCommit({
      tree: putTree(entries),
      parents: parent ? [parent] : [],
      message: 'seed',
      createdBy: 'user',
    });
  }
  function fileAt(commitSha: string, path: string): string | undefined {
    const blobSha = trees.get(commits.get(commitSha)!.tree)![path];
    return blobSha ? blobs.get(blobSha) : undefined;
  }
  /** Commits reachable from `head` (first-parent walk) that changed `path`. */
  function pathHistory(head: string, path: string): string[] {
    const out: string[] = [];
    let cur: string | undefined = head;
    while (cur) {
      const c: FakeCommit = commits.get(cur)!;
      const parent = c.parents[0];
      const mine = trees.get(c.tree)![path];
      const theirs = parent ? trees.get(commits.get(parent)!.tree)![path] : undefined;
      if (mine !== theirs) out.push(cur);
      cur = parent;
    }
    return out;
  }

  function client(identity: 'user' | 'bot'): Octokit {
    const request = vi.fn(async (route: string, p: Record<string, unknown>) => {
      const resolveRef = (ref: string) => refs.get(ref) ?? ref;
      switch (route) {
        case 'GET /repos/{owner}/{repo}/git/ref/heads/{branch}':
          return { data: { object: { sha: refs.get(p.branch as string) } } };
        case 'GET /repos/{owner}/{repo}/contents/{path}': {
          const commitSha = resolveRef(p.ref as string);
          const blobSha = trees.get(commits.get(commitSha)!.tree)![p.path as string];
          if (!blobSha) throw Object.assign(new Error('Not Found'), { status: 404 });
          return {
            data: {
              sha: blobSha,
              content: Buffer.from(blobs.get(blobSha)!, 'utf8').toString('base64'),
              encoding: 'base64',
            },
          };
        }
        case 'GET /repos/{owner}/{repo}/commits':
          return {
            data: pathHistory(resolveRef(p.sha as string), p.path as string).map((sha) => ({
              sha,
              commit: { tree: { sha: commits.get(sha)!.tree } },
            })),
          };
        case 'GET /repos/{owner}/{repo}/git/commits/{sha}':
          return { data: { sha: p.sha, tree: { sha: commits.get(p.sha as string)!.tree } } };
        case 'POST /repos/{owner}/{repo}/git/blobs':
          writes.push(route);
          return {
            data: { sha: putBlob(Buffer.from(p.content as string, 'base64').toString('utf8')) },
          };
        case 'POST /repos/{owner}/{repo}/git/trees': {
          writes.push(route);
          const entries = { ...(trees.get(p.base_tree as string) ?? {}) };
          for (const e of p.tree as Array<{ path: string; sha: string }>) entries[e.path] = e.sha;
          return { data: { sha: putTree(entries) } };
        }
        case 'POST /repos/{owner}/{repo}/git/commits': {
          writes.push(route);
          const sha = putCommit({
            tree: p.tree as string,
            parents: p.parents as string[],
            message: p.message as string,
            createdBy: identity,
            author: p.author as FakeCommit['author'],
          });
          return { data: { sha } };
        }
        case 'PATCH /repos/{owner}/{repo}/git/refs/heads/{branch}':
          writes.push(route);
          refs.set(p.branch as string, p.sha as string);
          return { data: {} };
        default:
          throw new Error(`fake octokit: unhandled route ${route}`);
      }
    });
    return { request } as unknown as Octokit;
  }

  return { refs, commits, writes, seedCommit, fileAt, client };
}

const fakeAccount = { _id: 'acct-1' } as unknown as AccountDocument;

describe('write.ts — Plan 12-01 contract surface', () => {
  it('exports TEAM_SYNC_BOT_AUTHOR with the locked identity (RESEARCH Q14)', () => {
    expect(TEAM_SYNC_BOT_AUTHOR.name).toBe('team-sync');
    expect(TEAM_SYNC_BOT_AUTHOR.email).toBe('noreply@teamsync.example.com');
    expect(TEAM_SYNC_BOT_AUTHOR.githubLogin).toBe('teamsync-app[bot]');
  });

  it('exposes ConflictMarkersPresentError as an Error subclass', () => {
    const e = new ConflictMarkersPresentError('docs/example.md');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ConflictMarkersPresentError');
    expect(e.path).toBe('docs/example.md');
    expect(e.message).toContain('docs/example.md');
  });

  it('exposes RemoteDivergedError as an Error subclass', () => {
    const e = new RemoteDivergedError('docs/example.md', 'abc123');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('RemoteDivergedError');
    expect(e.path).toBe('docs/example.md');
    expect(e.remoteSha).toBe('abc123');
  });

  describe('commitAndPush', () => {
    it.todo('rejects content with conflict markers BEFORE any GitHub call (D-09)');
    it.todo('PUTs Contents API with base64-encoded content + branch (RESEARCH Q4)');
    it.todo('forwards sha for updates; omits sha for creates');
    it.todo('throws RemoteDivergedError on 409 / sha-mismatch from GitHub');
    it.todo('invalidates RepoCache row on success (D-04)');
    it.todo('emits exactly one git_commit_pushed audit on success (D-22 + Q12)');
  });

  describe('pullAndMerge', () => {
    const PATH = 'docs/notes.md';
    const ANCESTOR = 'title\nalpha\nbeta\ngamma\ndelta\nend\n';
    const REMOTE = 'title\nalpha\nbeta\ngamma\nDELTA (remote edit)\nend\n';
    const USER = 'TITLE (user edit)\nalpha\nbeta\ngamma\ndelta\nend\n';
    const MERGED = 'TITLE (user edit)\nalpha\nbeta\ngamma\nDELTA (remote edit)\nend\n';

    function setup() {
      const repo = makeFakeRepo();
      // base: the commit the user opened the file at; remote: an edit made on
      // GitHub since, which is now the branch head.
      const base = repo.seedCommit(null, { [PATH]: ANCESTOR, 'other.md': 'untouched\n' });
      const remote = repo.seedCommit(base, { [PATH]: REMOTE });
      repo.refs.set('main', remote);
      const user = repo.client('user');
      const bot = repo.client('bot');
      (getInstallationOctokit as ReturnType<typeof vi.fn>).mockResolvedValue(bot);
      return { repo, base, remote, user };
    }

    beforeEach(() => {
      vi.mocked(recordAudit).mockClear();
    });

    it('clean merge commits the MERGED content (remote + user edits) as a two-parent merge commit (D-07)', async () => {
      const { repo, base, remote, user } = setup();

      const result = await pullAndMerge({
        owner: 'acme',
        name: 'docs',
        path: PATH,
        branch: 'main',
        userContent: USER,
        ancestorContent: ANCESTOR,
        ancestorSha: gitBlobSha(ANCESTOR),
        message: 'docs(docs/notes.md): update via team-sync',
        octokit: user,
        account: fakeAccount,
      });

      expect(result.status).toBe('merged');
      const head = repo.refs.get('main')!;
      expect(result.mergeCommitSha).toBe(head);

      // The branch now holds BOTH edits — the remote edit is not reverted.
      expect(repo.fileAt(head, PATH)).toBe(MERGED);
      expect(repo.fileAt(head, 'other.md')).toBe('untouched\n');
      expect(result.mergedContent).toBe(MERGED);
      expect(result.mergedBlobSha).toBe(gitBlobSha(MERGED));

      // Bot MERGE commit: two parents [user CONTENT commit, remote head].
      const merge = repo.commits.get(head)!;
      expect(merge.parents).toHaveLength(2);
      expect(merge.parents[1]).toBe(remote);
      expect(merge.createdBy).toBe('bot');
      expect(merge.message).toBe('Merge remote changes via team-sync auto-resolve');
      expect(merge.author).toMatchObject({
        name: TEAM_SYNC_BOT_AUTHOR.name,
        email: TEAM_SYNC_BOT_AUTHOR.email,
      });

      // User CONTENT commit: the user's edit on top of the commit they started from.
      const content = repo.commits.get(merge.parents[0])!;
      expect(content.createdBy).toBe('user');
      expect(content.parents).toEqual([base]);
      expect(content.message).toBe('docs(docs/notes.md): update via team-sync');
      expect(repo.fileAt(merge.parents[0], PATH)).toBe(USER);

      expect(recordAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'merge_resolved_via_autopull', merge_sha: head }),
      );
    });

    it('still commits the merged content on top of the remote head when the starting commit is not found', async () => {
      const { repo, remote, user } = setup();

      const result = await pullAndMerge({
        owner: 'acme',
        name: 'docs',
        path: PATH,
        branch: 'main',
        userContent: USER,
        ancestorContent: ANCESTOR,
        ancestorSha: 'f'.repeat(40), // matches no commit in the path's history
        octokit: user,
        account: fakeAccount,
      });

      expect(result.status).toBe('merged');
      const head = repo.refs.get('main')!;
      expect(repo.fileAt(head, PATH)).toBe(MERGED);
      expect(repo.commits.get(head)!.parents).toEqual([remote]);
    });

    it('unclean merge returns marked content WITHOUT committing and emits text_conflict_unresolved (D-09)', async () => {
      const { repo, remote, user } = setup();

      const result = await pullAndMerge({
        owner: 'acme',
        name: 'docs',
        path: PATH,
        branch: 'main',
        userContent: 'title\nalpha\nbeta\ngamma\nDELTA (user edit)\nend\n',
        ancestorContent: ANCESTOR,
        ancestorSha: gitBlobSha(ANCESTOR),
        octokit: user,
        account: fakeAccount,
      });

      expect(result.status).toBe('conflict');
      expect(result.conflictCount).toBe(1);
      expect(result.mergedContent).toContain('<<<<<<< yours\nDELTA (user edit)\n=======\nDELTA (remote edit)\n>>>>>>> theirs');
      expect(repo.writes).toEqual([]);
      expect(repo.refs.get('main')).toBe(remote);
      expect(recordAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'text_conflict_unresolved', conflict_count: 1 }),
      );
    });
  });

  describe('deleteFile', () => {
    it.todo('DELETEs via Contents API + invalidates cache');
    it.todo('emits git_file_deleted by default');
    it.todo('SUPPRESSES git_file_deleted when suppressAudit === true (D-NEW-12-A)');
  });
});
