import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Account from '@/models/Account';
import AuditLog, { SYSTEM_ACTOR_ID } from '@/models/AuditLog';
import { ensureSystemAccount } from './system-account';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('recordAudit (dual-write + never-throw per D-NEW-7)', () => {
  it.todo('writes an AuditLog row with timestamp set to current Date');
  it.todo("emits a console.log line with { tag: 'audit' } structured prefix after successful DB insert");
  it.todo('console.log emission contains all input fields (action, success, repo, etc.)');
  it.todo(
    'does NOT throw when DB connection is unavailable (D-NEW-7); emits console.log with dual_write_failed: true instead',
  );
  it.todo('dual_write_failed line includes the original input fields + error message');
  it.todo('swallows console.log errors silently without affecting return value');
  it.todo('accepts all 10 AuditAction enum values without throwing');
  it.todo(
    'rejects an unknown action value via Mongoose enum validation, but recordAudit itself still does not throw (dual_write_failed emitted)',
  );
  it.todo(
    'accepts SYSTEM_ACTOR_ID as account_id (string form) for org-gate failure audits (D-NEW-2)',
  );
  it.todo(
    'accepts SYSTEM_ACTOR_ID as account_id for no-verified-email failure audits (D-NEW-4)',
  );
  it.todo(
    'returns Promise<void> — callers can fire-and-forget (sign-in callback proceeds even if recordAudit takes time)',
  );
});

describe('ensureSystemAccount → SYSTEM_ACTOR_ID populate (v2.1 reserved Account)', () => {
  it('seeds a suspended system Account that no-actor AuditLog rows populate to', async () => {
    // First call creates the reserved doc; a re-run is a strict no-op (idempotent).
    const first = await ensureSystemAccount();
    expect(first.created).toBe(true);
    const second = await ensureSystemAccount();
    expect(second.created).toBe(false);

    // Exactly one system Account exists at the sentinel _id.
    expect(await Account.countDocuments({ role: 'system' })).toBe(1);
    const seeded = await Account.findById(SYSTEM_ACTOR_ID).lean<{
      name: string;
      status: string;
      role: string;
      github_id: number;
    }>();
    expect(seeded).not.toBeNull();
    expect(seeded!.name).toBe('system');
    expect(seeded!.status).toBe('suspended');
    expect(seeded!.role).toBe('system');
    expect(seeded!.github_id).toBe(0);

    // An AuditLog row using the sentinel now .populate()s to the readable stub
    // instead of returning null.
    await AuditLog.create({
      account_id: new mongoose.Types.ObjectId(SYSTEM_ACTOR_ID),
      action: 'oauth_signin_failed_not_in_org',
      success: false,
      timestamp: new Date(),
    });

    const row = (await AuditLog.findOne({ action: 'oauth_signin_failed_not_in_org' })
      .populate('account_id')
      .lean()) as unknown as {
      account_id: { name: string; status: string } | null;
    } | null;

    expect(row).not.toBeNull();
    expect(row!.account_id).toBeTruthy();
    expect(row!.account_id!.name).toBe('system');
    expect(row!.account_id!.status).toBe('suspended');
  });
});
