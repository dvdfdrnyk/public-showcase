import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let mockUser: { role: string; _id: string } = { role: 'host', _id: 'host-user' };
vi.mock('@/lib/auth', () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) => handler(req, ctx, mockUser),
}));

vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

const findOneMock = vi.fn();
const updateOneMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/models/SystemConfig', () => {
  const findOne = vi.fn(() => ({ lean: () => findOneMock() }));
  return {
    default: {
      findOne,
      updateOne: (...args: unknown[]) => updateOneMock(...args),
    },
  };
});

const runBootstrapMock = vi.fn();
vi.mock('@/lib/bootstrap', () => ({
  runBootstrapIfNeeded: () => runBootstrapMock(),
}));

const recordAuditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/audit', () => ({
  recordAudit: (...args: unknown[]) => recordAuditMock(...args),
}));

import { POST } from './route';

function makeReq() {
  return new NextRequest('http://localhost:3000/api/admin/rebootstrap', { method: 'POST' });
}

describe('POST /api/admin/rebootstrap (Plan 15-04 T04-7 — D-13)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { role: 'host', _id: 'host-user' };
    findOneMock.mockResolvedValue(null);
    runBootstrapMock.mockResolvedValue(undefined);
  });

  it('returns 403 for non-host', async () => {
    mockUser = { role: 'member', _id: 'm' };
    const res = await POST(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
  });

  it('returns 200 no-op when no bootstrap_failed flag', async () => {
    findOneMock.mockResolvedValue(null);
    const res = await POST(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: 'no bootstrap failure to recover' });
    expect(runBootstrapMock).not.toHaveBeenCalled();
  });

  it('clears the flag + invokes runBootstrapIfNeeded + emits bootstrap_recovered on success', async () => {
    findOneMock.mockResolvedValue({
      key: 'bootstrap',
      bootstrap_failed: { at: new Date(), error_message: 'old failure' },
    });
    runBootstrapMock.mockResolvedValue(undefined);

    const res = await POST(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    expect(runBootstrapMock).toHaveBeenCalled();
    // The $unset was applied via updateOne BEFORE the retry.
    expect(updateOneMock).toHaveBeenCalledWith(
      { key: 'bootstrap' },
      { $unset: { bootstrap_failed: '' } },
    );
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'bootstrap_recovered', success: true }),
    );
  });

  it('re-persists the flag + emits bootstrap_failed audit + 500 when runBootstrapIfNeeded throws', async () => {
    findOneMock.mockResolvedValue({
      key: 'bootstrap',
      bootstrap_failed: { at: new Date(), error_message: 'first failure' },
    });
    runBootstrapMock.mockRejectedValueOnce(new Error('retry failed'));

    const res = await POST(makeReq(), { params: Promise.resolve({}) });
    expect(res.status).toBe(500);

    // After failure, re-persist must use $set { bootstrap_failed: ... } with upsert.
    const setCall = updateOneMock.mock.calls.find(
      (args) => JSON.stringify(args[1]).includes('"bootstrap_failed"') && !JSON.stringify(args[1]).includes('$unset'),
    );
    expect(setCall).toBeDefined();
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'bootstrap_failed', success: false, error_message: 'retry failed' }),
    );
    // The raw message stays in the audit row; the response carries no error text.
    expect(JSON.stringify(await res.json())).not.toContain('retry failed');
  });

  it('idempotent — second call with no flag is no-op (runBootstrap not re-called)', async () => {
    findOneMock.mockResolvedValue(null);
    await POST(makeReq(), { params: Promise.resolve({}) });
    await POST(makeReq(), { params: Promise.resolve({}) });
    expect(runBootstrapMock).not.toHaveBeenCalled();
  });
});
