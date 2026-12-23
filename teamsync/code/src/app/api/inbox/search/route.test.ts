import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { RateLimitError } from '@/lib/github/client';

/**
 * Tests for GET /api/inbox/search — cross-project My Inbox HTTP surface.
 *
 * The route is a thin proxy over the Plan 17-02 `searchMyInbox` lib-gate. We
 * mock the lib-gate + `withAuth` so the tests assert the route's contract
 * (status codes + body translation) without touching GitHub or Mongo.
 */

// `withAuth` is stubbed to pass a configurable `mockUser` straight through.
let mockUser: { _id: string };
// Whether the caller has a stored GitHub token: the route asks lib/github-tokens.ts,
// since tokens are select:false and never ride along on the user object.
let mockHasGitHubToken = true;
vi.mock('@/lib/github-tokens', () => ({
  hasGitHubToken: async () => mockHasGitHubToken,
}));
vi.mock('@/lib/auth', () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) => handler(req, ctx, mockUser),
}));

const searchMyInboxMock = vi.fn();
vi.mock('@/lib/inbox/search', () => ({
  searchMyInbox: (...args: unknown[]) => searchMyInboxMock(...args),
}));

import { GET } from './route';

function makeReq() {
  return new NextRequest('http://localhost:3000/api/inbox/search');
}

describe('GET /api/inbox/search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'acct-1' };
    mockHasGitHubToken = true;
  });

  it('GET 200 with truncated false', async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ id: i }));
    searchMyInboxMock.mockResolvedValue({
      source: 'fresh',
      total_count: 5,
      items,
      truncated: false,
      rate_limit: { remaining: 29, resets_at: new Date('2026-05-26T12:00:00Z') },
    });
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total_count).toBe(5);
    expect(body.truncated).toBe(false);
    expect(body.source).toBe('fresh');
    expect(body.items).toHaveLength(5);
    expect(searchMyInboxMock).toHaveBeenCalledWith(mockUser);
  });

  it('GET 200 with truncated true', async () => {
    searchMyInboxMock.mockResolvedValue({
      source: 'fresh',
      total_count: 150,
      items: Array.from({ length: 100 }, (_, i) => ({ id: i })),
      truncated: true,
      rate_limit: { remaining: 28, resets_at: new Date('2026-05-26T12:00:00Z') },
    });
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.truncated).toBe(true);
    expect(body.total_count).toBe(150);
  });

  it('GET 401 no_github_token', async () => {
    mockHasGitHubToken = false; // no stored GitHub token
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('no_github_token');
    expect(searchMyInboxMock).not.toHaveBeenCalled();
  });

  it('GET 401 session_expired', async () => {
    searchMyInboxMock.mockRejectedValue(new Error('GitHub OAuth refresh failed'));
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('session_expired');
  });

  it('GET 429 on RateLimitError', async () => {
    searchMyInboxMock.mockRejectedValue(
      new RateLimitError({ resets_at: new Date('2026-05-26T12:30:00Z') }),
    );
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error).toBe('rate_limit');
  });
});
