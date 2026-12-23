/**
 * Unit tests for Plan 18-02 `lib/modules/registry.ts` + `lib/modules/content.ts`.
 *
 * Mocks the Octokit factory + withFreshToken + the RepoCache model at the
 * module boundary (mirrors `notifications.test.ts`). The `withFreshToken` mock
 * passes through to its op and RECORDS its invocation so Test 6 can assert the
 * GitHub call is wrapped (LM8 / T-18-07). RepoCache is an in-memory store keyed
 * by the compound `(owner, name, path, ref)`.
 *
 * Coverage:
 *   - Test 1: FIRST_PARTY_MODULES has exactly Guides + Resources with correct
 *     ids / content_source / first_party.
 *   - Test 2: each first-party manifest round-trips through parseManifest cleanly.
 *   - Test 3: resolvePasteUrlManifest decodes + parses a base64 module.yml;
 *     malformed YAML surfaces errors.
 *   - Test 4: fetchModuleContent on a 200 stores a row, returns source 'fresh'.
 *   - Test 5: fetchModuleContent on a 304 returns 'cache_304' without
 *     overwriting the cached payload.
 *   - Test 6: fetchModuleContent invokes the GitHub call inside withFreshToken.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import YAML from 'yaml';

const { mockRequest, mockMakeGitHubClient, mockWithFreshToken, mockCheckRepoAccess, repoStore } = vi.hoisted(() => {
  const mockRequest = vi.fn();
  const mockMakeGitHubClient = vi.fn(() => ({ request: mockRequest }));
  const mockWithFreshToken = vi.fn(
    async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
  );
  const repoStore = new Map<string, Record<string, unknown>>();
  const mockCheckRepoAccess = vi.fn(
    async (_token: string, _owner: string, _name: string): Promise<{ access: boolean; default_branch: string | null }> => ({
      access: true,
      default_branch: 'main',
    }),
  );
  return { mockRequest, mockMakeGitHubClient, mockWithFreshToken, mockCheckRepoAccess, repoStore };
});

const repoKey = (f: { repo_owner: string; repo_name: string; path: string; ref: string }) =>
  `${f.repo_owner}|${f.repo_name}|${f.path}|${f.ref}`;

vi.mock('@/lib/github/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/github/client')>('@/lib/github/client');
  return { ...actual, makeGitHubClient: mockMakeGitHubClient };
});
vi.mock('@/lib/github-app', () => ({ withFreshToken: mockWithFreshToken, checkRepoAccess: mockCheckRepoAccess }));
vi.mock('@/lib/encryption', () => ({
  encryptToken: vi.fn((s: string) => `enc:${s}`),
  decryptToken: vi.fn((s: string) => s),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn(async () => undefined) }));

vi.mock('@/models/RepoCache', () => ({
  default: {
    findOne: vi.fn((filter: { repo_owner: string; repo_name: string; path: string; ref: string }) => ({
      lean: async () => repoStore.get(repoKey(filter)) ?? null,
    })),
    findOneAndUpdate: vi.fn(
      async (
        filter: { repo_owner: string; repo_name: string; path: string; ref: string },
        update: { $set: Record<string, unknown> },
      ) => {
        repoStore.set(repoKey(filter), { ...update.$set });
        return update.$set;
      },
    ),
    updateOne: vi.fn(
      async (
        filter: { repo_owner: string; repo_name: string; path: string; ref: string },
        update: { $set: Record<string, unknown> },
      ) => {
        const k = repoKey(filter);
        const existing = repoStore.get(k);
        if (existing) repoStore.set(k, { ...existing, ...update.$set });
        return { matchedCount: existing ? 1 : 0 };
      },
    ),
  },
}));

import { FIRST_PARTY_MODULES, resolvePasteUrlManifest, CANONICAL_MODULE_REPO } from './registry';
import { fetchModuleContent } from './content';
import { parseManifest } from './manifest';
import type { AccountDocument } from '@/models/Account';

const makeAccount = (id: string) => ({ _id: id }) as unknown as AccountDocument;

beforeEach(() => {
  mockRequest.mockReset();
  mockMakeGitHubClient.mockClear();
  mockWithFreshToken.mockClear();
  repoStore.clear();
});

describe('registry.FIRST_PARTY_MODULES', () => {
  it('Test 1: exactly Guides + Resources with correct ids, content_source, first_party', () => {
    expect(FIRST_PARTY_MODULES).toHaveLength(2);
    const byId = Object.fromEntries(FIRST_PARTY_MODULES.map((m) => [m.id, m]));

    const guides = byId['org.example.guides'];
    expect(guides).toBeDefined();
    expect(guides.first_party).toBe(true);
    expect(guides.manifest.content_source.repo).toBe(CANONICAL_MODULE_REPO);
    expect(guides.manifest.content_source.repo).toBe('example-org/teamsync-modules');
    expect(guides.manifest.content_source.path).toBe('guides');

    const resources = byId['org.example.resources'];
    expect(resources).toBeDefined();
    expect(resources.first_party).toBe(true);
    expect(resources.manifest.content_source.repo).toBe('example-org/teamsync-modules');
    expect(resources.manifest.content_source.path).toBe('resources');
  });

  it('Test 2: each first-party manifest round-trips through parseManifest with no errors', () => {
    for (const m of FIRST_PARTY_MODULES) {
      const raw = YAML.stringify(m.manifest);
      const { manifest, errors } = parseManifest(raw);
      expect(errors).toEqual([]);
      expect(manifest).not.toBeNull();
      expect(manifest?.id).toBe(m.id);
    }
  });
});

describe('registry.resolvePasteUrlManifest', () => {
  it('Test 3: decodes a base64 module.yml and parses it; malformed YAML surfaces errors', async () => {
    const validYml = [
      'id: org.thirdparty.demo',
      'version: 1.2.3',
      'name: Demo',
      'module_type: content',
      'content_source:',
      '  repo: owner/demo',
      '  path: docs',
      'entry_point: index.md',
      'permissions:',
      '  - read.repos',
      'navbar:',
      '  label: Demo',
    ].join('\n');

    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: { type: 'file', encoding: 'base64', content: Buffer.from(validYml, 'utf8').toString('base64') },
      headers: {},
    });

    const ok = await resolvePasteUrlManifest({
      account: makeAccount('acct-r1'),
      owner: 'owner',
      name: 'demo',
    });
    expect(ok.errors).toEqual([]);
    expect(ok.manifest?.id).toBe('org.thirdparty.demo');
    // Path defaults to module.yml.
    const [, payload] = mockRequest.mock.calls[0] as [string, { path: string }];
    expect(payload.path).toBe('module.yml');

    // Malformed YAML → errors, no manifest.
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: {
        type: 'file',
        encoding: 'base64',
        content: Buffer.from('id: : : bad\n  - nope', 'utf8').toString('base64'),
      },
      headers: {},
    });
    const bad = await resolvePasteUrlManifest({
      account: makeAccount('acct-r2'),
      owner: 'owner',
      name: 'broken',
    });
    expect(bad.manifest).toBeNull();
    expect(bad.errors.length).toBeGreaterThan(0);
  });
});

describe('content.fetchModuleContent', () => {
  it('Test 4: a 200 stores a cache row and returns source: fresh', async () => {
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: [{ name: 'index.md', type: 'file' }],
      headers: { 'last-modified': 'Wed, 26 May 2026 19:00:00 GMT', 'x-ratelimit-remaining': '4999' },
    });

    const result = await fetchModuleContent({
      account: makeAccount('acct-c1'),
      owner: 'example-org',
      name: 'teamsync-modules',
      path: 'guides',
    });

    expect(result.source).toBe('fresh');
    expect(result.items).toEqual([{ name: 'index.md', type: 'file' }]);
    // First call sent no if-modified-since.
    const [endpoint, payload] = mockRequest.mock.calls[0] as [string, { headers?: Record<string, string> }];
    expect(endpoint).toBe('GET /repos/{owner}/{repo}/contents/{path}');
    expect(payload.headers?.['if-modified-since']).toBeUndefined();
    // A cache row was persisted.
    expect(repoStore.size).toBe(1);
  });

  it('Test 5: a 304 returns cache_304 and does NOT overwrite the cached payload', async () => {
    const acct = makeAccount('acct-c2');
    // First call — 200 populates the cache.
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: [{ name: 'a.md', type: 'file' }],
      headers: { 'last-modified': 'Wed, 26 May 2026 19:00:00 GMT' },
    });
    await fetchModuleContent({ account: acct, owner: 'example-org', name: 'teamsync-modules', path: 'resources' });
    const storedB64Before = [...repoStore.values()][0].content_b64;

    // Second call — force re-validate; 304 thrown.
    const notModified = Object.assign(new Error('Not Modified'), { status: 304 });
    mockRequest.mockRejectedValueOnce(notModified);

    const result = await fetchModuleContent({
      account: acct,
      owner: 'example-org',
      name: 'teamsync-modules',
      path: 'resources',
      force: true,
    });

    // The conditional header carried the stored last-modified.
    const secondPayload = mockRequest.mock.calls[1][1] as { headers?: Record<string, string> };
    expect(secondPayload.headers?.['if-modified-since']).toBe('Wed, 26 May 2026 19:00:00 GMT');

    expect(result.source).toBe('cache_304');
    expect(result.items).toEqual([{ name: 'a.md', type: 'file' }]); // served from cache
    // Payload not overwritten.
    const storedB64After = [...repoStore.values()][0].content_b64;
    expect(storedB64After).toBe(storedB64Before);
  });

  it('Test 6: fetchModuleContent invokes the GitHub call inside withFreshToken (LM8)', async () => {
    mockRequest.mockResolvedValueOnce({ status: 200, data: [], headers: {} });
    await fetchModuleContent({
      account: makeAccount('acct-c3'),
      owner: 'example-org',
      name: 'teamsync-modules',
      path: 'guides',
    });
    expect(mockWithFreshToken).toHaveBeenCalledTimes(1);
    // makeGitHubClient was constructed inside the wrapped op (so the call is wrapped).
    expect(mockMakeGitHubClient).toHaveBeenCalledTimes(1);
  });
});

describe('fetchModuleContent: a cache hit still needs the caller to read the repository', () => {
  it("serves a fresh cache row only to a caller GitHub says can read the repo; others get ForbiddenError", async () => {
    // A teammate loaded this private folder a minute ago, so its listing is in the shared cache.
    const { default: RepoCache } = await import('@/models/RepoCache');
    const freshRow = () => ({
      lean: async () => ({
        content_b64: Buffer.from(JSON.stringify([{ name: 'secret.md' }])).toString('base64'),
        expires_at: new Date(Date.now() + 60_000),
      }),
    });
    vi.mocked(RepoCache.findOne).mockImplementationOnce(freshRow as never).mockImplementationOnce(freshRow as never);

    mockCheckRepoAccess.mockResolvedValueOnce({ access: false, default_branch: null });
    await expect(
      fetchModuleContent({ account: makeAccount('outsider-1'), owner: 'example-org', name: 'private-docs', path: 'guides' }),
    ).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(mockRequest).not.toHaveBeenCalled();

    mockCheckRepoAccess.mockResolvedValueOnce({ access: true, default_branch: 'main' });
    const ok = await fetchModuleContent({ account: makeAccount('reader-1'), owner: 'example-org', name: 'private-docs', path: 'guides' });
    expect(ok.source).toBe('cache_hit');
    expect(mockCheckRepoAccess).toHaveBeenCalledTimes(2);
  });
});

describe('content.fetchModuleContent: safe paths and a trimmed listing', () => {
  it('refuses an owner, repo or path with dot segments before calling GitHub', async () => {
    mockRequest.mockClear();
    for (const [owner, name, path] of [
      ['..', 'user', ''],
      ['example-org', '..', 'guides'],
      ['example-org', 'teamsync-modules', '../x'],
    ]) {
      await expect(
        fetchModuleContent({ account: makeAccount('acct-dots'), owner, name, path }),
      ).rejects.toThrow();
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('keeps only name, path, type and html_url from the listing (no download_url token reaches the cache)', async () => {
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: [
        {
          name: 'secret.md',
          path: 'private/secret.md',
          type: 'file',
          html_url: 'https://github.com/o/r/blob/main/private/secret.md',
          download_url: 'https://raw.githubusercontent.com/o/r/main/private/secret.md?token=SHORT-LIVED',
          sha: 'abc',
          size: 10,
        },
      ],
      headers: {},
    });
    const result = await fetchModuleContent({
      account: makeAccount('acct-trim'),
      owner: 'o',
      name: 'r',
      path: 'private',
      force: true,
    });
    expect(result.items).toEqual([
      { name: 'secret.md', path: 'private/secret.md', type: 'file', html_url: 'https://github.com/o/r/blob/main/private/secret.md' },
    ]);
    expect(JSON.stringify(result.items)).not.toContain('token=');
  });
});
