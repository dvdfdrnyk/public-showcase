import { describe, it, expect, vi, beforeEach } from 'vitest';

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

// v2.0.7: bootstrap now fires ensureSystemAccount() (fire-and-forget). Mock it so
// the unit test never touches a real Account model / DB connection.
const ensureSystemAccountMock = vi.fn().mockResolvedValue({ created: false });
vi.mock('@/lib/system-account', () => ({
  ensureSystemAccount: () => ensureSystemAccountMock(),
}));

describe('bootstrapWithFailurePersistence (Plan 15-05 — D-13)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findOneMock.mockResolvedValue(null);
    runBootstrapMock.mockResolvedValue(undefined);
  });

  it('emits bootstrap_recovered when prior failure existed and bootstrap succeeds', async () => {
    findOneMock.mockResolvedValue({ bootstrap_failed: { at: new Date(), error_message: 'old' } });
    runBootstrapMock.mockResolvedValue(undefined);

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await bootstrapWithFailurePersistence();

    expect(updateOneMock).toHaveBeenCalledWith(
      { key: 'bootstrap' },
      { $unset: { bootstrap_failed: '' } },
    );
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'bootstrap_recovered', success: true }),
    );
  });

  it('does NOT emit bootstrap_recovered on first-time successful boot (no prior failure)', async () => {
    findOneMock.mockResolvedValue(null);
    runBootstrapMock.mockResolvedValue(undefined);

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await bootstrapWithFailurePersistence();

    expect(recordAuditMock).not.toHaveBeenCalled();
  });

  it('persists bootstrap_failed on runBootstrapIfNeeded throw', async () => {
    findOneMock.mockResolvedValue(null);
    runBootstrapMock.mockRejectedValueOnce(new Error('boom'));

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await bootstrapWithFailurePersistence();

    const setCall = updateOneMock.mock.calls.find((args) => {
      const update = args[1] as { $set?: { bootstrap_failed?: unknown } };
      return !!update?.$set?.bootstrap_failed;
    });
    expect(setCall).toBeDefined();
    expect(recordAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'bootstrap_failed',
        success: false,
        error_message: 'boom',
      }),
    );
  });

  it('does NOT re-throw on bootstrap failure (server continues starting)', async () => {
    findOneMock.mockResolvedValue(null);
    runBootstrapMock.mockRejectedValueOnce(new Error('boom'));

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await expect(bootstrapWithFailurePersistence()).resolves.toBeUndefined();
  });

  it('silently absorbs recordAudit failures on the success-recovery path', async () => {
    findOneMock.mockResolvedValue({ bootstrap_failed: { at: new Date(), error_message: 'old' } });
    runBootstrapMock.mockResolvedValue(undefined);
    recordAuditMock.mockRejectedValueOnce(new Error('audit DB down'));

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await expect(bootstrapWithFailurePersistence()).resolves.toBeUndefined();
  });

  it('silently absorbs SystemConfig.updateOne failure on the failure-persist path', async () => {
    findOneMock.mockResolvedValue(null);
    runBootstrapMock.mockRejectedValueOnce(new Error('boom'));
    updateOneMock.mockRejectedValueOnce(new Error('persist DB down'));

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await expect(bootstrapWithFailurePersistence()).resolves.toBeUndefined();
  });

  it('returns early without throwing when initial DB read fails', async () => {
    const { connectDB } = await import('@/lib/db');
    (connectDB as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('atlas unreachable'));

    const { bootstrapWithFailurePersistence } = await import('./bootstrap-runner');
    await expect(bootstrapWithFailurePersistence()).resolves.toBeUndefined();
    // No bootstrap retry attempted when initial state check fails.
    expect(runBootstrapMock).not.toHaveBeenCalled();
  });
});
