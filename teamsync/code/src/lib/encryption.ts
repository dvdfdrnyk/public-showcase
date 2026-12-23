import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * AES-256-GCM encryption helpers for OAuth tokens stored at rest on Account documents
 * (per D-02, D-19, and D-NEW-3).
 *
 * Used to encrypt BOTH the GitHub OAuth access token (`github_oauth_token_enc`) AND
 * the GitHub OAuth refresh token (`github_oauth_refresh_token_enc`) — same key, same
 * wire format. The refresh token field was added per D-NEW-3 so we are robust to the
 * GitHub App "Expire user tokens" setting in either state.
 *
 * Wire format: `${ivBase64}:${authTagBase64}:${ciphertextBase64}` — three colon-separated
 * base64 chunks. Stored in a single string field. Splittable on the decrypt path.
 *
 * Key source: `process.env.GITHUB_OAUTH_ENC_KEY` — 64 hex characters (32 bytes = 256 bits).
 * Read at call-time (not module-load) so missing-env throws a descriptive error inside the
 * request — mirrors the `db.ts` MONGODB_URI pattern. NOT derived from `JWT_SECRET` (D-19),
 * so rotating the JWT secret does not invalidate stored OAuth tokens.
 *
 * Key generation (one-time, ops-side):
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *
 * Reference: 10-RESEARCH.md Question 4.
 */

function getKey(): Buffer {
  const hex = process.env.GITHUB_OAUTH_ENC_KEY;
  if (!hex) {
    throw new Error('GITHUB_OAUTH_ENC_KEY environment variable is not set');
  }
  if (hex.length !== 64) {
    throw new Error('GITHUB_OAUTH_ENC_KEY must be 64 hex characters (32 bytes)');
  }
  return Buffer.from(hex, 'hex');
}

/**
 * Encrypts plaintext under AES-256-GCM with a fresh random 12-byte IV.
 *
 * @param plaintext - the string to encrypt (typically a GitHub OAuth access or refresh token).
 * @returns wire-format string `${ivBase64}:${authTagBase64}:${ciphertextBase64}`.
 * @throws Error if GITHUB_OAUTH_ENC_KEY is missing or malformed.
 */
export function encryptToken(plaintext: string): string {
  return encryptString(plaintext, getKey());
}

/** encryptToken's AES-256-GCM, under a caller-supplied 32-byte key (same wire format). */
export function encryptString(plaintext: string, key: Buffer): string {
  // 12-byte (96-bit) IV per NIST SP 800-38D recommendation for GCM.
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

/**
 * Decrypts a wire-format ciphertext produced by encryptToken().
 *
 * @param wire - wire-format string `${ivBase64}:${authTagBase64}:${ciphertextBase64}`.
 * @returns the original plaintext.
 * @throws Error if the wire format is malformed, the key is missing/malformed, or
 *         the GCM authentication tag does not match (tamper detection).
 */
export function decryptToken(wire: string): string {
  return decryptString(wire, getKey());
}

/** decryptToken's AES-256-GCM, under a caller-supplied 32-byte key. */
export function decryptString(wire: string, key: Buffer): string {
  const parts = wire.split(':');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('Malformed ciphertext: expected iv:tag:ct format');
  }
  const [ivB64, tagB64, encB64] = parts;
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(encB64, 'base64')), decipher.final()]);
  return dec.toString('utf8');
}
