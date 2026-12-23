import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('connectDB', () => {
  it('returns a Mongoose connection', async () => {
    const { connectDB } = await import('@/lib/db');
    const conn = await connectDB();
    expect(conn.connection.readyState).toBe(1); // 1 = connected
  });

  it('reuses cached connection on second call', async () => {
    const { connectDB } = await import('@/lib/db');
    const conn1 = await connectDB();
    const conn2 = await connectDB();
    expect(conn1).toBe(conn2);
  });
});
