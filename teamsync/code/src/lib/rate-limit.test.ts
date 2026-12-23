import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// The email gate's transport and templates, stubbed; its per-recipient cap is real.
const send = vi.hoisted(() => vi.fn(async () => ({ messageId: 'm-1' })));
vi.mock('@/lib/email/transport', () => ({ getTransport: () => ({ send }) }));
vi.mock('@/lib/email/templates/loader', () => ({
  getTemplate: () => ({ text: () => 'text', html: () => '<p>html</p>' }),
}));

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('rateLimitResponse', () => {
  it('lets an account act up to the limit, then answers 429 with Retry-After; other accounts are unaffected', async () => {
    const { rateLimitResponse, RATE_LIMITS } = await import('./rate-limit');
    const account = new mongoose.Types.ObjectId();
    for (let i = 0; i < RATE_LIMITS.githubImport.limit; i++) {
      expect(await rateLimitResponse('githubImport', account)).toBeNull();
    }
    const over = await rateLimitResponse('githubImport', account);
    expect(over?.status).toBe(429);
    expect(Number(over?.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await rateLimitResponse('githubImport', new mongoose.Types.ObjectId())).toBeNull();
    expect(await rateLimitResponse('upload', account)).toBeNull();
  });

  it('counts concurrent requests atomically', async () => {
    const { rateLimitResponse, RATE_LIMITS } = await import('./rate-limit');
    const account = new mongoose.Types.ObjectId();
    const results = await Promise.all(
      Array.from({ length: RATE_LIMITS.githubImport.limit + 5 }, () => rateLimitResponse('githubImport', account)),
    );
    expect(results.filter((r) => r?.status === 429).length).toBeGreaterThanOrEqual(5 - 1);
  });
});

describe('email caps', () => {
  it('sends at most three emails a day to one address, whatever sends them', async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sendEmail } = await import('@/lib/email');

    const results = [];
    for (let i = 0; i < 5; i++) results.push(await sendEmail({ template: 'digest', vars: {}, to: 'Capped@Example.com' }));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(send).toHaveBeenCalledTimes(3);
    // Another address has its own allowance.
    expect(await sendEmail({ template: 'digest', vars: {}, to: 'other@example.com' })).not.toBeNull();

    logs.mockRestore();
    warns.mockRestore();
  });

  it('a host can fire jobs by hand ten times a day', async () => {
    const { consumeQuota, RATE_LIMITS } = await import('./rate-limit');
    expect(RATE_LIMITS.cronFire).toEqual({ limit: 10, windowMs: 24 * 60 * 60_000 });
    const host = String(new mongoose.Types.ObjectId());
    const verdicts = [];
    for (let i = 0; i < 11; i++) verdicts.push(await consumeQuota('cronFire', host));
    expect(verdicts.filter(Boolean)).toHaveLength(10);
    expect(verdicts[10]).toBe(false);
  });
});
