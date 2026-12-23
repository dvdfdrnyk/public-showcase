import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock everything the route depends on before the import.
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

// Hoisted mongoose mock: NextResponse.json import works as normal, but
// mongoose.connection.readyState is controllable. Use a class-shaped ObjectId
// so `new mongoose.Types.ObjectId(...)` works.
const mongooseMock = vi.hoisted(() => {
  class FakeObjectId {
    value: string;
    constructor(s?: string) {
      this.value = s ?? '000000000000000000000000';
    }
    toString() {
      return this.value;
    }
  }
  return {
    connection: { readyState: 1 },
    Types: { ObjectId: FakeObjectId as unknown as new (s?: string) => FakeObjectId },
  };
});
vi.mock('mongoose', () => ({ default: mongooseMock }));

vi.mock('@/models/SystemConfig', () => ({
  default: { findOne: vi.fn() },
}));

vi.mock('@/models/AuditLog', () => ({
  default: { findOne: vi.fn() },
}));

vi.mock('@/lib/audit', () => ({
  recordAudit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/version', () => ({
  getAppVersion: () => 'v-test',
}));

import SystemConfig from '@/models/SystemConfig';
import AuditLog from '@/models/AuditLog';
import { recordAudit } from '@/lib/audit';

function chainable<T>(value: T) {
  return {
    sort: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

describe('/api/health (Plan 15-04 T04-1 — D-12 full overhaul)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mongooseMock.connection.readyState = 1;
  });

  it('returns 200 {ok: true, version} when DB connected AND no bootstrap_failed', async () => {
    (SystemConfig.findOne as ReturnType<typeof vi.fn>).mockReturnValue(chainable({ key: 'bootstrap' }));

    const { GET } = await import('./route');
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: 'v-test' });
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('returns 503 db_disconnected when readyState !== 1', async () => {
    mongooseMock.connection.readyState = 0;
    (AuditLog.findOne as ReturnType<typeof vi.fn>).mockReturnValue(chainable(null));

    const { GET } = await import('./route');
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'db_disconnected' });
  });

  it('returns 503 bootstrap_failed when SystemConfig has the flag', async () => {
    const failedDetail = { at: new Date(), error_message: 'test error' };
    (SystemConfig.findOne as ReturnType<typeof vi.fn>).mockReturnValue(
      chainable({ key: 'bootstrap', bootstrap_failed: failedDetail }),
    );
    (AuditLog.findOne as ReturnType<typeof vi.fn>).mockReturnValue(chainable(null));

    const { GET } = await import('./route');
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toBe('bootstrap_failed');
    expect(body.detail).toBeDefined();
    // Public route: when it failed, never the raw error message.
    expect(JSON.stringify(body)).not.toContain('test error');
  });

  it('returns 503 db_connect_failed when connectDB throws', async () => {
    const { connectDB } = await import('@/lib/db');
    (connectDB as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('connect blew up'));
    (AuditLog.findOne as ReturnType<typeof vi.fn>).mockReturnValue(chainable(null));

    const { GET } = await import('./route');
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'db_connect_failed' });
  });

  it('emits health_check_failed audit on first 503; debounces within 60s', async () => {
    mongooseMock.connection.readyState = 0;
    // First call: no recent audit → emit.
    (AuditLog.findOne as ReturnType<typeof vi.fn>).mockReturnValueOnce(chainable(null));
    const { GET } = await import('./route');
    await GET();
    expect(recordAudit).toHaveBeenCalledTimes(1);

    // Second call: recent audit (now) → debounce → skip emit.
    (AuditLog.findOne as ReturnType<typeof vi.fn>).mockReturnValueOnce(
      chainable({ timestamp: new Date() }),
    );
    await GET();
    expect(recordAudit).toHaveBeenCalledTimes(1); // still 1 — debounced
  });

  it('does NOT audit on 200 success path', async () => {
    (SystemConfig.findOne as ReturnType<typeof vi.fn>).mockReturnValue(chainable({ key: 'bootstrap' }));
    const { GET } = await import('./route');
    await GET();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('the demo copy reports its own connection, with no bootstrap check and no audit', async () => {
    const { connectDB } = await import('@/lib/db');
    process.env.DEMO_MODE = 'true';
    mongooseMock.connection.readyState = 0; // the demo copy never opens the default connection
    try {
      const { GET } = await import('./route');
      const ok = await GET();
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ ok: true, version: 'v-test' });

      (connectDB as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('unreachable'));
      const down = await GET();
      expect(down.status).toBe(503);
      expect(await down.json()).toEqual({ ok: false, error: 'db_connect_failed' });

      expect(SystemConfig.findOne).not.toHaveBeenCalled();
      expect(AuditLog.findOne).not.toHaveBeenCalled();
      expect(recordAudit).not.toHaveBeenCalled();
    } finally {
      delete process.env.DEMO_MODE;
    }
  });

  it('does not require auth (no withAuth wrapper)', async () => {
    // If withAuth were applied, the route would have to be called via Next.js
    // routing context. We just call GET() directly, which works for unwrapped routes.
    (SystemConfig.findOne as ReturnType<typeof vi.fn>).mockReturnValue(chainable({ key: 'bootstrap' }));
    const { GET } = await import('./route');
    const res = await GET();
    expect(res.status).toBe(200);
  });
});
