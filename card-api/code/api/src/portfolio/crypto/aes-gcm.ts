import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

function keyFromHex(hexKey: string): Buffer {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) {
    throw new Error('encryption key must be 32 bytes hex (64 chars)');
  }
  return key;
}

/**
 * Encrypts plaintext with AES-256-GCM. Output is base64 of `iv || tag || ciphertext`,
 * with a fresh random 12-byte IV per call and the full 16-byte tag.
 * Local stand-in for AWS KMS / Secrets Manager envelope encryption (D-14, D-19).
 */
export function encrypt(plaintext: string, hexKey: string): string {
  const key = keyFromHex(hexKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString('base64');
}

/**
 * Decrypts a payload from `encrypt`. Throws on a wrong key, a tampered
 * ciphertext, or a truncated payload: the decipher is pinned to the full
 * 16-byte tag, so a shortened tag (which GCM would otherwise accept, with far
 * weaker integrity) is rejected rather than checked.
 */
export function decrypt(payload: string, hexKey: string): string {
  const key = keyFromHex(hexKey);
  const buf = Buffer.from(payload, 'base64');
  if (buf.length < IV_BYTES + TAG_BYTES) {
    throw new Error('ciphertext is too short');
  }
  const iv = buf.subarray(0, IV_BYTES);
  const tag = buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = buf.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv(ALGO, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
