/**
 * The AES-256-GCM helper behind the encrypted access-token store and the
 * ACATS account-number column.
 */
import { decrypt, encrypt } from './aes-gcm';

const KEY = 'ab'.repeat(32);
const OTHER_KEY = 'cd'.repeat(32);

describe('aes-gcm', () => {
  it('round-trips, and never emits the plaintext', () => {
    const secret = 'access-sandbox-1234-secret';
    const cipher = encrypt(secret, KEY);
    expect(cipher).not.toContain(secret);
    expect(Buffer.from(cipher, 'base64').toString('utf8')).not.toContain(secret);
    expect(decrypt(cipher, KEY)).toBe(secret);
  });

  it('uses a fresh IV per call (same plaintext, different ciphertext)', () => {
    expect(encrypt('same', KEY)).not.toBe(encrypt('same', KEY));
  });

  it('rejects the wrong key', () => {
    expect(() => decrypt(encrypt('x', KEY), OTHER_KEY)).toThrow();
  });

  it('rejects a tampered ciphertext', () => {
    const buf = Buffer.from(encrypt('account 000123456789', KEY), 'base64');
    buf[buf.length - 1] ^= 0x01;
    expect(() => decrypt(buf.toString('base64'), KEY)).toThrow();
  });

  it('rejects a payload with a truncated tag instead of checking the short tag', () => {
    const buf = Buffer.from(encrypt('x', KEY), 'base64');
    // iv (12) + only 4 bytes of the 16-byte tag, no ciphertext.
    expect(() => decrypt(buf.subarray(0, 16).toString('base64'), KEY)).toThrow();
  });

  it('rejects a key that is not 32 bytes, on both sides', () => {
    expect(() => encrypt('x', 'abcd')).toThrow(/32 bytes/);
    expect(() => decrypt(encrypt('x', KEY), 'abcd')).toThrow(/32 bytes/);
  });
});
