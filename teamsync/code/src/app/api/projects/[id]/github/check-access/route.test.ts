import { describe, it, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Test scaffold for /api/projects/[id]/github/check-access/route.ts (Plan 10-06 T4).
 *
 * Concrete assertions land in Plan 10-06 UAT execution (human-action checkpoints)
 * + an as-yet-unscheduled integration pass when the Phase 11 read path lands.
 * For Plan 10-06, this scaffold establishes the contract surface — each `it.todo`
 * captures one behavior promise the route makes.
 *
 * Test infra plan (when wired):
 *   - MongoMemoryServer for Account.findById + Project.findById paths.
 *   - setOctokitFactory() (from @/lib/github-app) to stub checkRepoAccess
 *     without nock/msw (matches preview/route.test.ts pattern).
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret-check-access-route';
  process.env.GITHUB_OAUTH_ENC_KEY =
    'f332642c09a7206cd713243a92c4a928cabb3e677ddaa00418762a756c9b55ef';
  process.env.GITHUB_APP_ID = '1000001';
  process.env.GITHUB_APP_PRIVATE_KEY =
    '-----BEGIN RSA PRIVATE KEY-----\nFAKEKEY\n-----END RSA PRIVATE KEY-----';
  process.env.GITHUB_APP_INSTALLATION_ID = '2000002';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
  delete process.env.GITHUB_APP_ID;
  delete process.env.GITHUB_APP_PRIVATE_KEY;
  delete process.env.GITHUB_APP_INSTALLATION_ID;
});

describe('POST /api/projects/[id]/github/check-access', () => {
  it.todo('POST requires withAuth (401 without token cookie)');
  it.todo('POST returns 404 when project does not exist');
  it.todo('POST returns 400 not_linked when project.github_repos is empty');
  it.todo(
    'POST returns 412 no_github_token when user has no github_oauth_token_enc',
  );
  it.todo(
    'POST returns 200 with {access:true, default_branch} when user has repo access',
  );
  it.todo(
    'POST returns 200 with {access:false, default_branch:null} when user lacks repo access',
  );
  it.todo('POST does NOT emit any audit rows (D-10 read-scope exclusion)');
});
