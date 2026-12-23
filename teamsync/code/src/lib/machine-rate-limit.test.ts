import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;
let Account: any;
let MachineCredential: any;
let AuditLog: any;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function makeCredential(selector: string): Promise<{ credentialId: string; ownerId: string }> {
  const owner = await Account.create({
    name: `Owner-${selector}`,
    email: `${selector}@example.com`,
    status: 'active',
    tag_color: '#3B82F6',
  });
  const cred = await MachineCredential.create({
    selector,
    verifier_hash: Buffer.from('00'.repeat(32), 'hex'),
    owner_account_id: owner._id,
    kind: 'delegated',
    token_type: 'access',
    expires_at: new Date(Date.now() + 3_600_000),
    created_by: 'test-harness',
  });
  return { credentialId: cred._id.toString(), ownerId: owner._id.toString() };
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  MachineCredential = (await import('@/models/MachineCredential')).default;
  AuditLog = (await import('@/models/AuditLog')).default;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(() => {
  process.env.MACHINE_RATE_LIMIT_WINDOW_MS = '300';
  process.env.MACHINE_RATE_LIMIT_MAX = '3';
  process.env.MACHINE_RATE_LIMIT_ANOMALY_THRESHOLD = '5';
});

afterEach(() => {
  delete process.env.MACHINE_RATE_LIMIT_WINDOW_MS;
  delete process.env.MACHINE_RATE_LIMIT_MAX;
  delete process.env.MACHINE_RATE_LIMIT_ANOMALY_THRESHOLD;
});

describe('overRateLimit', () => {
  it('returns false under the limit, true once exceeded, then false again after the window advances', async () => {
    const { overRateLimit } = await import('@/lib/machine-rate-limit');
    const { credentialId } = await makeCredential('rl-window-test');

    // Windows are fixed 300ms buckets aligned to the clock (floor(now / 300)), so four calls
    // made at a random moment can straddle a boundary and reset the count. Start just after a
    // boundary so all four land in the same window.
    await sleep(300 - (Date.now() % 300) + 5);

    expect(await overRateLimit(credentialId)).toBe(false); // count=1
    expect(await overRateLimit(credentialId)).toBe(false); // count=2
    expect(await overRateLimit(credentialId)).toBe(false); // count=3 == max, not over yet
    expect(await overRateLimit(credentialId)).toBe(true); // count=4 > max=3

    // Advance past the 300ms window.
    await sleep(400);

    expect(await overRateLimit(credentialId)).toBe(false); // new window, count=1
  });

  it('advances last_used_at via bumpLastUsed', async () => {
    const { bumpLastUsed } = await import('@/lib/machine-rate-limit');
    const { credentialId } = await makeCredential('rl-last-used-test');

    const before = await MachineCredential.findById(credentialId).lean();
    expect(before.last_used_at).toBeNull();

    await bumpLastUsed(credentialId);

    const after = await MachineCredential.findById(credentialId).lean();
    expect(after.last_used_at).toBeInstanceOf(Date);
  });

  it('emits exactly one anomaly signal per window on a volume spike past the threshold', async () => {
    const { overRateLimit } = await import('@/lib/machine-rate-limit');
    const { credentialId } = await makeCredential('rl-anomaly-test');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    try {
      // Anomaly threshold is 5 — fire 8 calls within the same window.
      for (let i = 0; i < 8; i++) {
        await overRateLimit(credentialId);
      }

      const anomalyLogs = logSpy.mock.calls.filter(
        (args) => typeof args[0] === 'string' && args[0].includes('"anomaly":true'),
      );
      expect(anomalyLogs).toHaveLength(1);
      const parsed = JSON.parse(anomalyLogs[0][0] as string);
      expect(parsed.credential_id).toBe(credentialId);
    } finally {
      logSpy.mockRestore();
    }
  });

  it('writes exactly one durable machine_rate_anomaly_detected AuditLog row per window on a synthetic spike, attributed to the credential owner (directed addition — deferred anomaly→AuditLog channel)', async () => {
    const { overRateLimit } = await import('@/lib/machine-rate-limit');
    const { credentialId, ownerId } = await makeCredential('rl-anomaly-audit-test');

    // Anomaly threshold is 5 (beforeEach) — fire 8 calls within the same
    // window, passing the owner id exactly as withAuth's machine branch does.
    for (let i = 0; i < 8; i++) {
      await overRateLimit(credentialId, ownerId);
    }

    const rows = await AuditLog.find({
      action: 'machine_rate_anomaly_detected',
      account_id: ownerId,
    }).lean();

    expect(rows).toHaveLength(1); // exactly once per window, even across 8 calls
    expect(rows[0].success).toBe(false);
    expect(rows[0].error_message).toContain(credentialId);
  });

  it('falls back to the SYSTEM_ACTOR_ID sentinel when no owner id is passed (backward-compatible call shape)', async () => {
    const { overRateLimit } = await import('@/lib/machine-rate-limit');
    const { SYSTEM_ACTOR_ID } = await import('@/models/AuditLog');
    const { credentialId } = await makeCredential('rl-anomaly-no-owner-test');

    for (let i = 0; i < 8; i++) {
      await overRateLimit(credentialId); // no ownerAccountId — mirrors plan 21-04's original 1-arg call shape
    }

    // Scoped by credentialId too (not just the shared SYSTEM_ACTOR_ID sentinel,
    // which the prior test in this suite also writes to) — this test's own
    // property is "this credential's spike wrote exactly one row", not "the
    // sentinel has exactly one row across the whole file".
    const rows = await AuditLog.find({
      action: 'machine_rate_anomaly_detected',
      account_id: SYSTEM_ACTOR_ID,
      error_message: { $regex: credentialId },
    }).lean();
    expect(rows).toHaveLength(1);
  });
});
