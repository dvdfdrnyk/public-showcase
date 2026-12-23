/**
 * The 4 KB cap on a session cookie (lib/session-token.ts), and the two front
 * doors that read the cookie before Next.js does: over the cap is no session,
 * even when the signature would verify.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { SignJWT } from 'jose';
import { MAX_SESSION_TOKEN_CHARS, sessionTokenWithinCap } from './session-token';
import { routesToDemo } from './front-door';
import { codeIdFromSession } from './demo-front-door';

const DEMO_KEY = 'demo-session-key-0123456789abcdef0123456789';

const sign = (claims: Record<string, unknown>, key: string) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(new TextEncoder().encode(key));

/** A genuine demo session, padded with a claim until it is just over (or at most) `max` characters. */
async function demoTokensAround(key: string, max: number): Promise<{ within: string; over: string }> {
  let pad = Math.floor(max * 0.7);
  const make = () => sign({ sub: 'x', code: 'abcd1234', sc: 0, pad: 'p'.repeat(pad) }, key);
  let token = await make();
  while (token.length <= max) {
    pad += 1;
    token = await make();
  }
  const over = token;
  while (token.length > max) {
    pad -= 1;
    token = await make();
  }
  return { within: token, over };
}

afterEach(() => {
  delete process.env.JWT_SECRET;
});

describe('sessionTokenWithinCap', () => {
  it('keeps a token of up to 4,096 characters and drops anything longer, empty or missing', () => {
    expect(MAX_SESSION_TOKEN_CHARS).toBe(4_096);
    const atCap = 'a'.repeat(MAX_SESSION_TOKEN_CHARS);
    expect(sessionTokenWithinCap(atCap)).toBe(atCap);
    expect(sessionTokenWithinCap(`${atCap}a`)).toBeUndefined();
    expect(sessionTokenWithinCap('')).toBeUndefined();
    expect(sessionTokenWithinCap(undefined)).toBeUndefined();
    expect(sessionTokenWithinCap(null)).toBeUndefined();
  });
});

describe('the real copy front door (routesToDemo)', () => {
  it('routes a genuine demo session at the cap, and not one over it', async () => {
    const { within, over } = await demoTokensAround(DEMO_KEY, MAX_SESSION_TOKEN_CHARS);
    expect(await routesToDemo('/projects', `token=${within}`, DEMO_KEY)).toBe(true);
    expect(await routesToDemo('/projects', `token=${over}`, DEMO_KEY)).toBe(false);
  });
});

describe("the demo copy's front door (codeIdFromSession)", () => {
  it('reads the code from a genuine session at the cap, and nothing from one over it', async () => {
    process.env.JWT_SECRET = DEMO_KEY;
    const { within, over } = await demoTokensAround(DEMO_KEY, MAX_SESSION_TOKEN_CHARS);
    expect(await codeIdFromSession(within)).toBe('abcd1234');
    expect(await codeIdFromSession(over)).toBeUndefined();
  });
});
