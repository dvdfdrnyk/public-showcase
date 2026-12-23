/**
 * Unit tests for Plan 17-02 `lib/inbox/search.ts` — the cross-project My
 * Inbox Search API lib-gate (5-min in-process cache + push-invalidate).
 *
 * Mocks the Octokit factory + withFreshToken at the module boundary. Tests
 * focus on:
 *   - The exact Search query string + per_page=100 cap (D-PP-01 / LM7).
 *   - 5-min in-process cache hit (no second Octokit call within TTL).
 *   - Push-invalidate via invalidateSearchCache (D-PP-02).
 *   - `truncated: true` when total_count > 100 (LM7).
 *   - rate_limit headers surfaced in the response.
 *
 * LM7: the Search API hard-caps at 100 results per page. `searchMyInbox`
 * never paginates beyond page 1; instead it surfaces `truncated: true` when
 * `total_count > 100` so the UI can show the overflow notice.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRequest, mockMakeGitHubClient, mockWithFreshToken } = vi.hoisted(() => {
  const mockRequest = vi.fn();
  const mockMakeGitHubClient = vi.fn(() => ({ request: mockRequest }));
  const mockWithFreshToken = vi.fn(
    async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
  );
  return { mockRequest, mockMakeGitHubClient, mockWithFreshToken };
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

import { searchMyInbox, invalidateSearchCache } from './search';
import type { AccountDocument } from '@/models/Account';

const makeAccount = (id: string) =>
  ({ _id: id, github_oauth_token_enc: 'enc:tok', github_oauth_refresh_token_enc: 'enc:r' }) as unknown as AccountDocument;

function searchResponse(total_count: number, itemCount: number) {
  return {
    data: {
      total_count,
      items: Array.from({ length: itemCount }, (_, i) => ({ id: i, number: i })),
    },
    headers: { 'x-ratelimit-remaining': '29', 'x-ratelimit-reset': '1779999999' },
  };
}

beforeEach(() => {
  mockRequest.mockReset();
  mockMakeGitHubClient.mockClear();
  mockWithFreshToken.mockClear();
  // Each test uses a unique account id so the module-scope cache doesn't bleed.
});

describe('search.searchMyInbox', () => {
  it('Test 1: queries /search/issues with the canonical q + per_page=100', async () => {
    mockRequest.mockResolvedValueOnce(searchResponse(5, 5));
    const result = await searchMyInbox(makeAccount('acct-1'));

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [endpoint, payload] = mockRequest.mock.calls[0] as [string, Record<string, unknown>];
    expect(endpoint).toBe('GET /search/issues');
    expect(payload.q).toBe('is:open is:issue assignee:@me');
    expect(payload.per_page).toBe(100);
    expect(payload.sort).toBe('updated');
    expect(payload.order).toBe('desc');

    expect(result.source).toBe('fresh');
    expect(result.total_count).toBe(5);
    expect(result.truncated).toBe(false);
    expect(result.items).toHaveLength(5);
  });

  it('Test 2: second call within TTL returns cache_hit (no second Octokit call)', async () => {
    mockRequest.mockResolvedValueOnce(searchResponse(3, 3));
    const acct = makeAccount('acct-2');
    const first = await searchMyInbox(acct);
    expect(first.source).toBe('fresh');

    const second = await searchMyInbox(acct);
    expect(second.source).toBe('cache_hit');
    expect(mockRequest).toHaveBeenCalledTimes(1); // still 1 — no re-fetch
    expect(second.total_count).toBe(3);
  });

  it('Test 3: after invalidateSearchCache, next call re-fetches (fresh)', async () => {
    mockRequest.mockResolvedValueOnce(searchResponse(2, 2));
    mockRequest.mockResolvedValueOnce(searchResponse(4, 4));
    const acct = makeAccount('acct-3');

    await searchMyInbox(acct); // fresh, count=1
    invalidateSearchCache('acct-3');
    const after = await searchMyInbox(acct); // fresh again, count=2

    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(after.source).toBe('fresh');
    expect(after.total_count).toBe(4);
  });

  it('Test 4: total_count > 100 sets truncated: true (LM7)', async () => {
    mockRequest.mockResolvedValueOnce(searchResponse(250, 100));
    const result = await searchMyInbox(makeAccount('acct-4'));
    expect(result.truncated).toBe(true);
    expect(result.total_count).toBe(250);
    expect(result.items).toHaveLength(100); // capped at page 1
  });

  it('Test 6: enriches items with due_date (E-08) parsed from body frontmatter', async () => {
    mockRequest.mockResolvedValueOnce({
      data: {
        total_count: 2,
        items: [
          {
            id: 1,
            number: 1,
            body: '---\ndue_date: 2026-07-06\n---\n\nassigned issue body',
          },
          { id: 2, number: 2, body: 'no frontmatter here' },
        ],
      },
      headers: { 'x-ratelimit-remaining': '29', 'x-ratelimit-reset': '1779999999' },
    });

    const result = await searchMyInbox(makeAccount('acct-due'));
    const items = result.items as Array<{ due_date?: string }>;
    expect(items[0].due_date).toBe('2026-07-06');
    expect(items[1].due_date).toBeUndefined();
  });

  it('Test 5: rate_limit headers are surfaced in the response', async () => {
    mockRequest.mockResolvedValueOnce(searchResponse(1, 1));
    const result = await searchMyInbox(makeAccount('acct-5'));
    expect(result.rate_limit).toBeDefined();
    expect(result.rate_limit.remaining).toBe(29);
    expect(result.rate_limit.resets_at instanceof Date).toBe(true);
  });
});
