/**
 * The callback refuses any state this server did not sign, or signed more than
 * 10 minutes ago, or that is not this browser's, BEFORE the token exchange
 * (which sends the client secret to GitHub) and before any audit row
 * (lib/oauth-state.ts). Before, it only compared the URL state with the cookie,
 * both of which the client controls.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { createHmac } from 'crypto';
import { NextRequest } from 'next/server';

const exchangeCodeForToken = vi.fn(async () => {
  throw new Error('stop here: the exchange was reached');
});
const recordAudit = vi.fn(async () => undefined);
const connectDB = vi.fn(async () => undefined);

vi.mock('@/lib/github-app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/github-app')>()),
  exchangeCodeForToken,
}));
vi.mock('@/lib/audit', () => ({ recordAudit }));
vi.mock('@/lib/db', () => ({ connectDB }));

const SECRET = 'forged-state-test-secret-0123456789abcdef';
const BASE = 'http://localhost:3000/api/auth/github/callback';

beforeAll(() => {
  process.env.JWT_SECRET = SECRET;
  process.env.APP_URL = 'http://localhost:3000';
});
afterAll(() => {
  delete process.env.JWT_SECRET;
  delete process.env.APP_URL;
});
beforeEach(() => {
  exchangeCodeForToken.mockClear();
  recordAudit.mockClear();
  connectDB.mockClear();
});

async function callback(query: { code?: string; state?: string }, cookie?: string) {
  const params = new URLSearchParams();
  if (query.code !== undefined) params.set('code', query.code);
  if (query.state !== undefined) params.set('state', query.state);
  const { GET } = await import('./route');
  return GET(new NextRequest(`${BASE}?${params}`, { headers: cookie !== undefined ? { Cookie: `oauth_state=${cookie}` } : {} }));
}

const unsigned = (payload: object) => Buffer.from(JSON.stringify(payload)).toString('base64');
const b64url = (payload: object) => Buffer.from(JSON.stringify(payload)).toString('base64url');

describe('GET /api/auth/github/callback: the state', () => {
  it('refuses every forged, tampered, stale or mismatched state before any exchange or audit', async () => {
    const { issueOAuthState } = await import('@/lib/oauth-state');
    const good = issueOAuthState('/projects');
    const [body, mac] = good.split('.');
    const now = Date.now();
    const cases: Array<[string, { code?: string; state?: string }, string | undefined]> = [];
    const same = (label: string, state: string) => cases.push([label, { code: 'c', state }, state]);

    // 1. The old format: an unsigned base64 JSON state, the same in URL and cookie.
    same('unsigned (old format)', unsigned({ nonce: 'made-up' }));
    // 2. A made-up value in both places.
    same('made-up value', 'attacker-chosen');
    // 3. A real body with another return path, keeping the real MAC.
    same('tampered body', `${b64url({ nonce: 'n'.repeat(22), return_to: '/settings', iat: now })}.${mac}`);
    // 4. The real body with a changed MAC.
    same('tampered MAC', `${body}.${mac.slice(0, -4)}AAAA`);
    // 5. Signed with the session key itself instead of the derived key.
    const asSession = b64url({ nonce: 'n'.repeat(22), iat: now });
    same('signed with JWT_SECRET', `${asSession}.${createHmac('sha256', SECRET).update(asSession).digest('base64url')}`);
    // 6. Expired: issued 12 minutes ago.
    same('expired', issueOAuthState(undefined, now - 12 * 60_000));
    // 7. Issued 2 minutes in the future.
    same('from the future', issueOAuthState(undefined, now + 2 * 60_000));
    // 8. A valid state with no cookie.
    cases.push(['no cookie', { code: 'c', state: good }, undefined]);
    // 9. A valid state, but the cookie holds another valid state (another browser's).
    cases.push(['another browser’s cookie', { code: 'c', state: good }, issueOAuthState('/projects')]);
    // 10. A valid state and cookie, but no code.
    cases.push(['no code', { state: good }, good]);
    // 11. No state at all.
    cases.push(['no state', { code: 'c' }, good]);

    for (const [label, query, cookie] of cases) {
      const res = await callback(query, cookie);
      expect(res.status, label).toBe(302);
      expect(res.headers.get('location'), label).toBe('http://localhost:3000/login?error=invalid_state');
      // The single-use cookie is cleared either way.
      expect(res.headers.get('set-cookie') ?? '', label).toMatch(/oauth_state=;/);
    }
    expect(exchangeCodeForToken).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
    expect(connectDB).not.toHaveBeenCalled();
  });

  it('a state this server issued, matching the cookie, reaches the token exchange', async () => {
    const { issueOAuthState } = await import('@/lib/oauth-state');
    const state = issueOAuthState('/projects');
    const res = await callback({ code: 'c', state }, state);
    expect(exchangeCodeForToken).toHaveBeenCalledTimes(1);
    // The mocked exchange throws, so the flow ends at its own failure branch.
    expect(res.headers.get('location')).toBe('http://localhost:3000/login?error=token_exchange');
  });
});
