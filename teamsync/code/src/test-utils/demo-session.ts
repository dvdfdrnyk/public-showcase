import { NextRequest } from 'next/server';
import { demoRequestContext } from '@/lib/demo-front-door';
import { runWithRequestContext } from '@/lib/request-context';

/**
 * Test helpers for the demo copy's access-code sessions. Requests run inside
 * the request context the real front door (server.ts) would build for them
 * (lib/demo-front-door.ts): the access code comes from the cookie, every time.
 */

export const TEST_ADDRESS = '203.0.113.50';

/** Sets the access-code keys for a test run (both: tests also create codes). */
export function setDemoCodeKeys(): void {
  process.env.DEMO_CODE_HASH_KEY = 'a'.repeat(64);
  process.env.DEMO_CODE_ENCRYPTION_KEY = 'b'.repeat(64);
}

/** Runs `fn` as the front door would run a request carrying `cookie`. */
export async function throughFrontDoor<T>(
  cookie: string,
  path: string,
  fn: () => Promise<T>,
  address: string = TEST_ADDRESS,
): Promise<T> {
  const context = await demoRequestContext(cookie || undefined, path, address);
  return runWithRequestContext(context, fn);
}

/** POSTs to /api/auth/code through the front door. */
export async function postCode(
  body: unknown,
  { cookie = '', address = TEST_ADDRESS }: { cookie?: string; address?: string } = {},
): Promise<Response> {
  const { POST } = await import('@/app/api/auth/code/route');
  return throughFrontDoor(
    cookie,
    '/api/auth/code',
    () =>
      POST(
        new NextRequest('http://localhost/api/auth/code', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
      ),
    address,
  );
}

/** The `token=…` cookie a response set, for the next request's Cookie header. */
export function sessionCookieFrom(res: Response): string {
  const match = /token=([^;]+)/.exec(res.headers.get('set-cookie') ?? '');
  if (!match) throw new Error('no session cookie');
  return `token=${match[1]}`;
}

/** Signs in with `code` (check, then confirm) and returns the session cookie. */
export async function signInWithCode(code: string, address: string = TEST_ADDRESS): Promise<string> {
  const checked = await postCode({ code }, { address });
  if (checked.status !== 200) throw new Error(`code check answered ${checked.status}`);
  const entered = await postCode({ code, confirm: true }, { address });
  if (entered.status !== 200) throw new Error(`sign-in answered ${entered.status}`);
  return sessionCookieFrom(entered);
}
