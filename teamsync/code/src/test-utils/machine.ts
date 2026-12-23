/**
 * Test utility: synthetic MachineCredential factory (out-of-band, test-only).
 *
 * This is the ONLY sanctioned test mint path — it writes directly to the
 * (in-memory, for tests) MachineCredential collection and is NEVER a
 * shippable endpoint (SR-18; no-test-auth-backdoor rule: test-auth must stay
 * fully out-of-band, never an app endpoint/env-flag that could ship). Mirrors
 * `test-utils/auth.ts`'s `makeAuthCookie` export style, but for the machine
 * (Bearer, opaque) credential path instead of the human JWT-cookie path.
 *
 * Call AFTER connectDB() has been established in the test's beforeAll.
 */
import mongoose from 'mongoose';
import MachineCredential, { MachineCredentialDocument } from '@/models/MachineCredential';
import { mintSecret, hashVerifier, parseBearer } from '@/lib/machine-auth';

export interface MintSyntheticCredentialOptions {
  owner: string | mongoose.Types.ObjectId;
  kind?: 'delegated' | 'service';
  scope?: string[];
  tokenType?: 'access' | 'refresh';
  expiresAt?: Date;
  createdBy?: string;
}

export interface MintedSyntheticCredential {
  token: string;
  credentialId: string;
}

const ONE_HOUR_MS = 60 * 60 * 1000;

export async function mintSyntheticCredential(
  options: MintSyntheticCredentialOptions,
): Promise<MintedSyntheticCredential> {
  const {
    owner,
    kind = 'delegated',
    scope = [],
    tokenType = 'access',
    expiresAt = new Date(Date.now() + ONE_HOUR_MS),
    createdBy = 'test-harness',
  } = options;

  const { selector, verifier, token } = mintSecret();

  const doc = await MachineCredential.create({
    selector,
    verifier_hash: hashVerifier(verifier),
    owner_account_id: owner,
    kind,
    scope,
    token_type: tokenType,
    expires_at: expiresAt,
    created_by: createdBy,
  });

  return { token, credentialId: doc._id.toString() };
}

/**
 * Test-only lookup: resolves a presented (plaintext) credential token back
 * to its stored `MachineCredential` row, for tests that need to assert
 * post-issuance DB state (e.g. "the newly-reissued access row is unrevoked
 * and carries its own bounded expiry"). Kept here (test-utils, not
 * `src/app/**`) so route-level tests under `src/app/**` never need to import
 * `@/lib/machine-auth` directly — see the SR-02/G-02 `no-restricted-imports`
 * guard in `eslint.config.mjs`, which is scoped to `src/app/**`.
 */
export async function findCredentialRowForToken(
  token: string,
): Promise<MachineCredentialDocument | null> {
  const parsed = parseBearer(token);
  if (!parsed) return null;
  return MachineCredential.findOne({ selector: parsed.selector }).lean<MachineCredentialDocument>();
}
