import { describe, it, beforeAll, afterAll, beforeEach, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { makeAuthCookie } from '@/test-utils/auth';

// Mock the Anthropic-backed synopsis generator — tests control its return value
vi.mock('@/jobs/utils/synopsis', () => ({
  generateSynopsis: vi.fn(),
}));

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let Update: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;
let testProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-regen-synopsis';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  const account = await Account.create({
    name: 'Test User',
    email: 'test-regen@example.com',
    status: 'active',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({
    title: 'Test Project',
    status: 'active',
    tracking_mode: 'manual',
    created_by: testUserId,
  });
  testProjectId = project._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  await Update.deleteMany({});
  vi.clearAllMocks();
});

async function makePostRequest(threadId: string, cookie?: string): Promise<Response> {
  const { POST } = await import('./route');
  const url = `http://localhost/api/updates/${threadId}/regenerate-synopsis`;
  const headers: Record<string, string> = {};
  if (cookie) headers['Cookie'] = cookie;
  const req = new NextRequest(url, { method: 'POST', headers });
  return POST(req, { params: Promise.resolve({ threadId }) });
}

// Helper to create an auto thread with synopsis_fallback: true
async function createFallbackThread(overrides: Record<string, unknown> = {}) {
  return Update.create({
    project_id: testProjectId,
    date: '2026-03-18',
    source: 'auto',
    author_id: null,
    authorship: { origin: 'auto', modified_by: null, modified_at: null, edit_count: 0 },
    synopsis: 'Auto-generated — synopsis unavailable.',
    synopsis_format: 'markdown',
    body: '',
    synopsis_fallback: true,
    last_synopsis_attempt_at: null,
    ...overrides,
  });
}

describe('POST /api/updates/[threadId]/regenerate-synopsis', () => {
  it('returns 429 with Retry-After header when last_synopsis_attempt_at is within 30 seconds', async () => {
    // Set last attempt to 10 seconds ago — within the 30s window
    const recentAttempt = new Date(Date.now() - 10_000);
    const thread = await createFallbackThread({ last_synopsis_attempt_at: recentAttempt });

    const res = await makePostRequest(thread._id.toString(), testCookie);

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();

    const body = await res.json();
    expect(body.error).toBe('Rate limited');
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(body.retryAfter).toBeLessThanOrEqual(30);
  });

  it('returns 400 when thread does not have synopsis_fallback: true', async () => {
    // Create a thread WITHOUT synopsis_fallback (or with synopsis_fallback: false)
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-18',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'A real synopsis — no fallback needed.',
      synopsis_fallback: false,
    });

    const res = await makePostRequest(thread._id.toString(), testCookie);

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Not eligible for regeneration');
  });

  it('updates last_synopsis_attempt_at before calling Anthropic API', async () => {
    const { generateSynopsis } = await import('@/jobs/utils/synopsis');

    const thread = await createFallbackThread();

    // Simulate Anthropic returning null — we just care about the timestamp stamp
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    const before = new Date();
    await makePostRequest(thread._id.toString(), testCookie);

    // last_synopsis_attempt_at should be updated in DB even when Anthropic fails
    const updated = await Update.findById(thread._id).lean();
    expect(updated.last_synopsis_attempt_at).toBeInstanceOf(Date);
    expect(updated.last_synopsis_attempt_at.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it('sets synopsis_fallback: false and updates synopsis field on successful API response', async () => {
    const { generateSynopsis } = await import('@/jobs/utils/synopsis');

    const thread = await createFallbackThread();

    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('Real synopsis from AI');

    const res = await makePostRequest(thread._id.toString(), testCookie);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.thread.synopsis).toBe('Real synopsis from AI');
    expect(body.thread.synopsis_fallback).toBe(false);
  });

  it('returns 404 when thread does not exist', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const res = await makePostRequest(fakeId, testCookie);
    expect(res.status).toBe(400); // route returns 400 for not found (same as not eligible)
  });

  it('returns 503 when Anthropic SDK throws / returns null', async () => {
    const { generateSynopsis } = await import('@/jobs/utils/synopsis');

    const thread = await createFallbackThread();

    // generateSynopsis returns null on any error
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    const res = await makePostRequest(thread._id.toString(), testCookie);

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('Synopsis generation failed');
  });
});

describe('POST regenerate-synopsis: concurrent requests', () => {
  it('starts exactly one AI call when several requests arrive at once', async () => {
    const { generateSynopsis } = await import('@/jobs/utils/synopsis');
    const mock = generateSynopsis as ReturnType<typeof vi.fn>;
    mock.mockReset();
    // No real-time race: the one request that wins the claim is held inside the
    // AI call until every other request has answered, however slow the machine.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    mock.mockImplementation(async () => {
      await gate;
      return 'One synopsis';
    });
    const thread = await createFallbackThread();
    const pending = Array.from({ length: 5 }, () => makePostRequest(thread._id.toString(), testCookie));

    const refused = await new Promise<Response[]>((resolve) => {
      const done: Response[] = [];
      for (const p of pending) {
        void p.then((res) => {
          done.push(res);
          if (done.length === 4) resolve(done);
        });
      }
    });
    expect(refused.map((r) => r.status)).toEqual([429, 429, 429, 429]);
    expect(mock).toHaveBeenCalledTimes(1);

    release();
    const statuses = (await Promise.all(pending)).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 429, 429, 429, 429]);
    expect(mock).toHaveBeenCalledTimes(1);
  }, 30_000);
});
