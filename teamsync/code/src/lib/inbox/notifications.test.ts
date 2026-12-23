/**
 * Unit tests for Plan 17-02 `lib/inbox/notifications.ts` — the GET
 * /notifications poll lib-gate with If-Modified-Since 304 short-circuit.
 *
 * Mocks the Octokit factory + withFreshToken + the InboxCache model at the
 * module boundary. Tests focus on:
 *   - First call (no cached row) sends NO if-modified-since header; persists
 *     last_modified + items on 200.
 *   - Second call (cached row) sends if-modified-since; on 304 returns cached
 *     items with source 'cache_304'.
 *   - poll_interval_seconds parsed from x-poll-interval header (default 60).
 *
 * The 304 short-circuit is the rate-limit-budget mitigation: a 304 response
 * does NOT count against the GitHub rate limit, so polling stays cheap.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRequest, mockMakeGitHubClient, mockWithFreshToken, cacheStore } = vi.hoisted(() => {
  const mockRequest = vi.fn();
  const mockMakeGitHubClient = vi.fn(() => ({ request: mockRequest }));
  const mockWithFreshToken = vi.fn(
    async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
  );
  // In-memory stand-in for the InboxCache collection keyed by cache_key.
  const cacheStore = new Map<string, Record<string, unknown>>();
  return { mockRequest, mockMakeGitHubClient, mockWithFreshToken, cacheStore };
});

vi.mock('@/lib/github/client', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/github/client')>('@/lib/github/client');
  return { ...actual, makeGitHubClient: mockMakeGitHubClient };
});
vi.mock('@/lib/github-app', () => ({ withFreshToken: mockWithFreshToken }));
vi.mock('@/lib/encryption', () => ({
  encryptToken: vi.fn((s: string) => `enc:${s}`),
  decryptToken: vi.fn((s: string) => s),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn(async () => undefined) }));

// Mock the InboxCache model — findOne by cache_key + findOneAndUpdate upsert.
vi.mock('@/models/InboxCache', () => ({
  default: {
    findOne: vi.fn((filter: { cache_key: string }) => ({
      lean: async () => cacheStore.get(filter.cache_key) ?? null,
    })),
    findOneAndUpdate: vi.fn(
      async (filter: { cache_key: string }, update: { $set: Record<string, unknown> }) => {
        cacheStore.set(filter.cache_key, { ...update.$set });
        return update.$set;
      },
    ),
  },
}));

import { pollNotifications } from './notifications';
import type { AccountDocument } from '@/models/Account';

const makeAccount = (id: string) =>
  ({ _id: id, github_oauth_token_enc: 'enc:tok', github_oauth_refresh_token_enc: 'enc:r' }) as unknown as AccountDocument;

beforeEach(() => {
  mockRequest.mockReset();
  mockMakeGitHubClient.mockClear();
  mockWithFreshToken.mockClear();
  cacheStore.clear();
});

describe('notifications.pollNotifications', () => {
  it('Test 1: first call sends no if-modified-since; persists last_modified + items on 200', async () => {
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: [{ id: 'n1', reason: 'assign' }],
      headers: { 'last-modified': 'Wed, 26 May 2026 19:00:00 GMT', 'x-poll-interval': '60' },
    });

    const result = await pollNotifications(makeAccount('acct-n1'));

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [endpoint, payload] = mockRequest.mock.calls[0] as [string, { headers?: Record<string, string> }];
    expect(endpoint).toBe('GET /notifications');
    // No cached row → no if-modified-since header.
    expect(payload.headers?.['if-modified-since']).toBeUndefined();

    expect(result.source).toBe('fresh');
    expect(result.items).toHaveLength(1);
    expect(result.last_modified).toBe('Wed, 26 May 2026 19:00:00 GMT');
    expect(result.poll_interval_seconds).toBe(60);
  });

  it('Test 2: second call sends if-modified-since; 304 returns cached items (cache_304)', async () => {
    // First call — 200, populates the cache.
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: [{ id: 'n1', reason: 'assign' }, { id: 'n2', reason: 'mention' }],
      headers: { 'last-modified': 'Wed, 26 May 2026 19:00:00 GMT', 'x-poll-interval': '90' },
    });
    const acct = makeAccount('acct-n2');
    await pollNotifications(acct);

    // Second call — 304 thrown (older Octokit) OR status 304. Simulate a thrown 304.
    const notModified = Object.assign(new Error('Not Modified'), { status: 304 });
    mockRequest.mockRejectedValueOnce(notModified);

    const result = await pollNotifications(acct);

    // The second request must include if-modified-since with the cached value.
    const secondCallPayload = mockRequest.mock.calls[1][1] as { headers?: Record<string, string> };
    expect(secondCallPayload.headers?.['if-modified-since']).toBe(
      'Wed, 26 May 2026 19:00:00 GMT',
    );

    expect(result.source).toBe('cache_304');
    expect(result.items).toHaveLength(2); // served from cache, not re-fetched
    expect(result.poll_interval_seconds).toBe(90);
  });

  it('Test 3: poll_interval_seconds defaults to 60 when x-poll-interval is absent', async () => {
    mockRequest.mockResolvedValueOnce({
      status: 200,
      data: [],
      headers: { 'last-modified': 'Wed, 26 May 2026 19:05:00 GMT' }, // no x-poll-interval
    });
    const result = await pollNotifications(makeAccount('acct-n3'));
    expect(result.poll_interval_seconds).toBe(60);
  });
});
