import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';

  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
});

describe('Account schema — v2 OAuth-only fields (D-NEW-5 + D-NEW-3 + D-NEW-1)', () => {
  it.todo('allows creation with email + github_id + github_login (v2 OAuth-only account)');
  it.todo('rejects duplicate github_id (unique enforcement)');
  it.todo('allows multiple accounts with same github_login (NOT unique — usernames change)');
  it.todo('allows multiple v1 accounts with github_id=null (sparse semantics on github_id index)');
  it.todo('persists github_oauth_token_enc and github_oauth_refresh_token_enc independently');
  it.todo('password_retired_at defaults to null; settable on v1 claim flow');
  it.todo('github_avatar_url is nullable');
});

describe('Account view_preference — E-02 DB-persisted projects-list view', () => {
  const uniqueEmail = () => `vp-${Date.now()}-${Math.random().toString(36).slice(2)}@x.test`;

  it('defaults view_preference to "grid" on a hydrated (non-lean) doc', async () => {
    const Account = (await import('./Account')).default;
    const a = await Account.create({ name: 'VP', email: uniqueEmail(), status: 'active' });
    expect(a.view_preference).toBe('grid');
    await Account.deleteOne({ _id: a._id });
  });

  it('persists a set view_preference', async () => {
    const Account = (await import('./Account')).default;
    const a = await Account.create({ name: 'VP', email: uniqueEmail(), status: 'active' });
    await Account.updateOne({ _id: a._id }, { $set: { view_preference: 'table' } });
    const reloaded = await Account.findById(a._id).lean();
    expect(reloaded?.view_preference).toBe('table');
    await Account.deleteOne({ _id: a._id });
  });

  it('rejects an invalid view_preference (enum)', async () => {
    const Account = (await import('./Account')).default;
    await expect(
      Account.create({
        name: 'VP',
        email: uniqueEmail(),
        status: 'active',
        view_preference: 'carousel',
      }),
    ).rejects.toThrow();
  });
});

describe('Account preload_prefs — E-06 Phase 2 per-user cache-warming prefs', () => {
  const uniqueEmail = () => `pp-${Date.now()}-${Math.random().toString(36).slice(2)}@x.test`;

  it('defaults preload_prefs to the Phase-1 behavior on a hydrated doc', async () => {
    const Account = (await import('./Account')).default;
    const a = await Account.create({ name: 'PP', email: uniqueEmail(), status: 'active' });
    expect(a.preload_prefs?.enabled).toBe(true);
    expect(a.preload_prefs?.contributor).toBe(true);
    expect(a.preload_prefs?.following).toBe(true);
    expect(a.preload_prefs?.active_only).toBe(true);
    expect(a.preload_prefs?.max_projects).toBe(6);
    await Account.deleteOne({ _id: a._id });
  });

  it('persists partial preload_prefs updates', async () => {
    const Account = (await import('./Account')).default;
    const a = await Account.create({ name: 'PP', email: uniqueEmail(), status: 'active' });
    await Account.updateOne(
      { _id: a._id },
      { $set: { 'preload_prefs.enabled': false, 'preload_prefs.max_projects': 12 } },
    );
    const reloaded = await Account.findById(a._id).lean();
    expect(reloaded?.preload_prefs?.enabled).toBe(false);
    expect(reloaded?.preload_prefs?.max_projects).toBe(12);
    // Untouched fields keep their defaults.
    expect(reloaded?.preload_prefs?.contributor).toBe(true);
    expect(reloaded?.preload_prefs?.following).toBe(true);
    await Account.deleteOne({ _id: a._id });
  });
});
