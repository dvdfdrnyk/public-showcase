import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

/**
 * Opaque, hashed-at-rest machine-credential collection (SR-01/SR-17).
 *
 * NEVER stores the plaintext secret — only `verifier_hash` (a SHA-256 digest of
 * the CSPRNG verifier half of the credential; see lib/machine-auth.ts
 * `mintSecret`/`hashVerifier`). `selector` is the plaintext, indexed lookup key
 * (NOT secret) that keeps resolution an O(1) index lookup instead of an
 * unindexed hash scan across the whole collection (selector + verifier — the
 * GitHub-PAT / Rails `has_secure_token` shape).
 *
 * `owner_account_id` is a real `ref: 'Account'` so "no credential without a
 * resolvable owner" (SR-15) is a schema-level constraint, not just convention.
 *
 * `token_type` carries the SR-17 two-token model: short-lived `access` rows
 * self-expire via the TTL index below; longer-lived `refresh` rows carry a
 * further-out `expires_at` and are the row an operator deletes to revoke /
 * block reissue.
 *
 * Do NOT add any JWT/signing field here (G-01) — the secret is a raw CSPRNG
 * string, hashed at rest. `mintSecret()` (lib/machine-auth.ts) is co-located
 * with the other primitives but is imported ONLY by the out-of-band operator
 * CLI (plan 21-08) — never by this model or any route.
 */
export interface MachineCredentialDocument {
  _id?: mongoose.Types.ObjectId;
  selector: string;
  verifier_hash: Buffer;
  owner_account_id: mongoose.Types.ObjectId;
  kind: 'delegated' | 'service';
  scope: string[];
  token_type: 'access' | 'refresh';
  expires_at: Date;
  revoked_at: Date | null;
  last_used_at: Date | null;
  created_by: string;
}

const MachineCredentialSchema = new Schema<MachineCredentialDocument>({
  selector: { type: String, required: true, unique: true },
  // Never selected by default: only the two credential checks in
  // lib/machine-auth.ts and lib/machine-token-exchange.ts ask for it.
  verifier_hash: { type: Buffer, required: true, select: false },
  owner_account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
  kind: { type: String, enum: ['delegated', 'service'], required: true },
  scope: { type: [String], default: [] },
  token_type: { type: String, enum: ['access', 'refresh'], required: true },
  expires_at: { type: Date, required: true },
  revoked_at: { type: Date, default: null },
  last_used_at: { type: Date, default: null },
  created_by: { type: String, required: true },
});

// SR-17 bounded lifetime: Mongo TTL-deletes a row once its own `expires_at`
// passes — short-lived `access` rows self-expire quickly; `refresh` rows carry
// a longer `expires_at`. Same idiom as RevokedToken.ts's `jti` denylist TTL.
// NOTE: `resolveMachineCaller` (lib/machine-auth.ts) also checks `expires_at`
// explicitly in application code — the TTL monitor runs on its own interval and
// must not be the only enforcement of expiry.
MachineCredentialSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

const MachineCredential = scopedModel(
  mongoose.models.MachineCredential ??
    mongoose.model<MachineCredentialDocument>('MachineCredential', MachineCredentialSchema),
);

export default MachineCredential;
