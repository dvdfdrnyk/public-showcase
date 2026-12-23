import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import AuditLog from './AuditLog';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
});

describe('AuditLog model — action enum, indexes, TTL, SYSTEM_ACTOR_ID (D-09 + D-NEW-2/4/8)', () => {
  it.todo('registers AuditLog model idempotently across module re-imports');
  it.todo('rejects action values outside the enum');
  it.todo('accepts all 10 documented action values');
  it.todo('accepts oauth_signin_failed_not_in_org with account_id=SYSTEM_ACTOR_ID');
  it.todo('accepts oauth_signin_failed_no_verified_email with account_id=SYSTEM_ACTOR_ID');
  it.todo('creates compound index on account_id + timestamp');
  it.todo("exports SYSTEM_ACTOR_ID as '000000000000000000000000'");
});

describe('AuditLog Phase 15 enum + optional fields (Plan 15-01 per D-11/12/13)', () => {
  const PHASE_15_ACTIONS = [
    'cron_fired_auto_detect',
    'cron_fired_morning_digest',
    'cron_fired_reset_today',
    'cron_manually_triggered',
    'bootstrap_failed',
    'bootstrap_recovered',
    'health_check_failed',
  ] as const;

  for (const action of PHASE_15_ACTIONS) {
    it(`accepts Phase 15 action: ${action}`, () => {
      const doc = new AuditLog({
        account_id: new mongoose.Types.ObjectId(),
        action,
        success: true,
        timestamp: new Date(),
      });
      const err = doc.validateSync();
      expect(err).toBeUndefined();
    });
  }

  it('rejects unknown actions', () => {
    const doc = new AuditLog({
      account_id: new mongoose.Types.ObjectId(),
      action: 'fake_invalid_action' as never,
      success: true,
      timestamp: new Date(),
    });
    const err = doc.validateSync();
    expect(err).toBeDefined();
    expect(err?.errors?.action).toBeDefined();
  });

  it('optional dry_run boolean field accepts true and false', () => {
    for (const value of [true, false]) {
      const doc = new AuditLog({
        account_id: new mongoose.Types.ObjectId(),
        action: 'cron_fired_auto_detect',
        success: true,
        timestamp: new Date(),
        dry_run: value,
      });
      expect(doc.validateSync()).toBeUndefined();
    }
  });

  it('cron_name accepts auto-detect | morning-digest | reset-today', () => {
    for (const cron of ['auto-detect', 'morning-digest', 'reset-today'] as const) {
      const doc = new AuditLog({
        account_id: new mongoose.Types.ObjectId(),
        action: 'cron_manually_triggered',
        success: true,
        timestamp: new Date(),
        cron_name: cron,
      });
      expect(doc.validateSync()).toBeUndefined();
    }
  });

  it('cron_name rejects unknown cron names', () => {
    const doc = new AuditLog({
      account_id: new mongoose.Types.ObjectId(),
      action: 'cron_manually_triggered',
      success: true,
      timestamp: new Date(),
      cron_name: 'unknown-cron' as never,
    });
    const err = doc.validateSync();
    expect(err).toBeDefined();
    expect(err?.errors?.cron_name).toBeDefined();
  });

  it('health_check_reason accepts the 3 enum values', () => {
    for (const reason of ['db_disconnected', 'db_connect_failed', 'bootstrap_failed'] as const) {
      const doc = new AuditLog({
        account_id: new mongoose.Types.ObjectId(),
        action: 'health_check_failed',
        success: false,
        timestamp: new Date(),
        health_check_reason: reason,
      });
      expect(doc.validateSync()).toBeUndefined();
    }
  });

  it('bootstrap_failed_detail accepts {error_message, at}', () => {
    const doc = new AuditLog({
      account_id: new mongoose.Types.ObjectId(),
      action: 'bootstrap_failed',
      success: false,
      timestamp: new Date(),
      bootstrap_failed_detail: { error_message: 'boom', at: new Date() },
    });
    expect(doc.validateSync()).toBeUndefined();
  });

  it('cumulative enum count is at least 33 (Phase 10/11/12/14 + Phase 15)', () => {
    const enumValues = (AuditLog.schema.path('action') as unknown as { enumValues: string[] })
      .enumValues;
    expect(enumValues.length).toBeGreaterThanOrEqual(33);
    // All 7 Phase 15 actions present:
    for (const action of PHASE_15_ACTIONS) {
      expect(enumValues).toContain(action);
    }
  });
});
