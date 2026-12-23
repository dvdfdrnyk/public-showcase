// Wave-0 shared test fixtures — the B2B subscriber roster (all-paths, D-15).
//
// Plain TS objects (NOT DB writes — materialization is Plan 03/05/08). These
// anchor the BOLA + tenancy + key-lifecycle RED specs. Covers every path: all
// three subscription tiers (base/standard/full → key caps 1/5/23, D-03), an
// at-cap account, accounts with and without keys, and both sandbox- and
// live-tier key prefixes (display values only — real minting is Plan 03, D-04/05).

export type SubscriptionTier = 'base' | 'standard' | 'full';
export type KeyEnv = 'sandbox' | 'live';

/** Per-tier max concurrent active keys (D-03). */
export const KEY_CAP: Record<SubscriptionTier, number> = {
  base: 1,
  standard: 5,
  full: 23,
};

export interface RosterKey {
  /** Short display prefix shown in the dashboard (the full secret is shown once). */
  displayPrefix: string;
  env: KeyEnv;
  /** base|standard|full ≤ the account subscription tier (D-03 invariant). */
  outputTier: SubscriptionTier;
  status: 'active' | 'disabled' | 'revoked';
}

export interface RosterTenant {
  /** Opaque, non-enumerable account id (UUID-shaped); the BOLA scope key (D-08). */
  accountId: string;
  label: string;
  subscriptionTier: SubscriptionTier;
  /** True when the account already holds the max active keys for its tier. */
  atCap: boolean;
  keys: RosterKey[];
}

// Tenant A — full tier, at cap is FALSE, holds a sandbox + a live key (the
// happy-path multi-env tenant). Distinct accountId from tenant B for BOLA.
export const tenantA: RosterTenant = {
  accountId: '11111111-1111-4111-8111-111111111111',
  label: 'Acme Lending (full)',
  subscriptionTier: 'full',
  atCap: false,
  keys: [
    { displayPrefix: 'sk_sandbox_AcmeS', env: 'sandbox', outputTier: 'full', status: 'active' },
    { displayPrefix: 'sk_live_AcmeL', env: 'live', outputTier: 'standard', status: 'active' },
  ],
};

// Tenant B — base tier, AT CAP (its single allowed key is active), sandbox only.
// The cross-tenant counterparty for the BOLA 403 fixture (its reports must never
// be visible to tenant A's keys, and vice-versa).
export const tenantB: RosterTenant = {
  accountId: '22222222-2222-4222-8222-222222222222',
  label: 'Beacon Credit (base, at-cap)',
  subscriptionTier: 'base',
  atCap: true,
  keys: [
    { displayPrefix: 'sk_sandbox_BeaconS', env: 'sandbox', outputTier: 'base', status: 'active' },
  ],
};

// Tenant C — standard tier, NO keys yet (the empty-account path).
export const tenantNoKeys: RosterTenant = {
  accountId: '33333333-3333-4333-8333-333333333333',
  label: 'Cedar Finance (standard, no keys)',
  subscriptionTier: 'standard',
  atCap: false,
  keys: [],
};

export const roster: RosterTenant[] = [tenantA, tenantB, tenantNoKeys];

// BOLA cross-tenant fixture (two tenants, two reports) — report ownerships used
// by the bola.spec.ts cross-tenant 403 assertion (D-08). reportA belongs to
// tenant A; reportB to tenant B; a tenant-A key requesting reportB MUST 403.
export const bolaReports = {
  reportA: { reportId: 'aaaaaaaa-0000-4000-8000-000000000001', accountId: tenantA.accountId, env: 'sandbox' as KeyEnv },
  reportB: { reportId: 'bbbbbbbb-0000-4000-8000-000000000002', accountId: tenantB.accountId, env: 'sandbox' as KeyEnv },
};
