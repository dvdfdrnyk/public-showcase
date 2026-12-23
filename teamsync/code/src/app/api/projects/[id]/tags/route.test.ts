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
  process.env.JWT_SECRET = 'test-secret-project-tags-route';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;

  const account = await Account.create({
    name: 'Test User',
    email: 'test-project-tags-route@example.com',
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

describe('POST /api/projects/[id]/tags', () => {
  it('adds a new tag to a project using addTagToProject()', async () => {
    const { POST } = await import('./route');

    const project = await Project.create({
      title: 'Tag Test Project',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });

    const req = new NextRequest(`http://localhost/api/projects/${project._id}/tags`, {
      method: 'POST',
      headers: {
        Cookie: testCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ label: 'React' }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: project._id.toString() }) });
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.tag.slug).toBe('react');
    expect(body.tag.label).toBe('React');

    // Verify tag was actually added to the project
    const updated = await Project.findById(project._id);
    expect(updated!.tags).toHaveLength(1);
    expect(updated!.tags[0].slug).toBe('react');
  });

  it('reuses existing slug label when tag slug already exists', async () => {
    const { POST } = await import('./route');

    // Create a project that already has the 'react' slug with label 'React'
    await Project.create({
      title: 'Existing Project',
      status: 'active',
      tracking_mode: 'manual',
      tags: [{ slug: 'react', label: 'React' }],
      created_by: testUserId,
    });

    const project = await Project.create({
      title: 'New Project',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });

    // Adding 'REACT' should reuse existing label 'React'
    const req = new NextRequest(`http://localhost/api/projects/${project._id}/tags`, {
      method: 'POST',
      headers: {
        Cookie: testCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ label: 'REACT' }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: project._id.toString() }) });
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.tag.slug).toBe('react');
    expect(body.tag.label).toBe('React'); // locked to first-ever label
  });

  it('returns 400 when label is missing', async () => {
    const { POST } = await import('./route');

    const project = await Project.create({
      title: 'Tag Test Project 2',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });

    const req = new NextRequest(`http://localhost/api/projects/${project._id}/tags`, {
      method: 'POST',
      headers: {
        Cookie: testCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: project._id.toString() }) });

    expect(res.status).toBe(400);
  });
});
