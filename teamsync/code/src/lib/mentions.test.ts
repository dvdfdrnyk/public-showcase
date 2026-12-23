import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;
let parseMentions: typeof import('./mentions').parseMentions;
const ids: Record<string, mongoose.Types.ObjectId> = {};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  for (const [key, name, status] of [
    ['author', 'Author', 'active'],
    ['alice', 'Alice', 'active'],
    ['bob', 'Bob', 'active'],
    ['dotted', 'J.Doe', 'active'],
    ['jxdoe', 'JxDoe', 'active'],
    ['gone', 'Gone', 'suspended'],
  ] as const) {
    ids[key] = (await Account.create({ name, email: `${key}@example.com`, status }))._id as mongoose.Types.ObjectId;
  }
  ({ parseMentions } = await import('./mentions'));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

const names = (found: mongoose.Types.ObjectId[]) =>
  found.map((id) => Object.keys(ids).find((k) => String(ids[k]) === String(id))).sort();

describe('parseMentions', () => {
  test('extracts @name tokens, case-insensitively, without the author, deduplicated', async () => {
    expect(names(await parseMentions('hi @alice and @BOB and @Alice, also @author', ids.author))).toEqual([
      'alice',
      'bob',
    ]);
  });

  test('returns nothing without a mention, or for a bare @', async () => {
    expect(await parseMentions('no mentions here', ids.author)).toEqual([]);
    expect(await parseMentions('meet @ 2pm', ids.author)).toEqual([]);
  });

  test('matches each name literally: regex characters in a token are not a pattern', async () => {
    // `@a|.*` used to match every account; now it matches none.
    expect(await parseMentions('@a|.*', ids.author)).toEqual([]);
    expect(await parseMentions('@.*', ids.author)).toEqual([]);
    // `.` is a literal dot: @J.Doe finds J.Doe, not JxDoe.
    expect(names(await parseMentions('thanks @J.Doe', ids.author))).toEqual(['dotted']);
  });

  test('an unbalanced token no longer throws (which dropped every notification for the reply)', async () => {
    expect(names(await parseMentions('@a( and @alice', ids.author))).toEqual(['alice']);
  });

  test('does not notify suspended or other non-active accounts', async () => {
    expect(await parseMentions('@Gone', ids.author)).toEqual([]);
  });

  test('matches two-word names exactly as the composer inserts them, and not inside an email address', async () => {
    const Account = (await import('@/models/Account')).default;
    const dana = await Account.create({ name: 'Dana Smith', email: 'dana@example.com', status: 'active' });
    expect((await parseMentions('thanks @Dana Smith for the review', ids.author)).map(String)).toEqual([String(dana._id)]);
    expect(await parseMentions('mail jo@alice.example', ids.author)).toEqual([]);
    // A longer name wins over a shorter one it starts with.
    const danaS = await Account.create({ name: 'Dana', email: 'dana2@example.com', status: 'active' });
    expect((await parseMentions('@Dana Smith', ids.author)).map(String)).toEqual([String(dana._id)]);
    expect((await parseMentions('@Dana, hi', ids.author)).map(String)).toEqual([String(danaS._id)]);
  });

  test('matches by name key (N6): a fullwidth or differently-cased mention reaches the member', async () => {
    expect(names(await parseMentions('thanks @ＡＬＩＣＥ', ids.author))).toEqual(['alice']);
    expect(names(await parseMentions('thanks @aLiCe and @ｂｏｂ', ids.author))).toEqual(['alice', 'bob']);
    // A fullwidth at sign starts a mention too (NFKC folds ＠ to @).
    expect(names(await parseMentions('cc ＠Alice', ids.author))).toEqual(['alice']);
    // Still not inside a word, and still active accounts only.
    expect(await parseMentions('mail jo@ＡＬＩＣＥ.example', ids.author)).toEqual([]);
    expect(await parseMentions('@ＧＯＮＥ', ids.author)).toEqual([]);
  });

  test('matches a two-word name by key, and the member whose stored name has the same key', async () => {
    const Account = (await import('@/models/Account')).default;
    const kim = await Account.create({ name: 'Kim  Lee', email: 'kim@example.com', status: 'active' }); // stored before normalizing
    expect((await parseMentions('@ＫＩＭ  ＬＥＥ please look', ids.author)).map(String)).toEqual([String(kim._id)]);
    await Account.deleteOne({ _id: kim._id });
  });

  test('notifies at most 20 distinct names per reply', async () => {
    const Account = (await import('@/models/Account')).default;
    const names = Array.from({ length: 21 }, (_, i) => `Member ${String(i).padStart(2, '0')}`);
    for (const [i, name] of names.entries()) {
      await Account.create({ name, email: `member${i}@example.com`, status: 'active' });
    }
    const found = await parseMentions(names.map((n) => `@${n}`).join(' '), ids.author);
    expect(found).toHaveLength(20);
  });
});
