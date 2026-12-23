import mongoose from 'mongoose';
import Account from '@/models/Account';
import { SYSTEM_ACTOR_ID } from '@/models/AuditLog';
import { connectDB } from './db';

/**
 * Reserved placeholder Account backing the AuditLog `SYSTEM_ACTOR_ID` sentinel.
 *
 * AuditLog rows for events with no human actor — sign-in rejections that occur
 * BEFORE any Account exists (D-NEW-2 org-gate, D-NEW-4 no-verified-email) plus
 * system-originated cron/scheduler/health-check/digest rows — set
 * `account_id = SYSTEM_ACTOR_ID` (`000000000000000000000000`). Without a real
 * Account at that `_id`, `AuditLog.find().populate('account_id')` silently
 * returns `null` on those rows — a CISO-auditing wart.
 *
 * Seeding ONE reserved Account at that exact `_id` makes those rows populate to
 * a readable `{ name: 'system', status: 'suspended' }` stub, so auditors
 * immediately understand the "no-actor" category with no sentinel-filtering
 * knowledge required.
 *
 * The account is `status:'suspended'` + `role:'system'` and can never
 * authenticate (`resolveUserFromToken` rejects non-active accounts). It uses
 * `github_id: 0` (an impossible GitHub id) — a single present value the
 * sparse-unique `github_id` index tolerates (exactly one such doc). It MUST be
 * excluded from user-facing Account lists via `role:{$ne:'system'}` (see
 * `getAllAccounts`).
 *
 * Replaces the sentinel-only approach documented in SETUP.md §4 (v2.0 → v2.1).
 */
export const SYSTEM_ACCOUNT_NAME = 'system';
export const SYSTEM_ACCOUNT_EMAIL = 'system@teamsync.local';

/** ObjectId form of the AuditLog `SYSTEM_ACTOR_ID` string sentinel. */
export const SYSTEM_ACCOUNT_ID = new mongoose.Types.ObjectId(SYSTEM_ACTOR_ID);

/**
 * Idempotently upsert the reserved system Account. Identity fields are
 * insert-only; `role`/`status` are re-asserted on every call so the doc
 * self-heals — a manual `/api/admin/rebootstrap` runs an `updateMany` that flips
 * non-host accounts to `role:'member'`/`status:'pending'`, and without this
 * re-assertion the system account could linger as a roster-visible non-system
 * account (the `getAllAccounts` `role:{$ne:'system'}` filter would then miss it).
 * Returns whether the doc was created on this call. The SOLE creator of the
 * system Account — both the `seed:system` script and the startup bootstrap path
 * call this same helper so they can never drift.
 */
export async function ensureSystemAccount(): Promise<{ created: boolean }> {
  await connectDB();
  const result = await Account.updateOne(
    { _id: SYSTEM_ACCOUNT_ID },
    {
      $setOnInsert: {
        name: SYSTEM_ACCOUNT_NAME,
        email: SYSTEM_ACCOUNT_EMAIL,
        password_hash: null,
        github_id: 0,
      },
      // Re-asserted every call so the doc self-heals after a rebootstrap flip.
      $set: {
        role: 'system',
        status: 'suspended',
      },
    },
    { upsert: true },
  );
  return { created: result.upsertedCount === 1 };
}
