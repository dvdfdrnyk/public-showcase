import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { SignJWT } from 'jose';
import { RETURN_PATH_ESCAPES, received } from '@/test-utils/return-path-payloads';

// /login sends a signed-in member on to `return_to`. The page reads the query
// value already decoded once, so these are passed the way Next hands them over.

const cookieJar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined) }),
}));
const redirect = vi.fn((to: string) => {
  throw Object.assign(new Error('NEXT_REDIRECT'), { to });
});
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to) }));
vi.mock('./LoginContents', () => ({ default: () => null }));

const SECRET = 'login-page-test-secret';

async function landsOn(returnTo: string): Promise<string | null> {
  const { default: LoginPage } = await import('./page');
  try {
    await LoginPage({ searchParams: Promise.resolve({ return_to: returnTo }) });
    return null;
  } catch (err) {
    return (err as { to?: string }).to ?? null;
  }
}

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  const token = await new SignJWT({ status: 'approved', role: 'member' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('507f1f77bcf86cd799439011')
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
  cookieJar.set('token', token);
});

beforeEach(() => {
  redirect.mockClear();
});

describe('/login return_to for a signed-in member', () => {
  it('goes to an on-site path', async () => {
    expect(await landsOn('/projects/abc?tab=inbox')).toBe('/projects/abc?tab=inbox');
  });

  it('never redirects off the site: dot segments, backslashes, control characters, encodings, schemes', async () => {
    for (const query of RETURN_PATH_ESCAPES) {
      expect(await landsOn(received(query)), query).toBe('/projects');
    }
  });
});

describe('/login session cookie size cap', () => {
  it('a token over the cap counts as no session: the form shows, nothing is verified or redirected', async () => {
    const { MAX_SESSION_TOKEN_CHARS } = await import('@/lib/session-token');
    const valid = cookieJar.get('token')!;
    // A real token, correctly signed, but longer than the cap: without the cap
    // it would verify and sign the member in.
    const oversized = await new SignJWT({ status: 'approved', role: 'member', pad: 'x'.repeat(MAX_SESSION_TOKEN_CHARS) })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('507f1f77bcf86cd799439011')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET));
    expect(oversized.length).toBeGreaterThan(MAX_SESSION_TOKEN_CHARS);
    cookieJar.set('token', oversized);
    try {
      expect(await landsOn('/projects/abc')).toBeNull();
      expect(redirect).not.toHaveBeenCalled();
    } finally {
      cookieJar.set('token', valid);
    }
  });

  it('a token within the cap still signs a member in', async () => {
    expect(await landsOn('/projects/abc')).toBe('/projects/abc');
  });
});
