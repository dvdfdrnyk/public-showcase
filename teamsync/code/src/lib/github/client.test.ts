import { describe, it } from 'vitest';

/**
 * Plan 11-02 T7 — it.todo test scaffold for github/client.ts.
 *
 * No MongoMemoryServer here — client.ts is pure-network and is exercised
 * with mocked Octokit responses (not a Mongo dependency).
 */

describe('github/client.ts — Octokit wrapper + 304 + error classes', () => {
  it.todo('makeGitHubClient creates an Octokit instance with the decrypted token');
  it.todo('getTree returns tree entries + sha + rate_limit on happy path');
  it.todo('getTree returns NotModifiedResponse on 304');
  it.todo("getTree throws RateLimitError on 403 + 'rate limit exceeded' in body");
  it.todo('getTree throws ForbiddenError on 403 without rate-limit signal');
  it.todo('getTree throws NotFoundError on 404');
  it.todo('getBlob returns content_b64 + sha + size + rate_limit');
  it.todo('extractRateLimit defaults to remaining=60 when header is missing');
  it.todo('isRateLimitedState returns true when remaining < 100');
});
