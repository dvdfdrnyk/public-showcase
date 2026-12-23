import { describe, it, beforeAll, afterAll } from 'vitest';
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

describe('POST /api/auth/login', () => {
  // v1 todos (route now returns 410 Gone in v2.0 cutover per Plan 10-03 T5 — kept for traceability)
  it.todo('valid credentials + active account → 200 with Set-Cookie header containing JWT');
  it.todo('invalid password → 401');
  it.todo('non-existent email → 401');
  it.todo("pending account → 200 with redirect: '/pending'");
  it.todo("denied account → 200 with redirect: '/login?error=denied'");
  it.todo("suspended account → 200 with redirect: '/login?error=suspended'");

  // Plan 10-03 T5: v2.0 cutover — password sign-in retired.
  it.todo("returns 410 Gone with { error: 'gone', message: ... } in v2.0 cutover (Plan 10-03 T5)");
});
