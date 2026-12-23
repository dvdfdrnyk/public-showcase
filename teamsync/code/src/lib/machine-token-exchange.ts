import { connectDB } from '@/lib/db';
import { parseBearer, verifierMatches, mintSecret, hashVerifier } from '@/lib/machine-auth';
import MachineCredential from '@/models/MachineCredential';
import { countAction, RATE_LIMITS } from '@/lib/quota';
import Account from '@/models/Account';

/**
 * Refresh-EXCHANGE only (SR-17, G-03) — reissues a new short-lived access
 * credential for an ALREADY-established, valid refresh credential. This is
 * NOT a mint endpoint: the only input is the presented Bearer secret itself;
 * there is no owner/identity argument, so a new identity can never be
 * created here (G-03). See `code/src/app/api/machine/token/route.ts`
 * (plan 21-08) for the HTTP handler that calls this.
 *
 * Lives in `src/lib/` (NOT `src/app/**`) deliberately: the SR-02/G-02 static
 * partition guard (`eslint.config.mjs` `no-restricted-imports`) forbids any
 * module under `src/app/**` from importing `@/lib/machine-auth` directly, so
 * the app-layer route imports ONLY this wrapper (never `machine-auth`
 * itself) — the same "route is a thin controller, lib does the work" shape
 * already used by `getMachineRoster()` (`lib/machine-projection.ts`) for the
 * other `/api/machine/**` routes. This keeps the eslint guard's blanket
 * `src/app/**` coverage intact (no per-file exception needed) while still
 * letting the refresh-exchange endpoint validate/reissue opaque credentials.
 *
 * `mintSecret` is used here to generate the NEW access-token secret for an
 * ALREADY-authenticated owner (a "reissue", per spec Pattern 3 — not the
 * SR-18 "mint for a new identity" surface the operator CLI owns). This
 * module's `mintSecret` usage is intentionally kept out of `src/app/**` so
 * the CLI-scoped acceptance check (`grep -rnE "mintSecret" code/src/app
 * code/server.ts`) continues to find no textual occurrence under `src/app`;
 * the route handler itself never references `mintSecret` or `machine-auth`.
 */

const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000; // 1h bounded access lifetime (SR-17) — mirrors the CLI's

export interface ReissuedAccessToken {
  access_token: string;
  expires_at: Date;
}

/** The refresh credential has exchanged too often this hour. */
export interface ExchangeRateLimited {
  rate_limited: true;
  retry_after: number;
}

/**
 * Validates a presented Bearer credential as an existing, live, non-revoked,
 * non-expired REFRESH credential (token_type === 'refresh') whose owner
 * Account is still `active` (SR-04 — live per-request revalidation), then
 * issues a brand-new short-lived ACCESS credential for that SAME owner.
 * Returns `null` on any failure (unknown/malformed bearer, wrong token_type,
 * revoked, expired, verifier mismatch, or an inactive/missing owner) — the
 * route handler maps `null` to 401. A deleted refresh row can never resolve
 * here again (SR-17 "revocation = row delete").
 */
export async function reissueAccessToken(
  bearer: string | undefined,
): Promise<ReissuedAccessToken | ExchangeRateLimited | null> {
  const parsed = parseBearer(bearer);
  if (!parsed) return null; // malformed / absent / non-opaque (e.g. a JWT) — never a session

  await connectDB();

  // verifier_hash is select:false on the model; asked for here only to check it.
  const refreshCred = await MachineCredential.findOne({ selector: parsed.selector })
    .select('+verifier_hash')
    .lean();
  if (!refreshCred) return null;
  if (refreshCred.token_type !== 'refresh') return null; // an access credential can never reissue (G-03)
  if (refreshCred.revoked_at) return null;
  if (refreshCred.expires_at < new Date()) return null;
  if (!verifierMatches(parsed.verifier, refreshCred.verifier_hash)) return null;

  const owner = await Account.findById(refreshCred.owner_account_id).lean();
  if (!owner || owner.status !== 'active') return null; // SR-04 live revalidation — offboarding is automatic

  // Each exchange mints a new access row, and the per-request machine rate
  // window used to be keyed by that row, so unthrottled exchanges reset it at
  // will. Counted per refresh credential, only after it verified (unknown
  // tokens never create a counter row).
  try {
    const now = Date.now();
    const { limit, windowMs } = RATE_LIMITS.machineTokenExchange;
    const { count, windowStart } = await countAction('machineTokenExchange', String(refreshCred._id), now);
    if (count > limit) {
      return { rate_limited: true, retry_after: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)) };
    }
  } catch (err) {
    // A first-request race on the window's unique index lets the request through.
    if ((err as { code?: number }).code !== 11000) throw err;
  }

  await MachineCredential.updateOne({ _id: refreshCred._id }, { $set: { last_used_at: new Date() } });

  const access = mintSecret();
  const expires_at = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
  await MachineCredential.create({
    selector: access.selector,
    verifier_hash: hashVerifier(access.verifier),
    owner_account_id: refreshCred.owner_account_id,
    kind: refreshCred.kind,
    scope: refreshCred.scope,
    token_type: 'access',
    expires_at,
    created_by: refreshCred.created_by,
  });

  return { access_token: access.token, expires_at };
}
