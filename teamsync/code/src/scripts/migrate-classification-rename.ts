/**
 * One-shot DB backfill — flips the Project collection's legacy Phase 10 field
 * (`repo_profile`) to the Phase 16 D-10 name (`classification`). Read-only by
 * default; `--execute` mutates.
 *
 * Phase 16 Plan 16-01 Task 4 — implements D-16. The mongosh-equivalent script
 * is committed as TypeScript per the project's established migration-script
 * convention (`audit-v1-projects.ts`, `sweep-v1-data.ts`).
 *
 * --------------------------------------------------------------------------
 * CRITICAL ORDERING (per RESEARCH Q4):
 *
 *   This script MUST run AFTER all consumer code is updated and deployed.
 *   Plan 16-01 Tasks 1-3 already ship the model + parser + runtime code that
 *   reads from `classification`; running this script BEFORE that code lands
 *   would leave docs renamed and the running app instance reading from a
 *   field that no longer exists, producing crashes.
 *
 *   Run order:
 *     1. Merge Plan 16-01 to main, deploy to environment.
 *     2. Verify the deployment is reading the new field (e.g., open a v2
 *        project's /repo/structure endpoint and confirm 200 response).
 *     3. Run this script with --execute against that environment's MongoDB.
 *
 * --------------------------------------------------------------------------
 * AUDIT COLLECTION: NOT INCLUDED.
 *
 *   The CONTEXT D-16 hedge ("only if the audit collection actually uses
 *   this field — Plan 16-01 verifies") resolves to: the audit-log schema
 *   has NO classification or legacy-Phase-10 field. The Project collection
 *   backfill is the only data migration needed.
 *
 * --------------------------------------------------------------------------
 * IDEMPOTENCY:
 *
 *   Safe to re-run. The aggregation pipeline updateMany filter
 *   `{ repo_profile: { $exists: true } }` only matches unmigrated docs, so
 *   already-migrated docs no-op on subsequent runs. The pre-flight count +
 *   post-flight verification queries both report 0 stragglers on re-run.
 *
 * --------------------------------------------------------------------------
 * USAGE (from `code/`):
 *
 *   # Dry run (default) — counts + samples the docs that would be migrated.
 *   npx tsx src/scripts/migrate-classification-rename.ts
 *
 *   # Execute — performs the renames; exits 1 if post-flight finds stragglers.
 *   npx tsx src/scripts/migrate-classification-rename.ts --execute
 *
 * Exit codes: 0 success, 1 runtime error / verification failure.
 */

import 'dotenv/config';
import { config as dotenvConfig } from 'dotenv';
import path from 'path';

dotenvConfig({ path: path.resolve(process.cwd(), '.env.local') });

import mongoose from 'mongoose';
import { connectDB } from '../lib/db';

async function main() {
  const execute = process.argv.includes('--execute');

  await connectDB();

  const mode = execute ? 'EXECUTE' : 'DRY RUN';
  const startedAt = new Date().toISOString();
  console.log(
    `\n=== Phase 16 D-16 classification rename (mode: ${mode}) ===`,
  );
  console.log(`Started: ${startedAt}\n`);

  const db = mongoose.connection.db;
  if (!db) {
    console.error('mongoose connection has no .db handle — aborting');
    await mongoose.disconnect();
    process.exit(1);
  }
  const projects = db.collection('projects');

  // Pre-flight count: how many Project docs still carry the legacy field.
  const totalBefore = await projects.countDocuments({
    repo_profile: { $exists: true },
  });
  console.log(`[pre-flight] Project docs with legacy repo_profile field: ${totalBefore}`);

  if (totalBefore === 0) {
    console.log('\nNothing to migrate. Exiting clean (0).');
    await mongoose.disconnect();
    process.exit(0);
  }

  if (!execute) {
    // Dry-run branch: sample up to 3 affected docs so the operator can sanity-check.
    const sample = await projects
      .find(
        { repo_profile: { $exists: true } },
        { projection: { _id: 1, title: 1, repo_profile: 1 } },
      )
      .limit(3)
      .toArray();
    console.log('\n[dry-run] Sample of up to 3 affected docs (no mutation):');
    for (const doc of sample) {
      const d = doc as unknown as {
        _id: mongoose.Types.ObjectId;
        title?: string;
        repo_profile?: string | null;
      };
      console.log(
        `  - ${d._id}  ${(d.title ?? '(no title)').slice(0, 60)}  repo_profile=${String(d.repo_profile)}`,
      );
    }
    console.log(
      '\nRe-run with --execute to perform the rename. No changes made.',
    );
    await mongoose.disconnect();
    process.exit(0);
  }

  // Execute branch: aggregation-pipeline updateMany.
  //
  // $set first copies repo_profile into classification, then $unset removes
  // repo_profile. Atomic per-doc (single document write per update entry).
  // Matches existing 'coding'/'outreach' values are preserved verbatim.
  console.log('\n[execute] Running aggregation-pipeline updateMany...');
  const result = await projects.updateMany(
    { repo_profile: { $exists: true } },
    [
      { $set: { classification: '$repo_profile' } },
      { $unset: 'repo_profile' },
    ],
  );
  console.log(
    `[execute] matched=${result.matchedCount} modified=${result.modifiedCount}`,
  );

  // Post-flight verification — every doc must now have the new field and not
  // the old one. Stragglers indicate a partial write (extremely unlikely with
  // updateMany but worth checking).
  const stragglers = await projects.countDocuments({
    repo_profile: { $exists: true },
  });
  console.log(
    `[post-flight] Project docs still carrying legacy repo_profile field: ${stragglers} (should be 0)`,
  );

  await mongoose.disconnect();
  if (stragglers > 0) {
    console.error(
      `\nFAIL: ${stragglers} docs still have repo_profile. Investigate before re-running.`,
    );
    process.exit(1);
  }
  console.log('\nSuccess. All Project docs migrated. Exiting (0).');
  process.exit(0);
}

main().catch(async (err) => {
  console.error('Migration script failed:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // Already disconnected or never connected — ignore.
  }
  process.exit(1);
});
