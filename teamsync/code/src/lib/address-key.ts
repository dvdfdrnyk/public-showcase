import { createHmac } from 'crypto';

/**
 * A keyed hash of a client address (HMAC-SHA256 under DEMO_CODE_HASH_KEY), so
 * the demo copy never stores or logs an address: the sign-in limits key their
 * rows by it (lib/demo-signin-limit.ts) and the request guard's rate-limit log
 * line names it (lib/request-guard.ts). Its own module, with no database
 * imports, so server.ts's request guard can use it.
 */
export function addressKey(address: string): string {
  const hex = process.env.DEMO_CODE_HASH_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('DEMO_CODE_HASH_KEY must be set to 64 hex characters (32 bytes)');
  return createHmac('sha256', Buffer.from(hex, 'hex')).update(`address:${address}`).digest('hex').slice(0, 32);
}
