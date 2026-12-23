import { randomBytes, createHash, timingSafeEqual } from 'crypto';
import { connectDB } from '@/lib/db';
import MachineCredential, { MachineCredentialDocument } from '@/models/MachineCredential';
import Account, { AccountDocument } from '@/models/Account';

/**
 * Machine-credential opaque secret primitives (SR-01/G-01).
 *
 * A machine credential is a raw, high-entropy (>=256-bit) secret — NEVER a JWT.
 * This is the structural property the "no login backdoor" constraint depends
 * on: an opaque `mc_<selector>_<verifier>` string cannot be parsed or verified
 * by the cookie resolver's session-token machinery (auth.ts), so it can never
 * become a browser session. This module contains no session-token signing or
 * verification of any kind, and does not depend on the human cookie-session
 * module — see `resolveMachineCaller` below (SR-02/G-02, the partition seam).
 *
 * Wire format: `mc_<selector>_<verifier>`
 *   - selector: randomBytes(8) base64url (fixed-length, 11 chars) — indexed,
 *     O(1) lookup key (NOT secret).
 *   - verifier: randomBytes(32) base64url (>=256-bit) — the secret; stored
 *     ONLY as a SHA-256 hash (`verifier_hash` on MachineCredential), never in
 *     plaintext.
 *
 * The selector is sliced by a FIXED length rather than split on the first/last
 * `_` — base64url's alphabet (A-Za-z0-9-_) can itself contain `_`, so scanning
 * for the separator character would misparse a token whose selector or
 * verifier happens to contain one.
 *
 * `mintSecret()` is co-located here for primitive reuse, but is imported ONLY
 * by the out-of-band operator CLI (plan 21-08) — never by any route/handler
 * (SR-18; Pitfall 6 — the mint CLI must not leak into the shipped bundle).
 */

const TOKEN_PREFIX = 'mc_';
const SELECTOR_BYTES = 8;
const VERIFIER_BYTES = 32;

/** Unpadded base64url character length for a given raw byte length. */
function base64UrlEncodedLength(byteLength: number): number {
  const full = Math.floor(byteLength / 3);
  const remainder = byteLength % 3;
  return full * 4 + (remainder === 0 ? 0 : remainder === 1 ? 2 : 3);
}

const SELECTOR_LENGTH = base64UrlEncodedLength(SELECTOR_BYTES); // 11 for 8 bytes
const VERIFIER_LENGTH = base64UrlEncodedLength(VERIFIER_BYTES); // 43 for 32 bytes

/**
 * The exact shape `mintSecret` produces: `mc_`, an 11-character selector, `_`,
 * a 43-character verifier, both unpadded base64url (58 characters in all).
 * Anything else is refused before any database lookup or hashing.
 */
const CREDENTIAL_SHAPE = new RegExp(
  `^${TOKEN_PREFIX}[A-Za-z0-9_-]{${SELECTOR_LENGTH}}_[A-Za-z0-9_-]{${VERIFIER_LENGTH}}$`,
);

export interface MintedSecret {
  selector: string;
  verifier: string;
  token: string;
}

/**
 * Mints a fresh opaque credential secret. Returns the plaintext `verifier`
 * ONCE — callers must persist only `hashVerifier(verifier)`, never the
 * verifier itself.
 */
export function mintSecret(): MintedSecret {
  const selector = randomBytes(SELECTOR_BYTES).toString('base64url');
  const verifier = randomBytes(VERIFIER_BYTES).toString('base64url');
  return { selector, verifier, token: `${TOKEN_PREFIX}${selector}_${verifier}` };
}

/** SHA-256 digest of the verifier. Fast hash is correct here (not a slow KDF
 * like bcrypt/scrypt) because the verifier is already high-entropy (256-bit
 * CSPRNG) — slow KDFs exist to blunt brute force of low-entropy passwords. */
export function hashVerifier(verifier: string): Buffer {
  return createHash('sha256').update(verifier).digest();
}

/**
 * Normalizes a stored hash value that may come back from a `.lean()` read as
 * a Node `Buffer` OR a BSON Binary-like object (`{ buffer: Uint8Array }`)
 * rather than a Buffer instance. Returns null (never throws) if the shape is
 * unrecognized.
 */
function toBuffer(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (value && typeof value === 'object' && 'buffer' in (value as Record<string, unknown>)) {
    const inner = (value as { buffer: unknown }).buffer;
    if (inner instanceof Uint8Array) return Buffer.from(inner);
  }
  return null;
}

/**
 * Constant-time comparison of a presented verifier against the stored hash.
 * Never throws — returns false on any length mismatch or malformed input.
 */
export function verifierMatches(presented: string, storedHash: Buffer): boolean {
  const stored = toBuffer(storedHash);
  if (!stored) return false;
  let presentedHash: Buffer;
  try {
    presentedHash = hashVerifier(presented);
  } catch {
    return false;
  }
  if (presentedHash.length !== stored.length) return false;
  return timingSafeEqual(presentedHash, stored);
}

export interface ParsedBearer {
  selector: string;
  verifier: string;
}

/**
 * Parses a bearer token of the form `mc_<selector>_<verifier>`. Returns null
 * for anything else — including a JWT (dot-separated base64url segments, no
 * `mc_` prefix), an empty/undefined string, or a malformed opaque token. This
 * null-on-anything-else behavior is what makes the *format* itself the
 * partition: a JWT cookie value can never parse as a machine credential
 * (SR-01/T-01).
 */
export function parseBearer(bearer: string | undefined): ParsedBearer | null {
  if (typeof bearer !== 'string') return null;
  // The exact minted shape, checked before anything else reads the value: no
  // other string reaches the database, whatever its length or characters.
  if (!CREDENTIAL_SHAPE.test(bearer)) return null;
  const rest = bearer.slice(TOKEN_PREFIX.length);
  const selector = rest.slice(0, SELECTOR_LENGTH);
  const verifier = rest.slice(SELECTOR_LENGTH + 1);
  return { selector, verifier };
}

export interface ResolvedMachineCaller {
  /** The matched credential row, without its verifier hash. */
  credential: Omit<MachineCredentialDocument, 'verifier_hash'>;
  caller: AccountDocument;
}

/**
 * SR-02/SR-04 — THE PARTITION SEAM.
 *
 * Resolves an `Authorization: Bearer mc_<selector>_<verifier>` credential to
 * its live, active owner Account. This function lives in a module deliberately
 * SEPARATE from `@/lib/auth.ts` and must NEVER be imported by `getAuthedUser`
 * or any Server Component (G-02) — the `no-restricted-imports` rule in
 * eslint.config.mjs statically enforces this for `src/app/**`; the ONE
 * sanctioned importer is `withAuth`'s future machine branch (plan 21-07).
 *
 * Mirrors auth.ts's `resolveUserFromToken` shape (connect → live Account read
 * → reject non-active) but resolves via selector/hash lookup instead of
 * session-token verification. This module never imports '@/lib/auth' and
 * contains no session-token signing/verification of any kind.
 */
export async function resolveMachineCaller(
  bearer: string | undefined,
): Promise<ResolvedMachineCaller | null> {
  const parsed = parseBearer(bearer);
  if (!parsed) return null; // a JWT cookie value fails to parse here — never a session

  await connectDB();

  // verifier_hash is select:false on the model; this check is one of the two
  // places that asks for it, and it is dropped before the row is returned.
  const row = await MachineCredential.findOne({
    selector: parsed.selector,
  })
    .select('+verifier_hash')
    .lean<MachineCredentialDocument>();
  if (!row) return null;
  // Only an ACCESS credential is a Bearer for the machine API. A refresh
  // credential (90 days) only buys access tokens at POST /api/machine/token;
  // accepting it here bypassed the 1-hour access lifetime (SR-17).
  if (row.token_type !== 'access') return null;
  if (row.revoked_at) return null;
  if (row.expires_at < new Date()) return null;
  if (!verifierMatches(parsed.verifier, row.verifier_hash)) return null;
  const { verifier_hash: _verifierHash, ...cred } = row;
  void _verifierHash;

  const owner = await Account.findById(cred.owner_account_id).lean<AccountDocument>();
  if (!owner || owner.status !== 'active') return null; // SR-04 live revalidation

  return { credential: cred, caller: owner }; // role read LIVE from owner, never from cred
}
