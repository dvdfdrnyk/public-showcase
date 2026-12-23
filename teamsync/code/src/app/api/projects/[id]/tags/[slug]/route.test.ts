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
  process.env.JWT_SECRET = 'test-secret-tag-slug-route';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;

  const account = await Account.create({
    name: 'Test User',
    email: 'test-tag-slug-route@example.com',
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

describe('DELETE /api/projects/[id]/tags/[slug]', () => {
  it('removes a tag from the project by slug', async () => {
    const { DELETE } = await import('./route');

    const project = await Project.create({
      title: 'Tagged Project',
      status: 'active',
      tracking_mode: 'manual',
      tags: [
        { slug: 'react', label: 'React' },
        { slug: 'backend', label: 'Backend' },
      ],
      created_by: testUserId,
    });

    const req = new NextRequest(
      `http://localhost/api/projects/${project._id}/tags/react`,
      {
        method: 'DELETE',
        headers: { Cookie: testCookie },
      },
    );
    const res = await DELETE(req, {
      params: Promise.resolve({ id: project._id.toString(), slug: 'react' }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    const remainingSlugs = body.project.tags.map((t: any) => t.slug);
    expect(remainingSlugs).not.toContain('react');
    expect(remainingSlugs).toContain('backend');

    // Verify in DB
    const updated = await Project.findById(project._id);
    expect(updated!.tags).toHaveLength(1);
    expect(updated!.tags[0].slug).toBe('backend');
  });

  it('returns 404 for nonexistent project', async () => {
    const { DELETE } = await import('./route');

    const fakeId = new mongoose.Types.ObjectId().toString();
    const req = new NextRequest(
      `http://localhost/api/projects/${fakeId}/tags/react`,
      {
        method: 'DELETE',
        headers: { Cookie: testCookie },
      },
    );
    const res = await DELETE(req, {
      params: Promise.resolve({ id: fakeId, slug: 'react' }),
    });

    expect(res.status).toBe(404);
  });
});
