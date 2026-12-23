import { describe, it, beforeAll, afterAll } from 'vitest';

// Deterministic 64-hex-char test key (32 bytes). Generated once at scaffold time via:
//   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// Keeping it as a literal so tests are deterministic across runs — the key is constant
// per test file and is NOT a real production secret (it never leaves this file).
const TEST_ENC_KEY = 'f332642c09a7206cd713243a92c4a928cabb3e677ddaa00418762a756c9b55ef';

beforeAll(() => {
  process.env.GITHUB_OAUTH_ENC_KEY = TEST_ENC_KEY;
});

afterAll(() => {
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

describe('encryption (AES-256-GCM)', () => {
  it.todo('encryptToken + decryptToken round-trip preserves plaintext');
  it.todo('encryptToken produces 3 colon-separated base64 parts');
  it.todo('encryptToken produces a different ciphertext for the same plaintext on each call (random IV)');
  it.todo('decryptToken throws on malformed wire format (missing colons)');
  it.todo('decryptToken throws GCM tag mismatch on tampered ciphertext');
  it.todo('encryptToken throws when GITHUB_OAUTH_ENC_KEY is unset');
  it.todo('encryptToken throws when GITHUB_OAUTH_ENC_KEY is not 64 hex chars');
  it.todo(
    'encrypt/decrypt round-trip works for both access tokens and refresh tokens (D-NEW-3 — same key, same wire format)',
  );
});
