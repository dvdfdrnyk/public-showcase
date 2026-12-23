import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { seedAccountSecrets, expectNoAccountSecrets } from '@/test-utils/account-secrets';

let mongod: MongoMemoryServer;
let accountId: string;
let cookie: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-auth-me';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const account = await Account.create({ name: 'Signed In', email: 'me@example.com', status: 'active' });
  accountId = String(account._id);
  cookie = await makeAuthCookie(accountId);
  await seedAccountSecrets(accountId);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('GET /api/auth/me', () => {
  async function callMe(headers: Record<string, string> = {}) {
    const { GET } = await import('@/app/api/auth/me/route');
    const req = new NextRequest('http://localhost/api/auth/me', { method: 'GET', headers });
    return GET(req, { params: Promise.resolve({}) });
  }

  it("returns the signed-in account without its secret fields, including the old token", async () => {
    const res = await callMe({ Cookie: cookie });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(String(body.user._id)).toBe(accountId);
    expect(body.user.name).toBe('Signed In');
    expectNoAccountSecrets(body);
  });

  it('returns 401 when not signed in', async () => {
    expect((await callMe()).status).toBe(401);
  });
});
