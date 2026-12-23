import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;
let Account: any;

/**
 * §5.4 #4 (SR-06/T-04) + §5.4 #6 (SR-10/T-07) + SR-11 field-list proof for
 * `code/src/lib/machine-projection.ts`. Seeds synthetic accounts covering all
 * three consent states machine-projection.ts must handle identically:
 *   - opted-in (`machine_access_opt_in: true`, created via Mongoose so the
 *     schema default path is exercised)
 *   - explicitly opted-out (`machine_access_opt_in: false`)
 *   - field entirely ABSENT (inserted via the raw driver collection, bypassing
 *     Mongoose's schema-default-on-save, to simulate a pre-existing document
 *     that predates this field — the exact case SR-10/G-10's "not backfilled"
 *     guarantee depends on)
 * Every seeded account also carries populated secret-bearing fields so the
 * blob-exclusion assertions have something to actually exclude.
 */
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;

  await Account.create({
    name: 'Alice (opted-in)',
    email: 'alice@example.com',
    status: 'active',
    tag_color: '#3B82F6',
    github_login: 'alice-gh',
    machine_access_opt_in: true,
    password_hash: 'bcrypt$fake-hash-alice',
    github_oauth_token_enc: 'enc:fake-access-token-alice',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token-alice',
  });

  await Account.create({
    name: 'Bob (explicitly opted-out)',
    email: 'bob@example.com',
    status: 'active',
    tag_color: '#10B981',
    github_login: 'bob-gh',
    machine_access_opt_in: false,
    password_hash: 'bcrypt$fake-hash-bob',
    github_oauth_token_enc: 'enc:fake-access-token-bob',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token-bob',
  });

  // Raw driver insert — bypasses Mongoose's create()-time schema default, so
  // machine_access_opt_in is genuinely ABSENT on this document (existing-doc
  // simulation, per the plan's explicit instruction).
  await mongoose.connection.collection('accounts').insertOne({
    name: 'Carol (field absent — existing-doc simulation)',
    email: 'carol@example.com',
    status: 'active',
    role: 'member',
    tag_color: '#F59E0B',
    github_login: 'carol-gh',
    password_hash: 'bcrypt$fake-hash-carol',
    github_oauth_token_enc: 'enc:fake-access-token-carol',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token-carol',
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('getMachineRoster', () => {
  it('never returns the OAuth token blobs or the password hash field, for any account (SR-06/T-04)', async () => {
    const { getMachineRoster } = await import('@/lib/machine-projection');
    const roster = await getMachineRoster();
    expect(roster.length).toBe(3);
    for (const account of roster as any[]) {
      expect(account.password_hash).toBeUndefined();
      expect(account.github_oauth_token_enc).toBeUndefined();
      expect(account.github_oauth_refresh_token_enc).toBeUndefined();
    }
  });

  it('returns email + github_login only for the opted-in account (SR-10/T-07, including the absent-field default-off case)', async () => {
    const { getMachineRoster } = await import('@/lib/machine-projection');
    const roster = (await getMachineRoster()) as any[];

    const alice = roster.find((a) => a.name === 'Alice (opted-in)');
    const bob = roster.find((a) => a.name === 'Bob (explicitly opted-out)');
    const carol = roster.find((a) => a.name === 'Carol (field absent — existing-doc simulation)');
    expect(alice).toBeDefined();
    expect(bob).toBeDefined();
    expect(carol).toBeDefined();

    expect(alice.email).toBe('alice@example.com');
    expect(alice.github_login).toBe('alice-gh');

    expect(bob.email).toBeUndefined();
    expect(bob.github_login).toBeUndefined();

    // Absent-field case: no positive backfill, treated identically to false.
    expect(carol.machine_access_opt_in).toBeUndefined();
    expect(carol.email).toBeUndefined();
    expect(carol.github_login).toBeUndefined();
  });

  it('returns no key outside the documented MACHINE_ACCOUNT_FIELDS list (SR-11)', async () => {
    const { getMachineRoster, MACHINE_ACCOUNT_FIELDS } = await import('@/lib/machine-projection');
    const roster = (await getMachineRoster()) as any[];
    const allowedKeys = new Set([...Object.keys(MACHINE_ACCOUNT_FIELDS), '_id']);

    for (const account of roster) {
      for (const key of Object.keys(account)) {
        expect(allowedKeys.has(key)).toBe(true);
      }
    }
  });
});

describe('projectMachineAccount', () => {
  it('applies the same consent gate to a single already-projected account object', async () => {
    const { projectMachineAccount } = await import('@/lib/machine-projection');

    const optedIn = projectMachineAccount({
      name: 'Alice',
      email: 'alice@example.com',
      github_login: 'alice-gh',
      machine_access_opt_in: true,
    });
    expect(optedIn.email).toBe('alice@example.com');
    expect(optedIn.github_login).toBe('alice-gh');

    const optedOut = projectMachineAccount({
      name: 'Bob',
      email: 'bob@example.com',
      github_login: 'bob-gh',
      machine_access_opt_in: false,
    });
    expect(optedOut.email).toBeUndefined();
    expect(optedOut.github_login).toBeUndefined();

    // Field entirely absent on the input object — treated identically to false.
    const fieldAbsent = projectMachineAccount({
      name: 'Carol',
      email: 'carol@example.com',
      github_login: 'carol-gh',
    });
    expect(fieldAbsent.email).toBeUndefined();
    expect(fieldAbsent.github_login).toBeUndefined();
  });
});
