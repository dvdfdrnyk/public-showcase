import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let mockUser: { role: string; _id: string } = { role: 'host', _id: 'host-user' };
vi.mock('@/lib/auth', () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) => handler(req, ctx, mockUser),
}));

const acquireLeaseMock = vi.fn();
const getInstanceIdMock = vi.fn().mockReturnValue('test-instance');
vi.mock('@/jobs/lease', () => ({
  acquireLease: (...args: unknown[]) => acquireLeaseMock(...args),
  getInstanceId: () => getInstanceIdMock(),
}));

const runMorningDigestMock = vi.fn();
vi.mock('@/jobs/digest', () => ({
  runMorningDigest: (...args: unknown[]) => runMorningDigestMock(...args),
}));

const runResetTodayMock = vi.fn();
vi.mock('@/jobs/reset-today-status', () => ({
  runResetToday: (...args: unknown[]) => runResetTodayMock(...args),
}));

const runAutoDetectMock = vi.fn();
vi.mock('@/jobs/auto-detect', () => ({
  runAutoDetect: (...args: unknown[]) => runAutoDetectMock(...args),
}));

const recordAuditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/audit', () => ({
  recordAudit: (...args: unknown[]) => recordAuditMock(...args),
}));

// The daily per-host cap is counted in MongoDB (lib/rate-limit.ts); stubbed here.
const rateLimitMock = vi.fn().mockResolvedValue(null);
vi.mock('@/lib/rate-limit', () => ({
  rateLimitResponse: (...args: unknown[]) => rateLimitMock(...args),
}));

import { POST } from './route';

function makeReq(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/admin/cron-fire', {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

describe('POST /api/admin/cron-fire (Plan 15-04 T04-3 — D-10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { role: 'host', _id: 'host-user' };
    acquireLeaseMock.mockResolvedValue(true);
    runAutoDetectMock.mockResolvedValue(undefined);
    runMorningDigestMock.mockResolvedValue(undefined);
    runResetTodayMock.mockResolvedValue(undefined);
    rateLimitMock.mockResolvedValue(null);
  });

  it("counts a real run against the host's daily cap and returns its 429 without running the job", async () => {
    const { NextResponse } = await import('next/server');
    rateLimitMock.mockResolvedValueOnce(
      NextResponse.json({ error: 'rate_limited', retryAfter: 60 }, { status: 429, headers: { 'Retry-After': '60' } }),
    );
    const res = await POST(makeReq({ cron: 'morning-digest', dry_run: false }), { params: Promise.resolve({}) });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(rateLimitMock).toHaveBeenCalledWith('cronFire', 'host-user');
    expect(runMorningDigestMock).not.toHaveBeenCalled();
  });

  it('does not count a dry run against the cap, except the digest, which has no dry run', async () => {
    const res = await POST(makeReq({ cron: 'reset-today', dry_run: true }), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    expect(rateLimitMock).not.toHaveBeenCalled();
    await POST(makeReq({ cron: 'morning-digest', dry_run: true }), { params: Promise.resolve({}) });
    expect(rateLimitMock).toHaveBeenCalledWith('cronFire', 'host-user');
  });

  it('returns 403 for non-host user', async () => {
    mockUser = { role: 'member', _id: 'm' };
    const res = await POST(
      makeReq({ cron: 'auto-detect', dry_run: false }),
      { params: Promise.resolve({}) },
    );
    expect(res.status).toBe(403);
  });

  it('returns 400 for invalid cron name', async () => {
    const res = await POST(makeReq({ cron: 'invalid', dry_run: false }), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(400);
  });

  it('returns 400 for missing dry_run', async () => {
    const res = await POST(makeReq({ cron: 'auto-detect' }), { params: Promise.resolve({}) });
    expect(res.status).toBe(400);
  });

  it('returns 400 for malformed JSON body', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/cron-fire', {
      method: 'POST',
      body: 'not-json',
      headers: { 'content-type': 'application/json' },
    });
    const res = await POST(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(400);
  });

  it('returns 503 lease_unavailable when acquireLease returns false', async () => {
    acquireLeaseMock.mockResolvedValue(false);
    const res = await POST(makeReq({ cron: 'auto-detect', dry_run: false }), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('lease_unavailable');
  });

  it('invokes runAutoDetect with {dryRun} when cron=auto-detect', async () => {
    await POST(makeReq({ cron: 'auto-detect', dry_run: false }), {
      params: Promise.resolve({}),
    });
    expect(runAutoDetectMock).toHaveBeenCalledWith({ dryRun: false });
  });

  it('invokes runMorningDigest when cron=morning-digest dry_run=true', async () => {
    await POST(makeReq({ cron: 'morning-digest', dry_run: true }), {
      params: Promise.resolve({}),
    });
    // digest.ts is lane-locked; runMorningDigest is called without dryRun arg.
    expect(runMorningDigestMock).toHaveBeenCalled();
  });

  it('invokes runResetToday with {dryRun} when cron=reset-today', async () => {
    await POST(makeReq({ cron: 'reset-today', dry_run: true }), {
      params: Promise.resolve({}),
    });
    expect(runResetTodayMock).toHaveBeenCalledWith({ dryRun: true });
  });

  it('emits cron_manually_triggered audit with success=true on happy path', async () => {
    await POST(makeReq({ cron: 'auto-detect', dry_run: false }), {
      params: Promise.resolve({}),
    });
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'cron_manually_triggered',
        cron_name: 'auto-detect',
        dry_run: false,
        success: true,
      }),
    );
  });

  it('emits cron_manually_triggered audit with success=false + 500 when cron throws', async () => {
    runAutoDetectMock.mockRejectedValueOnce(new Error('blew up'));
    const res = await POST(makeReq({ cron: 'auto-detect', dry_run: false }), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(500);
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'cron_manually_triggered',
        cron_name: 'auto-detect',
        success: false,
        error_message: 'blew up',
      }),
    );
  });
  it('answers 400 (not 500) for a JSON body that is null, an array or a bare value, and runs nothing', async () => {
    for (const raw of ['null', '[]', '"auto-detect"', '42', 'true']) {
      const req = new NextRequest('http://localhost:3000/api/admin/cron-fire', {
        method: 'POST',
        body: raw,
        headers: { 'content-type': 'application/json' },
      });
      const res = await POST(req, { params: Promise.resolve({}) });
      expect(res.status, raw).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
    }
    expect(acquireLeaseMock).not.toHaveBeenCalled();
    expect(runAutoDetectMock).not.toHaveBeenCalled();
  });
});
