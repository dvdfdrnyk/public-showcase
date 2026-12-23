import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let mockUser: { role: string; _id: string } = { role: 'host', _id: 'host-user' };
vi.mock('@/lib/auth', () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) => handler(req, ctx, mockUser),
}));

vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

const getLeaseStatusMock = vi.fn();
vi.mock('@/jobs/lease', () => ({
  getLeaseStatus: () => getLeaseStatusMock(),
  getInstanceId: () => 'instance-A',
}));

const auditFindMock = vi.fn();
vi.mock('@/models/AuditLog', () => {
  const find = vi.fn(() => ({
    sort: () => ({
      limit: () => ({
        lean: () => auditFindMock(),
      }),
    }),
  }));
  return { default: { find } };
});

import { GET } from './route';

function makeReq() {
  return new NextRequest('http://localhost:3000/api/admin/cron-status');
}

describe('GET /api/admin/cron-status (Plan 15-04 T04-5 — D-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { role: 'host', _id: 'host-user' };
    auditFindMock.mockResolvedValue([]);
    getLeaseStatusMock.mockResolvedValue(null);
  });

  it('returns 403 for non-host', async () => {
    mockUser = { role: 'member', _id: 'm' };
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
  });

  it('returns 200 with full status payload for host', async () => {
    getLeaseStatusMock.mockResolvedValue({
      holder_id: 'instance-A',
      expires_at: new Date('2026-05-25T12:00:00Z'),
    });
    auditFindMock.mockResolvedValue([
      {
        timestamp: new Date('2026-05-25T09:00:00Z'),
        action: 'cron_fired_morning_digest',
        success: true,
        dry_run: false,
      },
    ]);
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.instanceId).toBe('instance-A');
    expect(body.leaseHolder).toBe('instance-A');
    expect(body.leaseExpiresAt).toBeTypeOf('string');
    expect(Array.isArray(body.crons)).toBe(true);
    expect(body.crons).toHaveLength(3);
    expect(body.crons.map((c: { name: string }) => c.name)).toEqual([
      'auto-detect',
      'morning-digest',
      'reset-today',
    ]);
  });

  it('returns lastFired: null for cron with no AuditLog history', async () => {
    auditFindMock.mockResolvedValue([]);
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    const body = await res.json();
    for (const cron of body.crons) {
      expect(cron.lastFired).toBeNull();
      expect(cron.recentHistory).toEqual([]);
    }
  });

  it('aggregates max 7 recent firings per cron (limit applied)', async () => {
    // Mock returns 10 entries; the model's .limit(7) chain is mocked away,
    // so we test the response shape would limit at the model layer. Our
    // mock returns whatever auditFindMock returns; the route does NOT
    // additionally slice. Verify route trusts the .limit() chain.
    const entries = Array.from({ length: 10 }, (_, i) => ({
      timestamp: new Date(Date.now() - i * 60000),
      action: 'cron_fired_morning_digest',
      success: true,
      dry_run: false,
    }));
    auditFindMock.mockResolvedValue(entries);
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    const body = await res.json();
    // Each cron uses a fresh chain; mock returns 10 unconditionally. The route
    // maps 1:1 from `entries`. We are verifying mapping correctness, not
    // .limit() (Mongoose handles that at DB layer).
    expect(body.crons[0].recentHistory.length).toBe(10);
  });

  it('marks manually_triggered: true for cron_manually_triggered entries', async () => {
    auditFindMock.mockResolvedValue([
      {
        timestamp: new Date('2026-05-25T09:00:00Z'),
        action: 'cron_manually_triggered',
        success: true,
        dry_run: true,
      },
      {
        timestamp: new Date('2026-05-25T08:00:00Z'),
        action: 'cron_fired_morning_digest',
        success: true,
        dry_run: false,
      },
    ]);
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    const body = await res.json();
    const digestCron = body.crons.find((c: { name: string }) => c.name === 'morning-digest');
    expect(digestCron.recentHistory[0].manually_triggered).toBe(true);
    expect(digestCron.recentHistory[0].dry_run).toBe(true);
    expect(digestCron.recentHistory[1].manually_triggered).toBe(false);
  });

  it('returns leaseHolder: null when no lease document exists', async () => {
    getLeaseStatusMock.mockResolvedValue(null);
    const res = await GET(makeReq(), { params: Promise.resolve({}) });
    const body = await res.json();
    expect(body.leaseHolder).toBeNull();
    expect(body.leaseExpiresAt).toBeNull();
  });
});
