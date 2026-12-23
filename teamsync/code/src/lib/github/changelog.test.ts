/**
 * Unit tests for `lib/github/changelog.ts` — the GitHub-backed changelog reader
 * (v2.0.6). Mocks the Octokit factory + `getBlob` + `withFreshToken` at the
 * module boundary (same strategy as `lib/inbox/issues.test.ts`) so we assert on
 * behavior — directory listing → entries, 404 → [], error → [] — without real
 * network. `sortChangelogEntries` is exercised for REAL so ordering + shaping
 * (README exclusion, version>date, filename tiebreak) is verified end-to-end.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.hoisted() lifts these so the (hoisted) vi.mock factories can reference them.
const { mockRequest, mockMakeGitHubClient, mockWithFreshToken, mockGetBlob } = vi.hoisted(
  () => {
    const mockRequest = vi.fn();
    const mockMakeGitHubClient = vi.fn(() => ({ request: mockRequest }));
    const mockWithFreshToken = vi.fn(
      async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
    );
    const mockGetBlob = vi.fn();
    return { mockRequest, mockMakeGitHubClient, mockWithFreshToken, mockGetBlob };
  },
);

vi.mock('@/lib/github/client', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/github/client')>('@/lib/github/client');
  return { ...actual, makeGitHubClient: mockMakeGitHubClient, getBlob: mockGetBlob };
});

vi.mock('@/lib/github-app', () => ({
  withFreshToken: mockWithFreshToken,
}));

vi.mock('@/lib/encryption', () => ({
  encryptToken: vi.fn((s: string) => `enc:${s}`),
  decryptToken: vi.fn((s: string) => s.replace(/^enc:/, '')),
}));

import { readGitHubChangelogs } from './changelog';
import type { AccountDocument } from '@/models/Account';

// Minimal AccountDocument stub — withFreshToken is mocked, so only its identity
// matters (nothing reads its fields on the mocked path).
const user = { _id: 'acct1', github_oauth_token_enc: 'enc:tok' } as unknown as AccountDocument;

const args = { owner: 'o', name: 'r', ref: 'main', user };

function b64(s: string): string {
  return Buffer.from(s, 'utf-8').toString('base64');
}

/** A Contents-API DIRECTORY listing entry for a file. */
function fileEntry(name: string): Record<string, unknown> {
  return { name, path: `.teamsync/changelog/${name}`, type: 'file', size: 10 };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default getBlob: echo the file's basename as its markdown body.
  mockGetBlob.mockImplementation(async ({ path }: { path: string }) => ({
    sha: 'sha',
    size: 1,
    content_b64: b64(`# Changelog — ${path}\n\n## Added\n- from ${path}\n`),
    rate_limit: { remaining: 60, resets_at: new Date(0) },
  }));
});

describe('readGitHubChangelogs', () => {
  it('lists the dir, fetches each .md, and returns entries newest-first', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [fileEntry('v2.0.4.md'), fileEntry('v2.1.0.md'), fileEntry('v2.0.10.md')],
    });

    const out = await readGitHubChangelogs(args);

    // Ordered by the shared sorter (numeric version desc).
    expect(out.map((c) => c.bucket)).toEqual(['v2.1.0', 'v2.0.10', 'v2.0.4']);
    expect(out[0].kind).toBe('version');
    expect(out[0].content).toContain('- from .teamsync/changelog/v2.1.0.md');

    // Listed the correct directory at the requested ref.
    expect(mockRequest).toHaveBeenCalledWith(
      'GET /repos/{owner}/{repo}/contents/{path}',
      { owner: 'o', repo: 'r', path: '.teamsync/changelog', ref: 'main' },
    );
    // Reused the app's octokit client + auth path (no new dependency/auth path).
    expect(mockWithFreshToken).toHaveBeenCalledTimes(1);
    expect(mockMakeGitHubClient).toHaveBeenCalledWith('enc:test-token');
    // One blob fetch per .md file.
    expect(mockGetBlob).toHaveBeenCalledTimes(3);
  });

  it('excludes non-bucket + non-.md entries (README.md, sub-dirs)', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [
        fileEntry('README.md'), // .md but not a bucket → dropped by sorter
        fileEntry('2026-07-06.md'),
        { name: 'archive', path: '.teamsync/changelog/archive', type: 'dir' },
        fileEntry('notes.txt'), // not .md → not fetched
      ],
    });

    const out = await readGitHubChangelogs(args);

    expect(out.map((c) => c.bucket)).toEqual(['2026-07-06']);
    // Only the two .md FILE entries are fetched (README.md + the date bucket);
    // the dir + the .txt are never fetched.
    expect(mockGetBlob).toHaveBeenCalledTimes(2);
  });

  it('ranks version above date in a mixed dir (shared ordering)', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [fileEntry('2026-07-08.md'), fileEntry('v2.0.5.md')],
    });
    const out = await readGitHubChangelogs(args);
    expect(out.map((c) => c.bucket)).toEqual(['v2.0.5', '2026-07-08']);
  });

  it('returns [] on 404 (no .teamsync/changelog dir)', async () => {
    mockRequest.mockRejectedValueOnce(Object.assign(new Error('Not Found'), { status: 404 }));
    expect(await readGitHubChangelogs(args)).toEqual([]);
    expect(mockGetBlob).not.toHaveBeenCalled();
  });

  it('returns [] on any other listing error (never throws)', async () => {
    mockRequest.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }));
    await expect(readGitHubChangelogs(args)).resolves.toEqual([]);
  });

  it('returns [] when the path resolves to a file, not a directory', async () => {
    // Contents API returns a single object (not an array) for a file path.
    mockRequest.mockResolvedValueOnce({ data: { name: 'changelog', type: 'file' } });
    expect(await readGitHubChangelogs(args)).toEqual([]);
    expect(mockGetBlob).not.toHaveBeenCalled();
  });

  it('returns [] when the dir has no .md files', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [fileEntry('notes.txt'), { name: 'x', path: '.teamsync/changelog/x', type: 'dir' }],
    });
    expect(await readGitHubChangelogs(args)).toEqual([]);
    expect(mockGetBlob).not.toHaveBeenCalled();
  });

  it('skips a single unreadable/deleted file without failing the whole list', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [fileEntry('v2.0.5.md'), fileEntry('v2.0.4.md')],
    });
    mockGetBlob.mockReset();
    mockGetBlob
      .mockRejectedValueOnce(Object.assign(new Error('gone'), { status: 404 })) // v2.0.5
      .mockResolvedValueOnce({
        sha: 'sha',
        size: 1,
        content_b64: b64('# Changelog — v2.0.4\n\n## Added\n- kept\n'),
        rate_limit: { remaining: 60, resets_at: new Date(0) },
      });

    const out = await readGitHubChangelogs(args);
    expect(out.map((c) => c.bucket)).toEqual(['v2.0.4']);
  });

  it('returns [] when withFreshToken/auth fails (degrades, never throws)', async () => {
    mockWithFreshToken.mockRejectedValueOnce(new Error('GitHub OAuth refresh failed'));
    await expect(readGitHubChangelogs(args)).resolves.toEqual([]);
  });
});
