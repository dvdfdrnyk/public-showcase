import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Tests for GET /api/notifications/poll — notification-poll HTTP surface.
 *
 * Thin proxy over the Plan 17-02 `pollNotifications` lib-gate. Mocks the
 * lib-gate + `withAuth` so we assert the route's contract (status + body)
 * without GitHub or Mongo. The 304 short-circuit is exercised at the lib
 * layer (Plan 17-02); here we verify the route faithfully surfaces
 * `source: 'cache_304'`.
 */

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

const pollNotificationsMock = vi.fn();
vi.mock('@/lib/inbox/notifications', () => ({
  pollNotifications: (...args: unknown[]) => pollNotificationsMock(...args),
}));

import { GET } from './route';

function makeReq() {
  return new NextRequest('http://localhost:3000/api/notifications/poll');
}

describe('GET /api/notifications/poll', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'acct-1' };
    mockHasGitHubToken = true;
  });

  it('GET 200 fresh', async () => {
    const items = [{ id: 'n1' }, { id: 'n2' }];
    pollNotificationsMock.mockResolvedValue({
      source: 'fresh',
      items,
      poll_interval_seconds: 60,
      last_modified: 'Tue, 26 May 2026 11:00:00 GMT',
    });
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('fresh');
    expect(body.items).toHaveLength(2);
    expect(body.poll_interval_seconds).toBe(60);
    expect(body.last_modified).toBe('Tue, 26 May 2026 11:00:00 GMT');
    expect(pollNotificationsMock).toHaveBeenCalledWith(mockUser);
  });

  it('GET 200 cache_304', async () => {
    const cached = [{ id: 'n1' }];
    pollNotificationsMock.mockResolvedValue({
      source: 'cache_304',
      items: cached,
      poll_interval_seconds: 60,
      last_modified: 'Tue, 26 May 2026 10:00:00 GMT',
    });
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('cache_304');
    expect(body.items).toEqual(cached);
  });

  it('GET 401 no_github_token', async () => {
    mockHasGitHubToken = false; // no stored GitHub token
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('no_github_token');
    expect(pollNotificationsMock).not.toHaveBeenCalled();
  });

  it('GET 401 session_expired', async () => {
    pollNotificationsMock.mockRejectedValue(new Error('GitHub OAuth refresh failed'));
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('session_expired');
  });
});
