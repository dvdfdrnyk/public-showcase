import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// Mock @/lib/auth.withAuth to pass through with a configurable user.
let mockUser: { role: string } = { role: 'host' };
vi.mock('@/lib/auth', () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) => {
    return async (req: NextRequest, ctx: unknown) => handler(req, ctx, mockUser);
  },
}));

vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

const emailEventQuerySpy = vi.fn();
vi.mock('@/models/EmailEvent', () => {
  const find = vi.fn(() => ({
    sort: () => ({
      limit: () => ({
        lean: () => emailEventQuerySpy(),
      }),
    }),
  }));
  return { default: { find } };
});

const accountFindSpy = vi.fn();
vi.mock('@/models/Account', () => {
  const find = vi.fn(() => ({ lean: () => accountFindSpy() }));
  return { default: { find } };
});

import { GET } from './route';
import EmailEvent from '@/models/EmailEvent';

const findSpy = EmailEvent.find as ReturnType<typeof vi.fn>;

function makeReq(qs = '') {
  return new NextRequest(`http://localhost:3000/api/admin/email-events${qs ? '?' + qs : ''}`);
}

describe('GET /api/admin/email-events', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    emailEventQuerySpy.mockResolvedValue([]);
    accountFindSpy.mockResolvedValue([]);
    mockUser = { role: 'host' };
  });

  it("returns 403 when user.role !== 'host'", async () => {
    mockUser = { role: 'member' };
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
  });

  it('returns events array + suppression map for host', async () => {
    emailEventQuerySpy.mockResolvedValue([
      { _id: 'e1', recipient: 'a@x.com', event_type: 'bounce', timestamp: new Date() },
      { _id: 'e2', recipient: 'b@x.com', event_type: 'complaint', timestamp: new Date() },
    ]);
    accountFindSpy.mockResolvedValue([
      { email: 'a@x.com', email_suppressed: true },
      { email: 'b@x.com', email_suppressed: false },
    ]);

    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(2);
    expect(body.suppression_by_recipient).toEqual({ 'a@x.com': true, 'b@x.com': false });
  });

  it('filters by event_type=bounce', async () => {
    await GET(makeReq('event_type=bounce'), { params: Promise.resolve({}) });
    expect(findSpy).toHaveBeenCalled();
    const query = findSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(query.event_type).toBe('bounce');
  });

  it('default query lists both bounce + complaint when event_type unset', async () => {
    await GET(makeReq(), { params: Promise.resolve({}) });
    const query = findSpy.mock.calls[0][0] as { event_type: { $in: string[] } };
    expect(query.event_type.$in).toEqual(['bounce', 'complaint']);
  });

  it('filters by recipient', async () => {
    await GET(makeReq('recipient=user@example.com'), { params: Promise.resolve({}) });
    const query = findSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(query.recipient).toBe('user@example.com');
  });

  it('default time window is 30 days', async () => {
    await GET(makeReq(), { params: Promise.resolve({}) });
    const query = findSpy.mock.calls[0][0] as { timestamp: { $gte: Date } };
    const ageMs = Date.now() - query.timestamp.$gte.getTime();
    // 30 days = 2,592,000,000 ms; allow 5s window for test execution time.
    expect(ageMs).toBeGreaterThanOrEqual(30 * 86_400_000 - 5000);
    expect(ageMs).toBeLessThanOrEqual(30 * 86_400_000 + 5000);
  });

  it('caps days at 365 even when query exceeds it', async () => {
    await GET(makeReq('days=9999'), { params: Promise.resolve({}) });
    const query = findSpy.mock.calls[0][0] as { timestamp: { $gte: Date } };
    const ageMs = Date.now() - query.timestamp.$gte.getTime();
    expect(ageMs).toBeLessThanOrEqual(365 * 86_400_000 + 5000);
  });

  it('returns empty suppression_by_recipient when no events', async () => {
    emailEventQuerySpy.mockResolvedValue([]);
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    const body = await res.json();
    expect(body.events).toEqual([]);
    expect(body.suppression_by_recipient).toEqual({});
  });
  it('refuses an event_type other than bounce or complaint with 400 instead of dropping the filter', async () => {
    for (const qs of ['event_type=delivery', 'event_type=BOUNCE', 'event_type=x']) {
      const res = await GET(makeReq(qs), { params: Promise.resolve({}) });
      expect(res.status, qs).toBe(400);
      expect(await res.json()).toEqual({ error: 'event_type must be bounce or complaint' });
    }
    expect(findSpy).not.toHaveBeenCalled();
  });

  it('takes a recipient of 254 characters, and refuses 255 with the shared sentence', async () => {
    const at = (n: number) => `${'a'.repeat(n - '@example.com'.length)}@example.com`;
    expect(at(254)).toHaveLength(254);
    expect((await GET(makeReq(`recipient=${encodeURIComponent(at(254))}`), { params: Promise.resolve({}) })).status).toBe(200);
    const res = await GET(makeReq(`recipient=${encodeURIComponent(at(255))}`), { params: Promise.resolve({}) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Recipient must be 254 characters or fewer.' });
    expect(findSpy).toHaveBeenCalledTimes(1);
  });
});
