import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-tags-route';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;

  const account = await Account.create({
    name: 'Test User',
    email: 'test-tags-route@example.com',
    status: 'active',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  await Project.deleteMany({});
});

describe('GET /api/tags', () => {
  it('returns all distinct tags aggregated across all projects', async () => {
    const { GET } = await import('./route');

    await Project.create([
      {
        title: 'Project Alpha',
        status: 'active',
        tracking_mode: 'manual',
        tags: [
          { slug: 'react', label: 'React' },
          { slug: 'typescript', label: 'TypeScript' },
        ],
        created_by: testUserId,
      },
      {
        title: 'Project Beta',
        status: 'active',
        tracking_mode: 'manual',
        tags: [
          { slug: 'react', label: 'React' }, // duplicate slug — should only appear once
          { slug: 'backend', label: 'Backend' },
        ],
        created_by: testUserId,
      },
    ]);

    const req = new NextRequest('http://localhost/api/tags', {
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({}) });
    const body = await res.json();

    expect(res.status).toBe(200);

    // Should be deduplicated: react, typescript, backend (3 unique tags)
    expect(body.tags).toHaveLength(3);

    const slugs = body.tags.map((t: any) => t._id);
    expect(slugs).toContain('react');
    expect(slugs).toContain('typescript');
    expect(slugs).toContain('backend');

    // Should be sorted alphabetically by slug
    expect(slugs[0]).toBe('backend');
    expect(slugs[1]).toBe('react');
    expect(slugs[2]).toBe('typescript');
  });

  it('returns empty array when no projects have tags', async () => {
    const { GET } = await import('./route');

    await Project.create({
      title: 'Tagless Project',
      status: 'active',
      tracking_mode: 'manual',
      tags: [],
      created_by: testUserId,
    });

    const req = new NextRequest('http://localhost/api/tags', {
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({}) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.tags).toHaveLength(0);
  });
});
