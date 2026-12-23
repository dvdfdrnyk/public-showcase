/**
 * N6: display names are unique between active members, by key; a GitHub
 * sign-up gets a deterministic suffix instead of failing. Real database.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { TEXT } from './limits';

let mongod: MongoMemoryServer;
let Account: typeof import('@/models/Account').default;
let isDisplayNameTaken: typeof import('./account-names').isDisplayNameTaken;
let pickSignUpName: typeof import('./account-names').pickSignUpName;
let nameOnActivation: typeof import('./account-names').nameOnActivation;
let findOrClaimV1Account: typeof import('./github-app').findOrClaimV1Account;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  ({ isDisplayNameTaken, pickSignUpName, nameOnActivation } = await import('./account-names'));
  ({ findOrClaimV1Account } = await import('./github-app'));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(async () => {
  await Account.deleteMany({});
});

let n = 0;
async function account(name: string, status: 'active' | 'pending' | 'suspended' | 'denied', extra: Record<string, unknown> = {}) {
  n += 1;
  return Account.create({ name, email: `a${n}@example.com`, status, ...extra });
}

describe('isDisplayNameTaken: only active accounts hold a name', () => {
  it('finds a collision with an active account, by key (case, width, spacing)', async () => {
    await account('David', 'active');
    expect(await isDisplayNameTaken('David')).toBe(true);
    expect(await isDisplayNameTaken('david')).toBe(true);
    expect(await isDisplayNameTaken('ＤＡＶＩＤ')).toBe(true);
    expect(await isDisplayNameTaken('Dave')).toBe(false);

    await account('Dana  Smith', 'active'); // stored before normalizing existed
    expect(await isDisplayNameTaken('dana smith')).toBe(true);
  });

  it('does not count a pending, suspended or denied account', async () => {
    await account('Pending Pat', 'pending');
    await account('Suspended Sam', 'suspended');
    await account('Denied Dee', 'denied');
    expect(await isDisplayNameTaken('Pending Pat')).toBe(false);
    expect(await isDisplayNameTaken('suspended sam')).toBe(false);
    expect(await isDisplayNameTaken('DENIED DEE')).toBe(false);
  });

  it('leaves out the account itself', async () => {
    const me = await account('David', 'active');
    expect(await isDisplayNameTaken('DAVID', me._id as mongoose.Types.ObjectId)).toBe(false);
    expect(await isDisplayNameTaken('DAVID', String(me._id))).toBe(false);
    await account('david', 'active');
    expect(await isDisplayNameTaken('David', String(me._id))).toBe(true);
  });
});

describe('pickSignUpName', () => {
  it('is the GitHub login when no account has its key', async () => {
    await account('someone-else', 'active');
    expect(await pickSignUpName('octocat', 1)).toBe('octocat');
  });

  it('adds -2, then -3, …: the first suffix whose key is free', async () => {
    await account('OctoCat', 'active');
    expect(await pickSignUpName('octocat', 7)).toBe('octocat-2');
    await account('octocat-2', 'active');
    expect(await pickSignUpName('octocat', 7)).toBe('octocat-3');
    // The same state gives the same answer: deterministic, not random.
    expect(await pickSignUpName('octocat', 7)).toBe('octocat-3');
    expect(await pickSignUpName('octocat', 99)).toBe('octocat-3');
  });

  it('avoids the names of pending, suspended and denied accounts too', async () => {
    await account('newbie', 'pending');
    expect(await pickSignUpName('newbie', 2)).toBe('newbie-2');
    await account('gone', 'suspended');
    expect(await pickSignUpName('GONE', 3)).toBe('GONE-2');
    await account('nope', 'denied');
    expect(await pickSignUpName('nope', 4)).toBe('nope-2');
  });

  it('never gives a name over the limit: the base is cut to make room for the suffix', async () => {
    const atLimit = 'a'.repeat(TEXT.displayName);
    expect(await pickSignUpName(atLimit, 5)).toBe(atLimit);
    await account(atLimit, 'active');
    const suffixed = await pickSignUpName(atLimit, 5);
    expect(suffixed).toBe(`${'a'.repeat(TEXT.displayName - 2)}-2`);
    expect(suffixed).toHaveLength(TEXT.displayName);
    // A login too long to be a name (a malformed API answer) falls back to github-<id>.
    expect(await pickSignUpName('b'.repeat(TEXT.displayName + 1), 6)).toBe('github-6');
  });
});

describe('nameOnActivation: never over the limit', () => {
  it('keeps a free name, and cuts the base before the suffix when an active member took it', async () => {
    const me = await account('Returning Rae', 'suspended');
    expect(await nameOnActivation('Returning Rae', String(me._id))).toBe('Returning Rae');
    const long = 'r'.repeat(TEXT.displayName);
    const other = await account(long, 'suspended');
    await account(long, 'active');
    const name = await nameOnActivation(long, String(other._id));
    expect(name).toBe(`${'r'.repeat(TEXT.displayName - 2)}-2`);
    expect(name.length).toBeLessThanOrEqual(TEXT.displayName);
  });

  it('cuts a name stored before the 64-character limit', async () => {
    const legacy = 'L'.repeat(100);
    // Written straight to the collection, as an account stored before the limit was.
    const { insertedId } = await Account.collection.insertOne({ name: legacy, email: 'legacy@example.com', status: 'suspended' });
    const name = await nameOnActivation(legacy, String(insertedId));
    expect(name).toBe('L'.repeat(TEXT.displayName));
  });
});

describe('GitHub sign-up (findOrClaimV1Account): a unique name, host approval unchanged', () => {
  const signUp = (github_id: number, github_login: string) =>
    findOrClaimV1Account({
      github_id,
      github_login,
      email: `${github_login.toLowerCase()}-${github_id}@example.com`,
      avatar_url: null,
      access_token_enc: 'enc-access',
      refresh_token_enc: 'enc-refresh',
    });

  it('the first account is the host and active; a later one whose login collides gets a suffix and waits', async () => {
    const first = await signUp(101, 'david');
    expect(first.is_new).toBe(true);
    expect(first.account).toMatchObject({ name: 'david', role: 'host', status: 'active', github_login: 'david' });

    // A different GitHub user whose login has the same key as the host's name.
    const second = await signUp(102, 'David');
    expect(second.is_new).toBe(true);
    expect(second.account).toMatchObject({ name: 'David-2', role: 'member', status: 'pending', github_login: 'David' });

    const third = await signUp(103, 'DAVID');
    expect(third.account).toMatchObject({ name: 'DAVID-3', role: 'member', status: 'pending' });

    const plain = await signUp(104, 'newcomer');
    expect(plain.account).toMatchObject({ name: 'newcomer', role: 'member', status: 'pending' });
  });

  it('stores the GitHub avatar GitHub answers with, and drops anything else', async () => {
    const githubAvatar = 'https://avatars.githubusercontent.com/u/301?v=4';
    const withAvatar = await findOrClaimV1Account({
      github_id: 301,
      github_login: 'pictured',
      email: 'pictured@example.com',
      avatar_url: githubAvatar,
      access_token_enc: 'enc-access',
      refresh_token_enc: 'enc-refresh',
    });
    expect(withAvatar.account).toMatchObject({ avatar_url: githubAvatar, github_avatar_url: githubAvatar });

    const odd = await findOrClaimV1Account({
      github_id: 302,
      github_login: 'odd-picture',
      email: 'odd@example.com',
      avatar_url: 'https://tracker.example.com/pixel.png',
      access_token_enc: 'enc-access',
      refresh_token_enc: 'enc-refresh',
    });
    expect(odd.account.avatar_url).toBeNull();
    expect(odd.account.github_avatar_url).toBeNull();
  });

  it('a returning member whose stored name is over today\'s 64-character limit still signs in, name untouched', async () => {
    const legacy = 'N'.repeat(90);
    // Written straight to the collection, as an account stored before the limit.
    await Account.collection.insertOne({
      name: legacy,
      email: 'legacy-signin@example.com',
      status: 'active',
      role: 'member',
      github_id: 401,
      github_login: 'legacy-login',
    });
    const again = await findOrClaimV1Account({
      github_id: 401,
      github_login: 'legacy-login-renamed',
      email: 'legacy-signin@example.com',
      avatar_url: 'https://avatars.githubusercontent.com/u/401?v=4',
      access_token_enc: 'enc-access-2',
      refresh_token_enc: 'enc-refresh-2',
    });
    expect(again.is_existing_v2).toBe(true);
    const stored = await Account.findOne({ github_id: 401 }).lean();
    expect(stored).toMatchObject({
      name: legacy,
      github_login: 'legacy-login-renamed',
      github_avatar_url: 'https://avatars.githubusercontent.com/u/401?v=4',
    });
  });

  it('a returning user keeps their name, even one another account now shares', async () => {
    const host = await signUp(201, 'host-user');
    await Account.updateOne({ _id: host.account._id }, { $set: { name: 'Chosen Name' } });
    await account('host-user', 'active'); // someone else took the login as a name since

    const again = await signUp(201, 'host-user');
    expect(again.is_existing_v2).toBe(true);
    expect(again.account.name).toBe('Chosen Name');
    expect(again.account).toMatchObject({ role: 'host', status: 'active' });
    expect(await Account.countDocuments({ github_id: 201 })).toBe(1);
  });
});
