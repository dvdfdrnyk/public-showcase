import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { seedAccountSecrets, expectNoAccountSecrets } from '@/test-utils/account-secrets';
import { TEXT } from '@/lib/limits';

let mongod: MongoMemoryServer;
let Account: any;
let testCookie: string;
let testAccountId: string;
let hostCookie: string;
let otherAccountId: string;
let otherCookie: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-account-id';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;

  const account = await Account.create({
    name: 'Dave',
    email: 'dave@example.com',
    status: 'active',
    tag_color: '#EF4444',
  });
  testAccountId = String(account._id);
  testCookie = await makeAuthCookie(testAccountId);

  const host = await Account.create({ name: 'Host', email: 'host@example.com', status: 'active', role: 'host' });
  hostCookie = await makeAuthCookie(String(host._id));
  const other = await Account.create({ name: 'Other Member', email: 'other-member@example.com', status: 'active' });
  otherAccountId = String(other._id);
  otherCookie = await makeAuthCookie(otherAccountId);
});

async function patchAccount(accountId: string, body: Record<string, unknown>, cookie?: string) {
  const { PATCH } = await import('@/app/api/accounts/[id]/route');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const req = new NextRequest(`http://localhost/api/accounts/${accountId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body),
  });
  return PATCH(req, { params: Promise.resolve({ id: accountId }) });
}

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('PATCH /api/accounts/[id]', () => {
  it('updates name field', async () => {
    const { PATCH } = await import('@/app/api/accounts/[id]/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}`, {
      method: 'PATCH',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'David Updated' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.name).toBe('David Updated');
    expect(body.account.token).toBeUndefined();
  });

  it('updates tag_color field', async () => {
    const { PATCH } = await import('@/app/api/accounts/[id]/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}`, {
      method: 'PATCH',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_color: '#ff0000' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.tag_color).toBe('#ff0000');
  });

  it('updates avatar_url field', async () => {
    const { PATCH } = await import('@/app/api/accounts/[id]/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}`, {
      method: 'PATCH',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.avatar_url).toBe('https://avatars.githubusercontent.com/u/1001?v=4');
  });

  it('returns 404 for nonexistent account', async () => {
    // A host may edit any account, so a host reaches the not-found answer; a
    // member asking about an id that isn't theirs gets 403 before any lookup.
    const fakeId = new mongoose.Types.ObjectId().toString();
    const res = await patchAccount(fakeId, { name: 'Ghost' }, hostCookie);
    expect(res.status).toBe(404);
  });

  describe('who may change an account', () => {
    it("lets the account's owner change their own name, colour and picture", async () => {
      const res = await patchAccount(
        otherAccountId,
        { name: 'Renamed Self', tag_color: '#123456', avatar_url: 'https://avatars.githubusercontent.com/u/1002?v=4' },
        otherCookie,
      );
      expect(res.status).toBe(200);
      const { account } = await res.json();
      expect(account.name).toBe('Renamed Self');
      expect(account.tag_color).toBe('#123456');
      expect(account.avatar_url).toBe('https://avatars.githubusercontent.com/u/1002?v=4');
    });

    it("lets a host change another member's account", async () => {
      const res = await patchAccount(otherAccountId, { name: 'Renamed By Host' }, hostCookie);
      expect(res.status).toBe(200);
      expect((await res.json()).account.name).toBe('Renamed By Host');
    });

    it("returns 403 to a member changing someone else's account, and changes nothing", async () => {
      const before = await Account.findById(otherAccountId).lean();
      for (const body of [{ name: 'Hijacked' }, { tag_color: '#000000' }, { avatar_url: 'https://avatars.githubusercontent.com/u/1003?v=4' }]) {
        const res = await patchAccount(otherAccountId, body, testCookie);
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
      }
      const after = await Account.findById(otherAccountId).lean();
      expect(after.name).toBe(before.name);
      expect(after.tag_color).toBe(before.tag_color);
      expect(after.avatar_url).toBe(before.avatar_url);
    });

    it('returns 401 to an unauthenticated request', async () => {
      const res = await patchAccount(otherAccountId, { name: 'Anonymous' });
      expect(res.status).toBe(401);
    });
  });
});

describe('secret account fields never leave the server', () => {
  async function getAccount(accountId: string, cookie: string) {
    const { GET } = await import('@/app/api/accounts/[id]/route');
    const req = new NextRequest(`http://localhost/api/accounts/${accountId}`, {
      method: 'GET',
      headers: { Cookie: cookie },
    });
    return GET(req, { params: Promise.resolve({ id: accountId }) });
  }

  beforeAll(async () => {
    await seedAccountSecrets(testAccountId);
    await seedAccountSecrets(otherAccountId);
  });

  it('GET leaves them out for another member, the owner and a host', async () => {
    for (const cookie of [testCookie, otherCookie, hostCookie]) {
      const res = await getAccount(otherAccountId, cookie);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.account.name).toBeDefined();
      expectNoAccountSecrets(body);
    }
  });

  it('the PATCH response leaves them out for the owner and a host', async () => {
    for (const cookie of [otherCookie, hostCookie]) {
      const res = await patchAccount(otherAccountId, { tag_color: '#abcdef' }, cookie);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.account.tag_color).toBe('#abcdef');
      expectNoAccountSecrets(body);
    }
  });
});

describe("GET /api/accounts/[id]: an account's own settings are self-only", () => {
  async function getAccount(accountId: string, cookie: string) {
    const { GET } = await import('@/app/api/accounts/[id]/route');
    const req = new NextRequest(`http://localhost/api/accounts/${accountId}`, { method: 'GET', headers: { Cookie: cookie } });
    return GET(req, { params: Promise.resolve({ id: accountId }) });
  }
  const SELF_ONLY = ['notification_preferences', 'followed_projects', 'preload_prefs', 'machine_access_opt_in', 'unread_count', 'email_suppressed', 'view_preference'];

  beforeAll(async () => {
    await Account.updateOne(
      { _id: otherAccountId },
      { $set: { machine_access_opt_in: true, unread_count: 4, email_suppressed: true, view_preference: 'table' } },
    );
  });

  it('another member gets the roster fields only', async () => {
    const res = await getAccount(otherAccountId, testCookie);
    expect(res.status).toBe(200);
    const { account } = await res.json();
    expect(typeof account.name).toBe('string');
    expect(account.email).toBe('other-member@example.com');
    for (const field of SELF_ONLY) expect(account[field], field).toBeUndefined();
  });

  it('the owner and a host get the self-only settings too', async () => {
    for (const cookie of [otherCookie, hostCookie]) {
      const res = await getAccount(otherAccountId, cookie);
      expect(res.status).toBe(200);
      const { account } = await res.json();
      expect(account.notification_preferences).toBeDefined();
      expect(account.machine_access_opt_in).toBe(true);
      expect(account.unread_count).toBe(4);
    }
  });

  it('answers 404 for an id that is not an ObjectId', async () => {
    expect((await getAccount('not-an-id', hostCookie)).status).toBe(404);
  });
});

describe('DELETE /api/accounts/[id]: only suspended or denied accounts', () => {
  async function deleteAccount(accountId: string, cookie: string) {
    const { DELETE } = await import('@/app/api/accounts/[id]/route');
    const req = new NextRequest(`http://localhost/api/accounts/${accountId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    return DELETE(req, { params: Promise.resolve({ id: accountId }) });
  }

  it('lets a host delete a denied account, so a Deny is not a dead end', async () => {
    const denied = await Account.create({ name: 'Denied', email: 'denied@example.com', status: 'denied' });
    expect((await deleteAccount(String(denied._id), hostCookie)).status).toBe(200);
    expect(await Account.findById(denied._id).lean()).toBeNull();
  });

  it('lets a host delete a suspended account', async () => {
    const gone = await Account.create({ name: 'Gone', email: 'gone@example.com', status: 'suspended' });
    expect((await deleteAccount(String(gone._id), hostCookie)).status).toBe(200);
  });

  it('refuses to delete an active or pending account, and refuses a member', async () => {
    const pending = await Account.create({ name: 'Waiting', email: 'waiting@example.com', status: 'pending' });
    expect((await deleteAccount(String(pending._id), hostCookie)).status).toBe(400);
    expect((await deleteAccount(otherAccountId, hostCookie)).status).toBe(400);
    const denied = await Account.create({ name: 'Denied 2', email: 'denied2@example.com', status: 'denied' });
    expect((await deleteAccount(String(denied._id), otherCookie)).status).toBe(403);
    expect(await Account.findById(pending._id).lean()).not.toBeNull();
    expect(await Account.findById(denied._id).lean()).not.toBeNull();
  });
});

describe('PATCH /api/accounts/[id]: field validation', () => {
  it('refuses a tag_color that is not a hex colour, since it lands in a style attribute', async () => {
    for (const tag_color of ['red; position: fixed', '#12345', '#GGGGGG', 123]) {
      const res = await patchAccount(testAccountId, { tag_color }, testCookie);
      expect(res.status, String(tag_color)).toBe(400);
    }
    const stored = await Account.findById(testAccountId).lean();
    expect(stored.tag_color).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('takes a name of exactly 64 characters, and refuses 65 with the shared sentence', async () => {
    const ok = await patchAccount(testAccountId, { name: 'n'.repeat(TEXT.displayName) }, testCookie);
    expect(ok.status).toBe(200);
    expect((await ok.json()).account.name).toBe('n'.repeat(TEXT.displayName));
    const res = await patchAccount(testAccountId, { name: 'n'.repeat(TEXT.displayName + 1) }, testCookie);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'name_too_long', message: 'Name must be 64 characters or fewer.' });
    expect((await Account.findById(testAccountId).lean()).name).toBe('n'.repeat(TEXT.displayName));
  });

  it('avatar_url: a GitHub avatar (the live data\'s 53-character form included) or null passes', async () => {
    const live = 'https://avatars.githubusercontent.com/u/12345678?v=4';
    expect(live.length).toBeLessThanOrEqual(53);
    for (const avatar_url of [live, 'https://avatars.githubusercontent.com/u/1?v=4', null]) {
      const res = await patchAccount(testAccountId, { avatar_url }, testCookie);
      expect(res.status, String(avatar_url)).toBe(200);
      expect((await res.json()).account.avatar_url).toBe(avatar_url);
    }
    const atLimit = `https://avatars.githubusercontent.com/u/1?${'v'.repeat(TEXT.avatarUrl - 42)}`;
    expect(atLimit).toHaveLength(TEXT.avatarUrl);
    expect((await patchAccount(testAccountId, { avatar_url: atLimit }, testCookie)).status).toBe(200);
  });

  it('avatar_url: any other host, scheme or shape is refused 400, and nothing is stored', async () => {
    const before = (await Account.findById(testAccountId).lean()).avatar_url;
    for (const avatar_url of [
      'https://example.com/avatar.png',
      'http://avatars.githubusercontent.com/u/1',
      'https://avatars.githubusercontent.com.evil.example/u/1',
      'https://avatars.githubusercontent.com@evil.example/u/1',
      'https://avatars.githubusercontent.com/u/1"onerror="x',
      'https://avatars.githubusercontent.com/u/1 2',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      '/api/files/not-an-id',
      '//evil.example/x.png',
    ]) {
      const res = await patchAccount(testAccountId, { avatar_url }, testCookie);
      expect(res.status, avatar_url).toBe(400);
    }
    const overLimit = `https://avatars.githubusercontent.com/u/1?${'v'.repeat(TEXT.avatarUrl - 41)}`;
    expect(overLimit).toHaveLength(TEXT.avatarUrl + 1);
    const res = await patchAccount(testAccountId, { avatar_url: overLimit }, testCookie);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'avatar_url must be 512 characters or fewer.' });
    expect((await Account.findById(testAccountId).lean()).avatar_url).toBe(before);
  });

  it('avatar_url: null removes the picture', async () => {
    const githubAvatar = 'https://avatars.githubusercontent.com/u/77?v=4';
    expect((await patchAccount(testAccountId, { avatar_url: githubAvatar }, testCookie)).status).toBe(200);
    const res = await patchAccount(testAccountId, { avatar_url: null }, testCookie);
    expect(res.status).toBe(200);
    expect((await res.json()).account.avatar_url).toBeNull();
    expect((await Account.findById(testAccountId).lean()).avatar_url).toBeNull();
  });

  it('a name and picture stored before the limits never block a save that sends them back unchanged (as Settings does)', async () => {
    const legacyName = 'L'.repeat(90);
    const legacyAvatar = `https://gravatar.example.com/avatar/${'a'.repeat(600)}`;
    // Written straight to the collection, as an account stored before the limits.
    const { insertedId } = await Account.collection.insertOne({
      name: legacyName,
      email: 'legacy-profile@example.com',
      status: 'active',
      tag_color: '#111111',
      avatar_url: legacyAvatar,
    });
    const legacyId = String(insertedId);
    const legacyCookie = await makeAuthCookie(legacyId);

    // What Settings sends on a colour change: the stored name and picture as they are.
    const res = await patchAccount(legacyId, { name: legacyName, tag_color: '#222222', avatar_url: legacyAvatar }, legacyCookie);
    expect(res.status).toBe(200);
    const stored = await Account.findById(legacyId).lean();
    expect(stored).toMatchObject({ name: legacyName, avatar_url: legacyAvatar, tag_color: '#222222' });

    // A change is checked as usual: a new picture on another host, or a new name over 64.
    expect((await patchAccount(legacyId, { avatar_url: 'https://gravatar.example.com/other' }, legacyCookie)).status).toBe(400);
    expect((await patchAccount(legacyId, { name: `${legacyName}x` }, legacyCookie)).status).toBe(400);
    // Replacing the legacy picture with an allowed one, or removing it, works.
    expect((await patchAccount(legacyId, { avatar_url: null }, legacyCookie)).status).toBe(200);
    expect((await Account.findById(legacyId).lean()).avatar_url).toBeNull();
    // A shorter name replaces the long one.
    const renamed = await patchAccount(legacyId, { name: 'Short Name' }, legacyCookie);
    expect(renamed.status).toBe(200);
    expect((await Account.findById(legacyId).lean()).name).toBe('Short Name');
  });

  it("avatar_url: an /api/files picture must be the caller's own upload (403 otherwise)", async () => {
    const someoneElsesFile = `/api/files/${new mongoose.Types.ObjectId().toString()}`;
    expect((await patchAccount(testAccountId, { avatar_url: someoneElsesFile }, testCookie)).status).toBe(403);
  });

  it('refuses a name that is not a non-empty string, and an avatar_url that is not a string', async () => {
    expect((await patchAccount(testAccountId, { name: '' }, testCookie)).status).toBe(400);
    expect((await patchAccount(testAccountId, { name: { $ne: null } }, testCookie)).status).toBe(400);
    expect((await patchAccount(testAccountId, { name: 'x'.repeat(TEXT.displayName + 1) }, testCookie)).status).toBe(400);
    expect((await patchAccount(testAccountId, { avatar_url: { $gt: '' } }, testCookie)).status).toBe(400);
  });
});

describe('PATCH /api/accounts/[id]: names are normalized and unique between active members (N6)', () => {
  let memberId: string;
  let memberCookie: string;

  beforeAll(async () => {
    const member = await Account.create({ name: 'N6 Member', email: 'n6-member@example.com', status: 'active' });
    memberId = String(member._id);
    memberCookie = await makeAuthCookie(memberId);
    await Account.create({ name: 'Taken Name', email: 'n6-taken@example.com', status: 'active' });
    await Account.create({ name: 'Waiting Name', email: 'n6-waiting@example.com', status: 'pending' });
    await Account.create({ name: 'Suspended Name', email: 'n6-suspended@example.com', status: 'suspended' });
  });

  const storedName = async (id: string) => (await Account.findById(id).lean()).name;

  it('stores the normalized form: NFKC, one space between words, trimmed', async () => {
    const res = await patchAccount(memberId, { name: '  Ｊａｎｅ \u3000  Doe  ' }, memberCookie);
    expect(res.status).toBe(200);
    expect((await res.json()).account.name).toBe('Jane Doe');
    expect(await storedName(memberId)).toBe('Jane Doe');
  });

  it('answers 400 with a sentence for a bidi override, a zero-width space, a BOM or a lone surrogate', async () => {
    const before = await storedName(memberId);
    for (const name of ['Jane\u202EeoD', 'Ja\u200Bne', '\uFEFFJane', 'Jane\uD83D']) {
      const res = await patchAccount(memberId, { name }, memberCookie);
      expect(res.status, JSON.stringify(name)).toBe(400);
      expect(await res.json()).toEqual({
        error: 'name_invisible_characters',
        message: 'Names cannot contain control or invisible formatting characters.',
      });
    }
    expect(await storedName(memberId)).toBe(before);
  });

  it('counts the 64-character limit after normalizing', async () => {
    const padded = `  ${'a'.repeat(40)}      ${'b'.repeat(23)}  `; // 64 once collapsed
    expect((await patchAccount(memberId, { name: padded }, memberCookie)).status).toBe(200);
    expect(await storedName(memberId)).toHaveLength(TEXT.displayName);
    expect((await patchAccount(memberId, { name: '\uFDFA'.repeat(4) }, memberCookie)).status).toBe(400);
  });

  it("answers 409 when another active member's name has the same key, and changes nothing", async () => {
    const before = await storedName(memberId);
    for (const name of ['Taken Name', 'taken name', 'ＴＡＫＥＮ　ＮＡＭＥ', ' Taken   Name ']) {
      const res = await patchAccount(memberId, { name, tag_color: '#111111' }, memberCookie);
      expect(res.status, name).toBe(409);
      expect(await res.json()).toEqual({ error: 'name_taken', message: 'Another member already uses this name.' });
    }
    const after = await Account.findById(memberId).lean();
    expect(after.name).toBe(before);
    expect(after.tag_color).not.toBe('#111111');
  });

  it('answers 409 to a host renaming a member onto another active name too', async () => {
    const res = await patchAccount(memberId, { name: 'TAKEN NAME' }, hostCookie);
    expect(res.status).toBe(409);
  });

  it("does not count a pending or suspended account's name", async () => {
    expect((await patchAccount(memberId, { name: 'waiting name' }, memberCookie)).status).toBe(200);
    expect((await patchAccount(memberId, { name: 'Suspended Name' }, memberCookie)).status).toBe(200);
    expect(await storedName(memberId)).toBe('Suspended Name');
  });

  it('lets a member keep their name, or change only its case, with every save', async () => {
    await patchAccount(memberId, { name: 'Jane Doe' }, memberCookie);
    expect((await patchAccount(memberId, { name: 'Jane Doe', tag_color: '#222222' }, memberCookie)).status).toBe(200);
    expect((await patchAccount(memberId, { name: 'JANE DOE' }, memberCookie)).status).toBe(200);
    expect(await storedName(memberId)).toBe('JANE DOE');
  });

  it('two members who already shared a key can still save their colour', async () => {
    // Stored before the rule: the same key on two active accounts.
    const twin = await Account.create({ name: 'jane doe', email: 'n6-twin@example.com', status: 'active' });
    const res = await patchAccount(memberId, { name: 'JANE DOE', tag_color: '#333333' }, memberCookie);
    expect(res.status).toBe(200);
    expect((await res.json()).account.tag_color).toBe('#333333');
    await Account.deleteOne({ _id: twin._id });
  });
});
