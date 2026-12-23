/**
 * POST /api/projects/import: the same field limits as a created project
 * (lib/limits.ts, lib/project-input.ts), and tags rebuilt as { slug, label }
 * with normalized, deduplicated slugs, never the raw objects. Same mocking as
 * route.changelog.test.ts: withAuth and the GitHub lib-gates are stubbed, the
 * Project model captures what would be stored.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { COUNT, TEXT } from '@/lib/limits';

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, { _id: 'acct-1' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn().mockResolvedValue(undefined) }));
const rateLimitMock = vi.fn(async () => null);
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: (...a: unknown[]) => rateLimitMock(...(a as [])) }));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: async () => true }));
vi.mock('@/lib/github-app', () => ({
  checkAppInstalledOnRepo: async () => true,
  getRepoFileContent: async () => ({ content: 'x' }),
  putRepoFileContents: async () => ({}),
  checkRepoAccess: async () => ({ access: true, default_branch: 'main', can_push: true }),
  withFreshToken: (_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'),
}));
const createMock = vi.fn();
vi.mock('@/models/Project', () => ({
  default: {
    findOne: () => ({ select: () => ({ lean: () => Promise.resolve(null) }) }),
    create: (...a: unknown[]) => createMock(...a),
  },
}));

import { POST } from './route';

const CTX = { params: Promise.resolve({}) };
function makeReq(body: unknown) {
  return new NextRequest('http://localhost:3000/api/projects/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
function baseBody(overrides: Record<string, unknown> = {}) {
  return {
    url: 'https://github.com/acme/widgets',
    classification: 'coding',
    title: 'Widgets',
    tags: [],
    _import_meta: { owner: 'acme', name: 'widgets', default_branch: 'main', yml_exists: true, yml_was_malformed: false },
    ...overrides,
  };
}
async function detailOf(res: Response) {
  return (await res.json()).detail;
}

beforeEach(() => {
  vi.clearAllMocks();
  createMock.mockResolvedValue({ _id: 'newproj' });
});

describe('POST /api/projects/import: field limits', () => {
  it('url: at most TEXT.repoUrl characters, checked before it is parsed or counted', async () => {
    const res = await POST(makeReq(baseBody({ url: `https://github.com/acme/widgets?${'q'.repeat(TEXT.repoUrl)}` })), CTX);
    expect(res.status).toBe(422);
    expect(await detailOf(res)).toBe('invalid_url');
    expect(rateLimitMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('title and classification: at most TEXT.projectTitle / TEXT.classification characters, one line', async () => {
    expect((await POST(makeReq(baseBody({ title: 't'.repeat(TEXT.projectTitle), classification: 'c'.repeat(TEXT.classification) })), CTX)).status).toBe(201);
    const longTitle = await POST(makeReq(baseBody({ title: 't'.repeat(TEXT.projectTitle + 1) })), CTX);
    expect(longTitle.status).toBe(422);
    expect(await detailOf(longTitle)).toBe('Title must be 120 characters or fewer.');
    const longClass = await POST(makeReq(baseBody({ classification: 'c'.repeat(TEXT.classification + 1) })), CTX);
    expect(longClass.status).toBe(422);
    expect(await detailOf(longClass)).toBe('Classification must be 40 characters or fewer.');
    for (const bad of [{ title: 'evil\u202etxt' }, { classification: 'coding\u202e' }, { classification: 'zero\u200bwidth' }]) {
      expect((await POST(makeReq(baseBody(bad)), CTX)).status, JSON.stringify(bad)).toBe(422);
    }
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('tags: at most COUNT.tagsPerProject, labels of at most TEXT.tagLabel', async () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => ({ slug: `t-${i}`, label: `T ${i}` }));
    expect((await POST(makeReq(baseBody({ tags: tags(COUNT.tagsPerProject) })), CTX)).status).toBe(201);
    const tooMany = await POST(makeReq(baseBody({ tags: tags(COUNT.tagsPerProject + 1) })), CTX);
    expect(tooMany.status).toBe(422);
    expect(await detailOf(tooMany)).toBe('A project can have at most 20 tags.');
    const longLabel = await POST(makeReq(baseBody({ tags: [{ slug: 'ok', label: 'l'.repeat(TEXT.tagLabel + 1) }] })), CTX);
    expect(await detailOf(longLabel)).toBe('Tags must be 40 characters or fewer.');
    const longSlug = await POST(makeReq(baseBody({ tags: [{ slug: 's'.repeat(500), label: 'ok' }] })), CTX);
    expect(longSlug.status).toBe(422);
  });

  it('stores tags rebuilt as { slug, label }: normalized, deduplicated, nothing else from the request', async () => {
    const res = await POST(
      makeReq(
        baseBody({
          tags: [
            { slug: 'Foo Bar!', label: ' Foo Bar ' },
            { slug: 'foo-bar', label: 'Same slug' },
            { label: 'Label Only' },
            { slug: 'x', label: 'X', _id: 'not-castable', $where: 'sleep(1000)' },
          ],
        }),
      ),
      CTX,
    );
    expect(res.status).toBe(201);
    expect(createMock.mock.calls[0][0].tags).toEqual([
      { slug: 'foo-bar', label: 'Foo Bar' },
      { slug: 'label-only', label: 'Label Only' },
      { slug: 'x', label: 'X' },
    ]);
  });
});
