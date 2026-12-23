import { describe, it, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Test scaffold for /api/projects/[id]/github/unlink/route.ts (Plan 10-04 T5).
 *
 * Concrete assertions land in Plan 10-06 UAT integration tests.
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret-unlink-route';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('POST /api/projects/[id]/github/unlink', () => {
  it.todo('POST requires withAuth (401 without token cookie)');
  it.todo('POST returns 400 not_linked when github_repos is empty');
  it.todo(
    'POST clears github_repos to [] AND classification to null (D-NEW-9 + Phase 16 D-10 — full v1-mode revert)',
  );
  it.todo('POST emits repo_unlink audit row with owner+name captured from the cleared entry');
  it.todo("POST returns 403 for user who is neither contributor nor role==='host'");
  it.todo('POST does NOT make any GitHub API calls (severance is local only)');
});

describe('POST /api/projects/[id]/github/unlink: the creator or a host (Phase 10 plan 10-04)', () => {
  it('lets the creator and a host unlink, and refuses a contributor who is neither', async () => {
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const Account = (await import('@/models/Account')).default;
    const Project = (await import('@/models/Project')).default;
    const { makeAuthCookie } = await import('@/test-utils/auth');
    const { NextRequest } = await import('next/server');
    const { expect } = await import('vitest');

    const creator = await Account.create({ name: 'Creator', email: 'unlink-creator@example.com', status: 'active' });
    const contributor = await Account.create({ name: 'Contributor', email: 'unlink-contrib@example.com', status: 'active' });
    const host = await Account.create({ name: 'Host', email: 'unlink-host@example.com', status: 'active', role: 'host' });
    const linked = async () =>
      String(
        (
          await Project.create({
            title: `Linked ${Math.random()}`,
            created_by: creator._id,
            contributors: [contributor._id],
            github_repos: [{ owner: 'acme', name: 'repo', default_branch: 'main' }],
          })
        )._id,
      );
    const { POST } = await import('./route');
    const unlink = async (id: string, accountId: unknown) =>
      POST(
        new NextRequest(`http://localhost/api/projects/${id}/github/unlink`, {
          method: 'POST',
          headers: { Cookie: await makeAuthCookie(String(accountId)) },
        }),
        { params: Promise.resolve({ id }) },
      );

    const a = await linked();
    expect((await unlink(a, contributor._id)).status).toBe(403);
    expect(((await Project.findById(a).lean()) as { github_repos: unknown[] }).github_repos).toHaveLength(1);
    expect((await unlink(a, creator._id)).status).toBe(200);
    expect((await unlink(await linked(), host._id)).status).toBe(200);
  });
});
