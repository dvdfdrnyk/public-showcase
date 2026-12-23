import { describe, it, expect } from 'vitest';
import { Account, Project, Update, ActivityLog, Notification, RevokedToken, RequestLog } from '@/models';

describe('Mongoose models', () => {
  it('all 7 models can be imported without errors', () => {
    expect(Account).toBeDefined();
    expect(Project).toBeDefined();
    expect(Update).toBeDefined();
    expect(ActivityLog).toBeDefined();
    expect(Notification).toBeDefined();
    expect(RevokedToken).toBeDefined();
    expect(RequestLog).toBeDefined();
  });

  it('Account schema has email unique index (token index removed)', () => {
    const indexes = Account.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    const emailIdx = indexes.find((i) => i[0]?.email === 1);
    const tokenIdx = indexes.find((i) => i[0]?.token === 1);
    expect(emailIdx?.[1]).toMatchObject({ unique: true });
    expect(tokenIdx).toBeUndefined();
  });

  it('RevokedToken schema has TTL index on expires_at', () => {
    const indexes = RevokedToken.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    const ttl = indexes.find((i) => i[0].expires_at === 1 && i[1]?.expireAfterSeconds === 0);
    expect(ttl).toBeDefined();
  });

  it('RequestLog schema has TTL index on timestamp (90 days)', () => {
    const indexes = RequestLog.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    const ttl = indexes.find((i) => i[0].timestamp === 1 && i[1]?.expireAfterSeconds === 7776000);
    expect(ttl).toBeDefined();
  });

  it('Project schema has tags.slug, active_workers, and status+tracking_mode indexes', () => {
    const indexes = Project.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    expect(indexes.some((i) => i[0]['tags.slug'] === 1)).toBe(true);
    expect(indexes.some((i) => i[0].active_workers === 1)).toBe(true);
    expect(indexes.some((i) => i[0].status === 1 && i[0].tracking_mode === 1)).toBe(true);
  });

  it('Update schema has project_id+date and project_id+updated_at indexes', () => {
    const indexes = Update.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    expect(indexes.some((i) => i[0].project_id === 1 && i[0].date === -1)).toBe(true);
    expect(indexes.some((i) => i[0].project_id === 1 && i[0].updated_at === -1)).toBe(true);
  });

  it('ActivityLog schema has project_id+date index', () => {
    const indexes = ActivityLog.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    expect(indexes.some((i) => i[0].project_id === 1 && i[0].date === -1)).toBe(true);
  });

  it('Notification schema has TTL index on created_at', () => {
    const indexes = Notification.schema.indexes() as [Record<string, unknown>, Record<string, unknown>][];
    const ttl = indexes.find((i) => i[0].created_at === 1 && i[1]?.expireAfterSeconds === 7776000);
    expect(ttl).toBeDefined();
  });
});
