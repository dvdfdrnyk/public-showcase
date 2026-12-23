import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { BYTES } from '@/lib/limits';

/**
 * POST /api/files keeps each account within BYTES.uploadQuotaPerAccount: the
 * sum of the lengths of the files it uploaded, checked before storing.
 */

let mongod: MongoMemoryServer;
let accountId: string;
let otherId: string;
let cookie: string;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('quota-png')]);

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-files-quota';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const [mine, other] = await Account.create([
    { name: 'Quota User', email: 'quota@example.com', status: 'active' },
    { name: 'Other User', email: 'other@example.com', status: 'active' },
  ]);
  accountId = String(mine._id);
  otherId = String(other._id);
  cookie = await makeAuthCookie(accountId);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

/** A stored file's record of `length` bytes (no chunks: only the sum is read). */
async function storedFile(length: number, uploadedBy: string | null) {
  await mongoose.connection.db!.collection('attachments.files').insertOne({
    _id: new ObjectId(),
    length,
    chunkSize: 261_120,
    uploadDate: new Date(),
    filename: 'old.png',
    metadata: uploadedBy ? { contentType: 'image/png', uploaded_by: new ObjectId(uploadedBy) } : { contentType: 'image/png' },
  });
}

async function upload() {
  const { POST } = await import('@/app/api/files/route');
  const form = new FormData();
  form.set('file', new File([new Uint8Array(PNG)], 'shot.png', { type: 'image/png' }));
  const req = new NextRequest('http://localhost/api/files', { method: 'POST', headers: { Cookie: cookie }, body: form });
  return POST(req, { params: Promise.resolve({}) });
}

describe('POST /api/files: the per-account storage quota', () => {
  it('sums only the files the account uploaded', async () => {
    const { storedBytesOf } = await import('@/lib/gridfs');
    await storedFile(1_000, accountId);
    await storedFile(5_000, otherId);
    await storedFile(7_000, null); // from before uploads were stamped: nobody's
    expect(await storedBytesOf(accountId)).toBe(1_000);
    expect(await storedBytesOf(otherId)).toBe(5_000);
  });

  it('stores an image that brings the account exactly to the quota', async () => {
    const { storedBytesOf } = await import('@/lib/gridfs');
    await storedFile(BYTES.uploadQuotaPerAccount - (await storedBytesOf(accountId)) - PNG.length, accountId);
    const res = await upload();
    expect(res.status).toBe(201);
    expect(await storedBytesOf(accountId)).toBe(BYTES.uploadQuotaPerAccount);
  });

  it('refuses one more image with 413 and a sentence, and stores nothing', async () => {
    const { storedBytesOf } = await import('@/lib/gridfs');
    const files = mongoose.connection.db!.collection('attachments.files');
    const before = await files.countDocuments();
    const res = await upload();
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.error).toBe(
      'upload_quota_full',
    );
    expect(await files.countDocuments()).toBe(before);
    expect(await storedBytesOf(accountId)).toBe(BYTES.uploadQuotaPerAccount);
  });

  it("another account's uploads are not held back by this one's quota", async () => {
    const otherCookie = await makeAuthCookie(otherId);
    const { POST } = await import('@/app/api/files/route');
    const form = new FormData();
    form.set('file', new File([new Uint8Array(PNG)], 'shot.png', { type: 'image/png' }));
    const req = new NextRequest('http://localhost/api/files', { method: 'POST', headers: { Cookie: otherCookie }, body: form });
    expect((await POST(req, { params: Promise.resolve({}) })).status).toBe(201);
  });
});
