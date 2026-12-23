import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { seedAccountSecrets, expectNoAccountSecrets } from '@/test-utils/account-secrets';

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

describe('PATCH /api/auth/accounts/:id/status', () => {
  it.todo("host can approve pending account → status: 'active'");
  it.todo("host can deny pending account → status: 'denied'");
  it.todo("host can suspend active account → status: 'suspended'");
  it.todo("host can reactivate suspended account → status: 'active'");
  it.todo('non-host returns 403');
  it.todo('host cannot change their own role');
});

describe('PATCH /api/auth/accounts/:id/status: response', () => {
  let hostCookie: string;
  let targetId: string;

  beforeAll(async () => {
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const Account = (await import('@/models/Account')).default;
    const host = await Account.create({ name: 'Host', email: 'status-host@example.com', status: 'active', role: 'host' });
    const target = await Account.create({ name: 'Pending Member', email: 'status-target@example.com', status: 'pending' });
    hostCookie = await makeAuthCookie(String(host._id));
    targetId = String(target._id);
    await seedAccountSecrets(targetId);
  });

  it("never returns the account's secret fields to the host", async () => {
    const { PATCH } = await import('@/app/api/auth/accounts/[id]/status/route');
    const req = new NextRequest(`http://localhost/api/auth/accounts/${targetId}/status`, {
      method: 'PATCH',
      headers: { Cookie: hostCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: targetId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.status).toBe('active');
    expectNoAccountSecrets(body);
  });
});

// Names are unique between active members (lib/account-names.ts, N6): an
// account a team admin approves or reactivates must not bring back a name an
// active member took while it was away.
describe('PATCH /api/auth/accounts/:id/status: names stay unique', () => {
  async function setStatus(cookie: string, id: string, status: string) {
    const { PATCH } = await import('@/app/api/auth/accounts/[id]/status/route');
    const res = await PATCH(
      new NextRequest(`http://localhost/api/auth/accounts/${id}/status`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(res.status).toBe(200);
    return (await res.json()).account as { name: string; status: string };
  }

  it('reactivating a suspended member whose name an active member took gives the first free suffix', async () => {
    const Account = (await import('@/models/Account')).default;
    const host = await Account.create({ name: 'Unique Host', email: 'uniq-host@example.com', status: 'active', role: 'host' });
    const cookie = await makeAuthCookie(String(host._id));
    const away = await Account.create({ name: 'Rowan Field', email: 'rowan-away@example.com', status: 'suspended' });
    // While away, two active members took the name and its first suffix (by key).
    await Account.create({ name: 'ROWAN  FIELD', email: 'rowan-active@example.com', status: 'active' });
    await Account.create({ name: 'Rowan Field-2', email: 'rowan-two@example.com', status: 'active' });
    const back = await setStatus(cookie, String(away._id), 'active');
    expect(back.status).toBe('active');
    expect(back.name).toBe('Rowan Field-3');
  });

  it('an approval whose name is free keeps it, and other changes never rename', async () => {
    const Account = (await import('@/models/Account')).default;
    const host = await Account.create({ name: 'Second Host', email: 'uniq-host-2@example.com', status: 'active', role: 'host' });
    const cookie = await makeAuthCookie(String(host._id));
    const pending = await Account.create({ name: 'Sasha Lane', email: 'sasha@example.com', status: 'pending' });
    expect((await setStatus(cookie, String(pending._id), 'active')).name).toBe('Sasha Lane');
    const twin = await Account.create({ name: 'sasha lane', email: 'sasha-twin@example.com', status: 'pending' });
    // Denying is not activating: the name is left alone.
    expect((await setStatus(cookie, String(twin._id), 'denied')).name).toBe('sasha lane');
  });
});
