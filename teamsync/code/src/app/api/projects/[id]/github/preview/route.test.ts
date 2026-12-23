import { describe, it, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Test scaffold for /api/projects/[id]/github/preview/route.ts (Plan 10-04 T3).
 *
 * Concrete assertions land in Plan 10-06 (UAT) when the wizard integration
 * tests are wired. For Plan 10-04, this scaffold establishes the contract
 * surface: each it.todo captures one behavior promise the route makes.
 *
 * Test infra plan (when wired):
 *   - MongoMemoryServer for the Account.findById + Project.findById paths.
 *   - setOctokitFactory() (from @/lib/github-app) for checkRepoAccess /
 *     checkAppInstalledOnRepo / getRepoFileContent stubs — no nock/msw.
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret-preview-route';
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

describe('POST /api/projects/[id]/github/preview', () => {
  it.todo('POST requires withAuth (401 without token cookie)');
  it.todo("POST returns 400 when profile is not in ['coding', 'outreach']");
  it.todo('POST returns 412 when user has no github_oauth_token_enc');
  it.todo('POST returns {access:false, files:[]} when checkRepoAccess fails');
  it.todo(
    'POST returns {access:true, app_installed:false} when team-sync App is not on the org',
  );
  it.todo(
    'POST returns {access:true, app_installed:true, populated:false, files:[<all create>]} for empty repo',
  );
  it.todo(
    "POST returns files entries with action='create' when file does not exist on repo (D-NEW-6)",
  );
  it.todo(
    "POST returns files entries with action='skip' when repo content matches template exactly (D-NEW-6)",
  );
  it.todo(
    "POST returns files entries with action='merge' + existing_content populated when repo content differs from template (D-NEW-6)",
  );
  it.todo(
    'POST returns v1_content: null for every entry (v2.0 NEW-MED-1 acceptance — D-NEW-6 partial delivery)',
  );
  it.todo('POST does NOT emit any audit rows (D-10 read-scope exclusion)');
});
