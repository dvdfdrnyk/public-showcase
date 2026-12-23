import { describe, it, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';
  process.env.GITHUB_OAUTH_CLIENT_ID = 'test-oauth-client-id';
  process.env.GITHUB_OAUTH_CLIENT_SECRET = 'test-oauth-client-secret';
  process.env.GITHUB_OAUTH_ENC_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.GITHUB_ORG_SLUG = 'example-org';
  process.env.APP_URL = 'http://localhost:3000';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
  delete process.env.GITHUB_OAUTH_CLIENT_ID;
  delete process.env.GITHUB_OAUTH_CLIENT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
  delete process.env.GITHUB_ORG_SLUG;
  delete process.env.APP_URL;
});

describe('GET /api/auth/github/callback (Plan 10-03 T2 — OAuth-only; v1-claim branch retired in v2.1)', () => {
  it.todo('with state mismatch returns 400');
  it.todo(
    'with failed token exchange 302s to /login?error=token_exchange + audits oauth_signin success:false',
  );
  it.todo(
    'with verifyOrgMembership=false 302s to /login/denied + audits oauth_signin_failed_not_in_org with account_id=SYSTEM_ACTOR_ID (D-NEW-2)',
  );
  it.todo(
    'with getPrimaryVerifiedEmail=null 302s to /login/no-email + audits oauth_signin_failed_no_verified_email with account_id=SYSTEM_ACTOR_ID (D-NEW-4)',
  );
  // v1-claim branch retired — see
  // .planning/todos/pending/2026-05-24-v21-deprecate-v1-claim-flow.md
  it.todo(
    'with returning v2 user (is_existing_v2:true) updates Account tokens + login + avatar + mints JWT + 302s to /projects',
  );
  it.todo(
    'with new user (is_new:true) creates Account + mints JWT (or 302 to /pending if not first user)',
  );
  it.todo(
    'persists BOTH github_oauth_token_enc and github_oauth_refresh_token_enc on the Account (D-NEW-3)',
  );
  it.todo('mints JWT with github_id + github_login in claims');
  it.todo('sets httpOnly token cookie with sameSite:lax + maxAge 24h');
  it.todo('clears oauth_state cookie after consumption');
  it.todo('does NOT wrap recordAudit in try/catch (D-NEW-7)');
  it.todo('302s to state.return_to if set, else /projects');
});
