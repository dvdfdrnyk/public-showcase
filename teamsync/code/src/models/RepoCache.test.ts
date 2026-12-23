import { describe, it, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

/**
 * RepoCache scaffold tests — `it.todo` placeholders (per 11-PATTERNS Conventions §6).
 *
 * Plan 11-02 (cache lib) replaces these placeholders with real assertions when the
 * GitHub client + cache helpers land. Wave 1's only job is to lock in the schema
 * shape + indexes so downstream plans compile against a stable surface.
 */
describe('RepoCache model — schema, indexes, TTL, kind discriminator (D-02 + Q4)', () => {
  it.todo('registers RepoCache model idempotently across module re-imports');
  it.todo('creates compound unique index on {repo_owner, repo_name, path, ref}');
  it.todo('creates TTL index on expires_at with expireAfterSeconds: 0');
  it.todo("creates a tree row with kind='tree' + tree_entries[] + no content_b64");
  it.todo("creates a blob row with kind='blob' + content_b64 + no tree_entries");
  it.todo('rejects duplicate insert on the compound unique key — upserts should be used instead');
  it.todo('creates a blob row with compressed=true when content was gzipped');
  it.todo('creates a blob row with etag for next-request conditional fetch');
});
