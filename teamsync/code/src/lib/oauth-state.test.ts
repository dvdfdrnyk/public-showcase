import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHmac } from 'crypto';
import { issueOAuthState, verifyOAuthState } from './oauth-state';

const SECRET = 'oauth-state-test-secret-0123456789abcdef';

beforeAll(() => {
  process.env.JWT_SECRET = SECRET;
});
afterAll(() => {
  delete process.env.JWT_SECRET;
});

describe('issueOAuthState / verifyOAuthState', () => {
  it('round-trips a state with and without a return path', () => {
    const plain = verifyOAuthState(issueOAuthState());
    expect(plain?.nonce.length).toBeGreaterThanOrEqual(16);
    expect(plain?.return_to).toBeUndefined();
    expect(verifyOAuthState(issueOAuthState('/projects/abc?tab=inbox'))?.return_to).toBe('/projects/abc?tab=inbox');
  });

  it('gives each state its own nonce', () => {
    expect(issueOAuthState()).not.toBe(issueOAuthState());
  });

  it('accepts a state up to 10 minutes and 60 seconds old, and 60 seconds early', () => {
    const now = Date.now();
    expect(verifyOAuthState(issueOAuthState(undefined, now - 11 * 60_000 + 1000), now)).not.toBeNull();
    expect(verifyOAuthState(issueOAuthState(undefined, now - 11 * 60_000 - 1000), now)).toBeNull();
    expect(verifyOAuthState(issueOAuthState(undefined, now + 59_000), now)).not.toBeNull();
    expect(verifyOAuthState(issueOAuthState(undefined, now + 61_000), now)).toBeNull();
  });

  it('refuses a state signed under another JWT_SECRET', () => {
    const state = issueOAuthState();
    process.env.JWT_SECRET = 'a-different-secret-0123456789abcdef';
    try {
      expect(verifyOAuthState(state)).toBeNull();
    } finally {
      process.env.JWT_SECRET = SECRET;
    }
  });

  it('is not signed with the session key itself (an HMAC under JWT_SECRET is refused)', () => {
    const body = Buffer.from(JSON.stringify({ nonce: 'n'.repeat(22), iat: Date.now() })).toString('base64url');
    const mac = createHmac('sha256', SECRET).update(body).digest('base64url');
    expect(verifyOAuthState(`${body}.${mac}`)).toBeNull();
  });

  it('refuses anything else', () => {
    const good = issueOAuthState('/projects');
    const [body, mac] = good.split('.');
    const otherBody = Buffer.from(JSON.stringify({ nonce: 'n'.repeat(22), return_to: '//evil.example', iat: Date.now() })).toString('base64url');
    for (const bad of [
      undefined,
      null,
      '',
      body,
      `${body}.`,
      `.${mac}`,
      `${body}.${mac}.${mac}`,
      `${otherBody}.${mac}`,
      `${body}.${mac.slice(0, -2)}AA`,
      `${body}x.${mac}`,
      Buffer.from(JSON.stringify({ nonce: 'n'.repeat(22) })).toString('base64'),
      `${body}.${mac}`.repeat(200),
    ]) {
      expect(verifyOAuthState(bad), String(bad).slice(0, 60)).toBeNull();
    }
    expect(verifyOAuthState(good)).not.toBeNull();
  });
});
