/**
 * Test utility: seed an account's secret fields and assert a response carries
 * none of them (lib/accounts.ts ACCOUNT_SECRET_FIELDS).
 */
import { expect } from 'vitest';
import mongoose from 'mongoose';
import { ACCOUNT_SECRET_FIELDS } from '@/lib/accounts';

export const SECRET_VALUES: Record<(typeof ACCOUNT_SECRET_FIELDS)[number], string> = {
  password_hash: 'test-secret-password-hash',
  github_oauth_token_enc: 'test-secret-access-token-blob',
  github_oauth_refresh_token_enc: 'test-secret-refresh-token-blob',
  token: 'test-secret-legacy-session-token',
};

/**
 * Writes every secret field onto an account. Goes straight to the collection
 * so the old `token`, which the schema no longer declares, is stored too.
 */
export async function seedAccountSecrets(accountId: string): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB not connected');
  await db
    .collection('accounts')
    .updateOne({ _id: new mongoose.Types.ObjectId(accountId) }, { $set: SECRET_VALUES });
}

/** Asserts a response body has none of the secret fields or values, at any depth. */
export function expectNoAccountSecrets(body: unknown): void {
  const text = JSON.stringify(body);
  for (const field of ACCOUNT_SECRET_FIELDS) expect(text).not.toContain(`"${field}"`);
  for (const value of Object.values(SECRET_VALUES)) expect(text).not.toContain(value);
}
