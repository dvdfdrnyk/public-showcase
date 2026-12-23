/**
 * Phase 18 (PC-04) module install + grant persistence lib-gate.
 *
 * Account-scoped CRUD over the `ModuleInstall` collection (OD-3). Mirrors the
 * Phase 17 `lib/inbox/cache.ts` Mongoose-CRUD + single-trip `findOneAndUpdate`
 * upsert pattern.
 *
 * **Cross-account isolation (T-18-05):** every read/write is filtered by
 * `account_id`; `getInstalls` returns only the calling account's rows, and
 * `install` upserts on the compound `(account_id, module_id)` key so the same
 * module installed by two accounts produces two distinct rows.
 *
 * Consumed by the route layer (18-03) and UI (18-04).
 */

import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import ModuleInstall, { type ModuleInstallDocument } from '@/models/ModuleInstall';
import type { ModuleManifest } from '@/lib/modules/manifest';
import type { ScopeString } from '@/lib/modules/scopes';
import type { AccountDocument } from '@/models/Account';

/** Narrow an AccountDocument to its `_id` ObjectId. */
function accountId(account: AccountDocument): mongoose.Types.ObjectId {
  return (account as unknown as { _id: mongoose.Types.ObjectId })._id;
}

/**
 * Return all installs for ONE account. Account-scoped — never leaks another
 * account's rows (T-18-05 / Test 2).
 */
export async function getInstalls(
  account: AccountDocument,
): Promise<ModuleInstallDocument[]> {
  await connectDB();
  return ModuleInstall.find({ account_id: accountId(account) }).lean<ModuleInstallDocument[]>();
}

/**
 * Upsert an install for `(account, manifest.id)`. Idempotent on the compound
 * unique key — a second call for the same (account, module) updates the
 * existing row (version / granted_scopes / source_url / first_party win) rather
 * than inserting a duplicate (Test 3). Always sets `enabled: true` and refreshes
 * `installed_at` on (re)install.
 */
export async function install(args: {
  account: AccountDocument;
  manifest: ModuleManifest;
  grantedScopes: ScopeString[];
  sourceUrl?: string;
  firstParty: boolean;
}): Promise<ModuleInstallDocument> {
  await connectDB();
  const doc = await ModuleInstall.findOneAndUpdate(
    { account_id: accountId(args.account), module_id: args.manifest.id },
    {
      $set: {
        account_id: accountId(args.account),
        module_id: args.manifest.id,
        version: args.manifest.version,
        granted_scopes: args.grantedScopes,
        source_url: args.sourceUrl,
        first_party: args.firstParty,
        enabled: true,
        installed_at: new Date(),
      },
    },
    { upsert: true, new: true },
  ).lean<ModuleInstallDocument>();
  // findOneAndUpdate with upsert+new always returns the doc.
  return doc as ModuleInstallDocument;
}

/**
 * Toggle the `enabled` flag for one install. The row is NOT deleted — disabling
 * preserves the granted scopes so re-enabling does not re-prompt for consent
 * (Test 4).
 */
export async function setEnabled(
  account: AccountDocument,
  moduleId: string,
  enabled: boolean,
): Promise<void> {
  await connectDB();
  await ModuleInstall.updateOne(
    { account_id: accountId(account), module_id: moduleId },
    { $set: { enabled } },
  );
}

/**
 * Replace the granted scope set for one install (Test 5). Used when an account
 * re-consents (grants or revokes a scope) without changing the installed
 * version.
 */
export async function updateGrants(
  account: AccountDocument,
  moduleId: string,
  scopes: ScopeString[],
): Promise<void> {
  await connectDB();
  await ModuleInstall.updateOne(
    { account_id: accountId(account), module_id: moduleId },
    { $set: { granted_scopes: scopes } },
  );
}
