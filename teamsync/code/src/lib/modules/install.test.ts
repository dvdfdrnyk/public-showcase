/**
 * Unit tests for Plan 18-02 `lib/modules/install.ts` — the account-scoped
 * ModuleInstall CRUD + grant-persistence lib-gate.
 *
 * Mocks the `ModuleInstall` Mongoose model at the module boundary with an
 * in-memory store keyed by `account_id|module_id` (mirrors the
 * `notifications.test.ts` cacheStore harness). The store applies the schema
 * DEFAULTS (`enabled: true`, `first_party: false`, `granted_scopes: []`) on
 * upsert so Test 1 can assert default read-back without a live mongoose
 * connection.
 *
 * Coverage:
 *   - Test 1 defaults: a created install reads back enabled:true, first_party:false.
 *   - Test 2 account-scoping: getInstalls(A) returns only A's rows (T-18-05).
 *   - Test 3 upsert idempotency: install() twice → ONE row, second call wins.
 *   - Test 4 setEnabled: flips enabled to false; row persists.
 *   - Test 5 updateGrants: replaces granted_scopes exactly.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store } = vi.hoisted(() => {
  // In-memory stand-in for the ModuleInstall collection keyed by
  // `${account_id}|${module_id}`.
  const store = new Map<string, Record<string, unknown>>();
  return { store };
});

const key = (accountId: unknown, moduleId: unknown) => `${String(accountId)}|${String(moduleId)}`;

vi.mock('@/lib/db', () => ({ connectDB: vi.fn(async () => undefined) }));

vi.mock('@/models/ModuleInstall', () => ({
  default: {
    // find({ account_id }) → .lean() returns only that account's rows.
    find: vi.fn((filter: { account_id: unknown }) => ({
      lean: async () =>
        [...store.values()].filter(
          (row) => String(row.account_id) === String(filter.account_id),
        ),
    })),
    // findOneAndUpdate upsert — apply schema defaults for fields not in $set,
    // then merge $set (the install() call always sets enabled + first_party).
    findOneAndUpdate: vi.fn(
      (
        filter: { account_id: unknown; module_id: unknown },
        update: { $set: Record<string, unknown> },
      ) => ({
        lean: async () => {
          const k = key(filter.account_id, filter.module_id);
          const defaults = { granted_scopes: [], first_party: false, enabled: true };
          const row = { ...defaults, ...update.$set };
          store.set(k, row);
          return row;
        },
      }),
    ),
    // updateOne $set merge (setEnabled / updateGrants).
    updateOne: vi.fn(
      async (
        filter: { account_id: unknown; module_id: unknown },
        update: { $set: Record<string, unknown> },
      ) => {
        const k = key(filter.account_id, filter.module_id);
        const existing = store.get(k);
        if (existing) store.set(k, { ...existing, ...update.$set });
        return { matchedCount: existing ? 1 : 0 };
      },
    ),
  },
}));

import { getInstalls, install, setEnabled, updateGrants } from './install';
import type { AccountDocument } from '@/models/Account';
import type { ModuleManifest } from '@/lib/modules/manifest';

const makeAccount = (id: string) => ({ _id: id }) as unknown as AccountDocument;

const makeManifest = (id: string, version = '1.0.0'): ModuleManifest =>
  ({
    id,
    version,
    name: id,
    module_type: 'content',
    content_source: { repo: 'example-org/teamsync-modules', path: 'guides' },
    entry_point: 'index.md',
    permissions: [],
    update_channel: 'stable',
    navbar: { label: 'X', position: 'top' },
  }) as unknown as ModuleManifest;

beforeEach(() => {
  store.clear();
});

describe('install lib-gate', () => {
  it('Test 1: a created install reads back enabled:true and first_party:false (defaults)', async () => {
    const acct = makeAccount('acct-1');
    const row = await install({
      account: acct,
      manifest: makeManifest('org.example.alpha'),
      grantedScopes: [],
      firstParty: false,
    });
    expect(row.enabled).toBe(true);
    expect(row.first_party).toBe(false);
    expect(row.granted_scopes).toEqual([]);
    expect(row.module_id).toBe('org.example.alpha');
  });

  it('Test 2: getInstalls returns only the calling account rows (T-18-05)', async () => {
    const a = makeAccount('acct-A');
    const b = makeAccount('acct-B');
    await install({ account: a, manifest: makeManifest('org.example.a'), grantedScopes: [], firstParty: false });
    await install({ account: b, manifest: makeManifest('org.example.b'), grantedScopes: [], firstParty: false });

    const aRows = await getInstalls(a);
    expect(aRows).toHaveLength(1);
    expect(aRows[0].module_id).toBe('org.example.a');
    expect(String(aRows[0].account_id)).toBe('acct-A');

    const bRows = await getInstalls(b);
    expect(bRows).toHaveLength(1);
    expect(bRows[0].module_id).toBe('org.example.b');
  });

  it('Test 3: install() twice for the same (account, module) yields ONE row; second call wins', async () => {
    const acct = makeAccount('acct-3');
    await install({
      account: acct,
      manifest: makeManifest('org.example.up', '1.0.0'),
      grantedScopes: ['read.repos'],
      firstParty: false,
    });
    await install({
      account: acct,
      manifest: makeManifest('org.example.up', '2.0.0'),
      grantedScopes: ['read.repos', 'read.projects'],
      firstParty: true,
    });

    const rows = await getInstalls(acct);
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe('2.0.0');
    expect(rows[0].granted_scopes).toEqual(['read.repos', 'read.projects']);
    expect(rows[0].first_party).toBe(true);
  });

  it('Test 4: setEnabled(false) flips enabled; the row still exists', async () => {
    const acct = makeAccount('acct-4');
    await install({ account: acct, manifest: makeManifest('org.example.d'), grantedScopes: [], firstParty: false });

    await setEnabled(acct, 'org.example.d', false);

    const rows = await getInstalls(acct);
    expect(rows).toHaveLength(1);
    expect(rows[0].enabled).toBe(false);
  });

  it('Test 5: updateGrants replaces granted_scopes exactly', async () => {
    const acct = makeAccount('acct-5');
    await install({ account: acct, manifest: makeManifest('org.example.e'), grantedScopes: ['read.repos'], firstParty: false });

    await updateGrants(acct, 'org.example.e', ['read.projects', 'write.repos']);

    const rows = await getInstalls(acct);
    expect(rows[0].granted_scopes).toEqual(['read.projects', 'write.repos']);
  });
});
