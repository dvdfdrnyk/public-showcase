/**
 * Test utility: generate a signed JWT and return it as a cookie header value.
 * Call this AFTER setting process.env.JWT_SECRET in beforeAll.
 */
import { SignJWT } from 'jose';
import { v4 as uuidv4 } from 'uuid';

export async function makeAuthCookie(accountId: string): Promise<string> {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
  const token = await new SignJWT({ sub: accountId, jti: uuidv4() })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
  return `token=${token}`;
}
