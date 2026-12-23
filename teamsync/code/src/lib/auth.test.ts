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

describe('withAuth (JWT + denylist + DB status)', () => {
  it.todo('returns 401 when no token cookie present');
  it.todo('returns 401 when JWT signature is invalid');
  it.todo('returns 401 when JWT is expired');
  it.todo('returns 401 when jti is in revoked_tokens (denylist check)');
  it.todo("returns 401 when account status is 'pending' (even with valid unrevoked token)");
  it.todo("returns 401 when account status is 'suspended'");
  it.todo("returns 401 when account status is 'denied'");
  it.todo('calls handler with user object when token is valid and account is active');
  it.todo('logs request to request_logs collection (fire-and-forget)');
});
