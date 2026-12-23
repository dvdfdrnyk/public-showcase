import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

vi.mock('@/models/Account', () => ({
  default: {
    updateMany: vi.fn().mockResolvedValue({ modifiedCount: 3 }),
    countDocuments: vi.fn().mockResolvedValue(5),
  },
}));

import Account from '@/models/Account';

describe('runResetToday', () => {
  let runResetToday: (options?: { dryRun?: boolean }) => Promise<void>;

  beforeEach(async () => {
    vi.clearAllMocks();
    // Reset mock return values after clearAllMocks
    (Account.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ modifiedCount: 3 });
    (Account.countDocuments as ReturnType<typeof vi.fn>).mockResolvedValue(5);
    const mod = await import('./reset-today-status');
    runResetToday = mod.runResetToday;
  });

  it('calls Account.updateMany({}, { $set: { working_on_today: [] } }) exactly once', async () => {
    await runResetToday();

    expect(Account.updateMany).toHaveBeenCalledOnce();
    expect(Account.updateMany).toHaveBeenCalledWith({}, { $set: { working_on_today: [] } });
  });

  it('does not throw when updateMany succeeds', async () => {
    await expect(runResetToday()).resolves.toBeUndefined();
  });

  // Phase 15 Plan 15-03 T03-6 — dry-run coverage (D-09)
  it('runResetToday with dryRun=true does NOT call updateMany', async () => {
    await runResetToday({ dryRun: true });
    expect(Account.updateMany).not.toHaveBeenCalled();
  });

  it('runResetToday with dryRun=true calls countDocuments and logs DRY_RUN', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await runResetToday({ dryRun: true });
    expect(Account.countDocuments).toHaveBeenCalledOnce();
    expect(logSpy.mock.calls.some((args) => /DRY_RUN: would clear/.test(String(args[0])))).toBe(
      true,
    );
    expect(logSpy.mock.calls.some((args) => /5 accounts/.test(String(args[0])))).toBe(true);
    logSpy.mockRestore();
  });

  it('runResetToday with explicit dryRun=false behaves like default (calls updateMany)', async () => {
    await runResetToday({ dryRun: false });
    expect(Account.updateMany).toHaveBeenCalledOnce();
  });
});
