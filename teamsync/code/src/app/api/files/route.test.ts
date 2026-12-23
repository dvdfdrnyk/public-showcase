import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { mintSyntheticCredential } from '@/test-utils/machine';

let mongod: MongoMemoryServer;
let Account: any;
let testAccountId: string;
let testCookie: string;
let uploadedFileId: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-files';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  const acct = await Account.create({
    name: 'Test User',
    email: 'test-files@example.com',
    status: 'active',
  });
  testAccountId = String(acct._id);
  testCookie = await makeAuthCookie(testAccountId);

  // Seed one real attachment so the authenticated happy-path test can read bytes back.
  // The test account is its uploader, so the per-file check lets it through
  // (the per-file rules themselves are covered in [fileId]/route.test.ts).
  const { uploadToGridFS } = await import('@/lib/gridfs');
  const result = await uploadToGridFS(
    // Real PNG signature bytes: the GET route serves by the bytes, not the label.
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('-fake-png-bytes-for-test')]),
    'pixel.png',
    'image/png',
    testAccountId,
  );
  uploadedFileId = result.file_id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('POST /api/files', () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-body')]);
  const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(document.cookie)</script></svg>');

  async function upload(parts: { bytes?: Buffer; name?: string; type?: string } | null, cookie: string | null = testCookie) {
    const { POST } = await import('@/app/api/files/route');
    const form = new FormData();
    if (parts) form.set('file', new File([new Uint8Array(parts.bytes ?? PNG)], parts.name ?? 'shot.png', { type: parts.type ?? 'image/png' }));
    const headers: Record<string, string> = cookie ? { Cookie: cookie } : {};
    const req = new NextRequest('http://localhost/api/files', { method: 'POST', headers, body: form });
    return POST(req, { params: Promise.resolve({}) });
  }

  it('uploads image to GridFS and returns { file_id, url, filename, mime_type, size_bytes }', async () => {
    const res = await upload({});
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ filename: 'shot.png', mime_type: 'image/png', size_bytes: PNG.length });
    expect(body.url).toBe(`/api/files/${body.file_id}`);
  });

  it('returns 400 when no file in request body', async () => {
    expect((await upload(null)).status).toBe(400);
  });

  it('returns 400 when file exceeds MAX_IMAGE_SIZE_BYTES (5MB)', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(5_000_001)]);
    expect((await upload({ bytes: big })).status).toBe(400);
  });

  it('returns 401 when no auth token', async () => {
    expect((await upload({}, null)).status).toBe(401);
  });

  it('refuses an SVG (it can carry script), even when it claims to be a PNG', async () => {
    expect((await upload({ bytes: SVG, name: 'x.svg', type: 'image/svg+xml' })).status).toBe(400);
    expect((await upload({ bytes: SVG, name: 'x.png', type: 'image/png' })).status).toBe(400);
  });

  it('stores the type the bytes really are, and a plain file name', async () => {
    const res = await upload({ bytes: PNG, name: '../../etc/evil".gif', type: 'image/gif' });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.mime_type).toBe('image/png');
    expect(body.filename).toBe('evil.gif');
  });
});

describe('GET /api/files/:fileId', () => {
  async function callGet(fileId: string, headers: Record<string, string> = {}) {
    const { GET } = await import('@/app/api/files/[fileId]/route');
    const req = new NextRequest(`http://localhost/api/files/${fileId}`, { method: 'GET', headers });
    return GET(req, { params: Promise.resolve({ fileId }) });
  }

  // The route was previously unauthenticated — protected only by proxy.ts's
  // cookie gate. It now enforces auth itself (withAuth), so a request reaching
  // the handler without a valid session is denied at the route (defense in
  // depth). This is the contract the original `it.todo('returns 401 …')`
  // always intended.
  it('returns 401 when no auth token (route enforces auth itself, not just proxy.ts)', async () => {
    const res = await callGet(uploadedFileId);
    expect(res.status).toBe(401);
  });

  it('serves the file bytes with Content-Type and a PRIVATE cache header when authenticated', async () => {
    const res = await callGet(uploadedFileId, { Cookie: testCookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    // An auth-gated response must not be stored by shared caches and served to
    // another user — so `private`, never `public`.
    const cacheControl = res.headers.get('Cache-Control') ?? '';
    expect(cacheControl).toContain('private');
    expect(cacheControl).not.toContain('public');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.length).toBeGreaterThan(0);
  });

  it('returns 400 for a malformed file ID when authenticated', async () => {
    const res = await callGet('not-a-valid-objectid', { Cookie: testCookie });
    expect(res.status).toBe(400);
  });

  it('returns 404 for a well-formed but nonexistent file ID when authenticated', async () => {
    const res = await callGet(new mongoose.Types.ObjectId().toString(), { Cookie: testCookie });
    expect(res.status).toBe(404);
  });

  // A machine (Bearer) credential must NOT be able to read raw attachment blobs:
  // /api/files/** is not on the machine allowlist, so withAuth's machine branch
  // denies it by deny-by-default. This holds even though a machine credential is
  // otherwise valid.
  it('denies a machine (Bearer) credential with 403 — /api/files is not on the machine allowlist', async () => {
    const { token } = await mintSyntheticCredential({ owner: testAccountId });
    const res = await callGet(uploadedFileId, { Authorization: `Bearer ${token}` });
    expect(res.status).toBe(403);
  });
});

describe('GET /api/files/:fileId: served so a file can never run as a page', () => {
  async function callGet(fileId: string) {
    const { GET } = await import('@/app/api/files/[fileId]/route');
    const req = new NextRequest(`http://localhost/api/files/${fileId}`, { method: 'GET', headers: { Cookie: testCookie } });
    return GET(req, { params: Promise.resolve({ fileId }) });
  }

  it('serves an allowed image inline with nosniff and a sandboxed CSP', async () => {
    const res = await callGet(uploadedFileId);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(res.headers.get('Content-Disposition')).toMatch(/^inline;/);
  });

  it('serves an SVG stored before the upload check as a download, never as an SVG document', async () => {
    const { uploadToGridFS } = await import('@/lib/gridfs');
    const legacy = await uploadToGridFS(Buffer.from('<svg><script>alert(1)</script></svg>'), 'old.svg', 'image/svg+xml', testAccountId);
    const res = await callGet(legacy.file_id);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment;/);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});
