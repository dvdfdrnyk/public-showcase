/**
 * The 13 handlers that used to pass an unchecked `[id]` / `[threadId]` to the
 * database (findById → CastError → an unhandled 500): each now checks the id
 * strictly (24 hex, mongoose.isObjectIdOrHexString) first, and answers a
 * malformed one exactly as it answers an id that names nothing: 404 with its
 * own not-found error. No database read and no GitHub call happens first.
 *
 * The models and GitHub lib-gates are stubs that fail the test if reached.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  reached: [] as string[],
}));

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, { _id: '507f1f77bcf86cd799439011', name: 'Member', role: 'member' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

function trap(name: string) {
  return (..._args: unknown[]) => {
    h.reached.push(name);
    throw new Error(`${name} must not run for a malformed id`);
  };
}
vi.mock('@/models/Project', () => ({
  default: { findById: trap('Project.findById'), findOne: trap('Project.findOne'), exists: trap('Project.exists') },
}));
vi.mock('@/models/Update', () => ({
  default: { findById: trap('Update.findById'), findByIdAndDelete: trap('Update.findByIdAndDelete') },
}));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: trap('hasGitHubToken') }));
vi.mock('@/lib/github-app', () => ({
  withFreshToken: trap('withFreshToken'),
  checkRepoAccess: trap('checkRepoAccess'),
  checkAppInstalledOnRepo: trap('checkAppInstalledOnRepo'),
  getRepoFileContent: trap('getRepoFileContent'),
  putRepoFileContents: trap('putRepoFileContents'),
}));
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: trap('rateLimitResponse') }));

/** Not 24 hex: a word, 12 characters (which older checks took for an id), 24 non-hex, 23 and 25 hex. */
const BAD_IDS = ['not-an-id', 'abcdefghijkl', '0123456789ab', 'z'.repeat(24), 'a'.repeat(23), 'a'.repeat(25)];

function req(method: string, url: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

const SHA = 'a'.repeat(40);
const CASES: Array<{
  name: string;
  load: () => Promise<Handler>;
  method: string;
  path: string;
  body?: unknown;
  param?: 'id' | 'threadId';
  error: string;
}> = [
  { name: 'POST github/check-access', load: async () => (await import('./github/check-access/route')).POST as Handler, method: 'POST', path: 'github/check-access', error: 'project_not_found' },
  {
    name: 'POST github/link',
    load: async () => (await import('./github/link/route')).POST as Handler,
    method: 'POST',
    path: 'github/link',
    body: { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files: [] },
    error: 'project_not_found',
  },
  { name: 'GET repo/file', load: async () => (await import('./repo/file/route')).GET as Handler, method: 'GET', path: 'repo/file?path=docs/readme.md', error: 'not_found' },
  { name: 'PUT repo/file/write', load: async () => (await import('./repo/file/write/route')).PUT as Handler, method: 'PUT', path: 'repo/file/write', body: { path: 'docs/a.md', content: 'x', sha: SHA }, error: 'project_not_found' },
  { name: 'POST repo/file/write', load: async () => (await import('./repo/file/write/route')).POST as Handler, method: 'POST', path: 'repo/file/write', body: { path: 'docs/a.md', content: 'x' }, error: 'project_not_found' },
  { name: 'PATCH repo/file/write', load: async () => (await import('./repo/file/write/route')).PATCH as Handler, method: 'PATCH', path: 'repo/file/write', body: { old_path: 'docs/a.md', new_path: 'docs/b.md' }, error: 'project_not_found' },
  { name: 'DELETE repo/file/write', load: async () => (await import('./repo/file/write/route')).DELETE as Handler, method: 'DELETE', path: 'repo/file/write', body: { path: 'docs/a.md', sha: SHA }, error: 'project_not_found' },
  {
    name: 'POST repo/merge',
    load: async () => (await import('./repo/merge/route')).POST as Handler,
    method: 'POST',
    path: 'repo/merge',
    body: { path: 'docs/a.md', local_content: 'a', ancestor_content: 'b', base_sha: SHA },
    error: 'project_not_found',
  },
  { name: 'GET repo/paths', load: async () => (await import('./repo/paths/route')).GET as Handler, method: 'GET', path: 'repo/paths', error: 'not_found' },
  { name: 'GET repo/permissions', load: async () => (await import('./repo/permissions/route')).GET as Handler, method: 'GET', path: 'repo/permissions', error: 'project_not_found' },
  { name: 'POST repo/refresh', load: async () => (await import('./repo/refresh/route')).POST as Handler, method: 'POST', path: 'repo/refresh?force=true', error: 'not_found' },
  { name: 'GET repo/structure', load: async () => (await import('./repo/structure/route')).GET as Handler, method: 'GET', path: 'repo/structure', error: 'not_found' },
  {
    name: 'DELETE /api/updates/[threadId]',
    load: async () => (await import('@/app/api/updates/[threadId]/route')).DELETE as Handler,
    method: 'DELETE',
    path: '',
    param: 'threadId',
    error: 'Thread not found',
  },
];

describe('a malformed [id] / [threadId] is a 404, never a 500, and reaches neither the database nor GitHub', () => {
  beforeEach(() => {
    h.reached.length = 0;
  });

  for (const c of CASES) {
    it(c.name, async () => {
      const handler = await c.load();
      for (const id of BAD_IDS) {
        const url =
          c.param === 'threadId'
            ? `http://localhost/api/updates/${id}`
            : `http://localhost/api/projects/${id}/${c.path}`;
        const res = await handler(req(c.method, url, c.body), {
          params: Promise.resolve({ [c.param ?? 'id']: id }),
        });
        expect(res.status, `${c.name} ${id}`).toBe(404);
        expect((await res.json()).error).toBe(c.error);
      }
      expect(h.reached).toEqual([]);
    });
  }
});
