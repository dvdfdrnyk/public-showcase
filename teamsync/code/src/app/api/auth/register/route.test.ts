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

describe('POST /api/auth/register', () => {
  // v1 todos (route now returns 410 Gone in v2.0 cutover per Plan 10-03 T5 — kept for traceability)
  it.todo("creates account with status: 'pending', role: 'member', and returns 201");
  it.todo('rejects duplicate email with 409');
  it.todo('rejects missing name/email/password with 400');

  // Plan 10-03 T5: v2.0 cutover — self-registration via password retired.
  it.todo("returns 410 Gone with { error: 'gone', message: ... } in v2.0 cutover (Plan 10-03 T5)");
});
