// Phase 09 Plan 08 (D-03/D-15) — the B2B subscriber all-paths seed roster.
//
// Single source of truth for the demo's seeded subscriber ACCOUNTS + KEYS,
// mirroring the apps/api seed-roster.ts:9-31 all-paths model. Consumed by:
//   - dev.controller.ts POST /dev/seed-roster (materializes accounts + keys into Postgres)
//   - dev.controller.ts GET  /dev/roster      (the dashboard + isolation-test enumeration)
//   - bola.e2e-spec.ts / tenancy.e2e-spec.ts  (the >=2 sandbox tenant isolation fixtures)
//   - the Plan-13 dashboard (key lifecycle + report browser + cost view)
//
// ALL PATHS COVERED (D-15):
//   - every subscription tier: base (cap 1) / standard (cap 5) / full (cap 23)
//   - accounts WITH keys and an account WITHOUT keys
//   - an AT-CAP account (base tier, its single allowed key active)
//   - sandbox AND live keys across accounts
//   - >= 2 distinct SANDBOX tenants for the BOLA + tenancy isolation tests
//
// The accountIds are aligned with test/fixtures/roster.ts (tenantA = full,
// tenantB = base/at-cap, tenantNoKeys = standard/no-keys) so the e2e specs and
// the unit-spec fakes describe ONE roster. Account ids are stable UUIDs so a
// re-seed is idempotent.
//
// KEY SECRETS (D-04/05): keys are minted at seed time via ApiKeyRegistry
// (hash-at-rest); only {displayPrefix, hash} are persisted. The full secret is
// returned ONLY in the in-process seed result (never persisted, never logged)
// so the isolation tests can present a real key to the live ApiKeyGuard.

import type { KeyEnv, Tier } from '../auth/api-key.decorator';

/** A key to mint for a seeded account. */
export interface SeedKeySpec {
  /** Stable label so a test can find "tenant A's sandbox key" deterministically. */
  label: string;
  env: KeyEnv;
  /** Per-key output tier (<= the account subscription tier, D-03). */
  outputTier: Tier;
  rateTier: Tier;
  /** Initial status — 'active' unless a path needs a disabled/revoked fixture. */
  status: 'active' | 'disabled' | 'revoked';
}

/** A subscriber account to seed, with its keys. */
export interface SeedAccountSpec {
  /** Stable, opaque, non-enumerable account id (UUID) — the BOLA scope key (D-08). */
  accountId: string;
  label: string;
  subscriptionTier: Tier;
  keys: SeedKeySpec[];
}

// ── Tenant A — FULL tier (cap 23). Sandbox + live keys + a revoked sandbox key.
//    The happy-path multi-env tenant; one of the two sandbox isolation tenants.
export const SEED_TENANT_A: SeedAccountSpec = {
  accountId: '11111111-1111-4111-8111-111111111111',
  label: 'Acme Lending (full)',
  subscriptionTier: 'full',
  keys: [
    { label: 'A-sandbox', env: 'sandbox', outputTier: 'full', rateTier: 'full', status: 'active' },
    { label: 'A-live', env: 'live', outputTier: 'standard', rateTier: 'standard', status: 'active' },
    { label: 'A-sandbox-revoked', env: 'sandbox', outputTier: 'full', rateTier: 'full', status: 'revoked' },
  ],
};

// ── Tenant B — BASE tier (cap 1), AT CAP (its single allowed key is active),
//    sandbox only. The cross-tenant counterparty for the BOLA 403 fixture and
//    the SECOND sandbox isolation tenant.
export const SEED_TENANT_B: SeedAccountSpec = {
  accountId: '22222222-2222-4222-8222-222222222222',
  label: 'Beacon Credit (base, at-cap)',
  subscriptionTier: 'base',
  keys: [
    { label: 'B-sandbox', env: 'sandbox', outputTier: 'base', rateTier: 'base', status: 'active' },
  ],
};

// ── Tenant C — STANDARD tier (cap 5), NO keys (the empty-account path).
export const SEED_TENANT_NO_KEYS: SeedAccountSpec = {
  accountId: '33333333-3333-4333-8333-333333333333',
  label: 'Cedar Finance (standard, no keys)',
  subscriptionTier: 'standard',
  keys: [],
};

// ── Tenant D — STANDARD tier (cap 5), a sandbox + a live + a DISABLED key.
//    A third sandbox tenant (more isolation coverage) and the disabled-key path.
export const SEED_TENANT_D: SeedAccountSpec = {
  accountId: '44444444-4444-4444-8444-444444444444',
  label: 'Delta Capital (standard)',
  subscriptionTier: 'standard',
  keys: [
    { label: 'D-sandbox', env: 'sandbox', outputTier: 'standard', rateTier: 'standard', status: 'active' },
    { label: 'D-live', env: 'live', outputTier: 'base', rateTier: 'base', status: 'active' },
    { label: 'D-sandbox-disabled', env: 'sandbox', outputTier: 'standard', rateTier: 'standard', status: 'disabled' },
  ],
};

/** The all-paths roster, in seed order. */
export const SEED_ROSTER: SeedAccountSpec[] = [
  SEED_TENANT_A,
  SEED_TENANT_B,
  SEED_TENANT_NO_KEYS,
  SEED_TENANT_D,
];

/** The minted secret a test needs to present a real key to the live guard. */
export interface SeededKey {
  label: string;
  apiKeyId: string;
  /** The full secret (sk_<env>_...) — returned ONCE, never persisted. */
  full: string;
  displayPrefix: string;
  env: KeyEnv;
  outputTier: Tier;
  rateTier: Tier;
  status: 'active' | 'disabled' | 'revoked';
}

/** One seeded account in the in-process seed RESULT. */
export interface SeededAccount {
  accountId: string;
  label: string;
  subscriptionTier: Tier;
  keys: SeededKey[];
}

/** GET /dev/roster row — the dashboard + test enumeration (no key secrets). */
export interface RosterRow {
  accountId: string;
  subscriptionTier: Tier;
  /** Count of currently-ACTIVE keys (the cap-relevant number). */
  keyCount: number;
  /** Distinct key environments present on the account. */
  envs: KeyEnv[];
  /**
   * The signed subscriber SESSION TOKEN for this account (CR-04) — the value the
   * dashboard carries in the X-Subscriber-Session header to sign in. It is NOT
   * the bare accountId: it binds the accountId to an HMAC over a server-only
   * secret, so a guessed accountId without this token cannot authenticate. Only
   * the NODE_ENV-gated /dev/roster route hands it out (the same demo-only gate as
   * the rest of the dev surface).
   */
  sessionToken: string;
}
