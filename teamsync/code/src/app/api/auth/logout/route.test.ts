import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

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

describe('POST /api/auth/logout', () => {
  it.todo('adds jti to revoked_tokens collection');
  it.todo('clears token cookie (Set-Cookie with maxAge=0)');
  it.todo('returns 200 { ok: true }');

  it("refuses a cross-site POST (no forced sign-out from another site) and allows the app's own", async () => {
    const { POST } = await import('./route');
    const crossSite = await POST(
      new NextRequest('http://localhost:3000/api/auth/logout', { method: 'POST', headers: { 'Sec-Fetch-Site': 'cross-site' } }),
    );
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get('set-cookie')).toBeNull();

    const sameOrigin = await POST(
      new NextRequest('http://localhost:3000/api/auth/logout', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin' } }),
    );
    expect(sameOrigin.status).toBe(200);
    expect(sameOrigin.headers.get('set-cookie')).toMatch(/token=;/);
  });
});
