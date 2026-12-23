import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import SchedulerLease from './SchedulerLease';

describe('SchedulerLease model (Plan 15-01 T01-1/T01-2)', () => {
  it('has unique index on lease_key', () => {
    const indexes = SchedulerLease.schema.indexes() as [
      Record<string, unknown>,
      Record<string, unknown>,
    ][];
    // Mongoose surfaces unique:true on the schema via the path's options;
    // it also propagates into .indexes() as a derived entry.
    const uniqueLease = indexes.find(
      (i) => i[0]?.lease_key === 1 && i[1]?.unique === true,
    );
    expect(uniqueLease).toBeDefined();
  });

  it('has TTL index on expires_at with expireAfterSeconds 0', () => {
    const indexes = SchedulerLease.schema.indexes() as [
      Record<string, unknown>,
      Record<string, unknown>,
    ][];
    const ttl = indexes.find((i) => i[0]?.expires_at === 1 && i[1]?.expireAfterSeconds === 0);
    expect(ttl).toBeDefined();
  });

  it("defaults lease_key to 'global'", () => {
    const instance = new SchedulerLease({
      holder_id: 'test-instance',
      expires_at: new Date(Date.now() + 60_000),
    });
    expect(instance.lease_key).toBe('global');
  });

  it('requires holder_id and expires_at', () => {
    const instance = new SchedulerLease({});
    const err = instance.validateSync();
    expect(err).toBeDefined();
    expect(err?.errors?.holder_id).toBeDefined();
    expect(err?.errors?.expires_at).toBeDefined();
  });

  it("collection name is 'scheduler_lease' (singular, pinned)", () => {
    expect(SchedulerLease.collection.collectionName).toBe('scheduler_lease');
  });

  it('SchedulerLease.create signature accepts the documented shape (type-only)', () => {
    // type-only assertion — does NOT call mongoose at runtime
    const doc: Parameters<typeof SchedulerLease.create>[0] = {
      lease_key: 'global',
      holder_id: 'abc',
      acquired_at: new Date(),
      expires_at: new Date(),
    };
    expect(doc.holder_id).toBe('abc');
  });

  it('produces a valid model with a populated ObjectId', () => {
    const instance = new SchedulerLease({
      holder_id: 'tester',
      expires_at: new Date(Date.now() + 60_000),
    });
    expect(instance._id).toBeInstanceOf(mongoose.Types.ObjectId);
  });
});
