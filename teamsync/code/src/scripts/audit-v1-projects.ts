// Read-only verifier. Outputs CSV of unmigrated v1-mode projects.
// Does NOT mutate any collection. Per D-08 + D-15 — no bulk migrate.
//
// Usage:
//   cd code
//   npx tsx src/scripts/audit-v1-projects.ts > unmigrated.csv
//
// (The `npm run audit:v1-projects` alias is a v2.x cleanup item — package.json
// edit was deferred during Phase 10 Plan 10-05 execution; see SETUP.md for the
// authoritative invocation form.)
//
// Output:
//   stdout — CSV with header line + one row per active v1-mode project
//   stderr — single-line count summary so users can pipe stdout to a file
//            without losing the run-feedback line
//
// v1-mode detection: status='active' AND (github_repos missing OR github_repos.length === 0).
// classification column included per D-NEW-9 + Phase 16 D-10 (free-form
// field replacing the Phase 10 enum): v1-mode rows show 'null (v1-mode)';
// migrated projects get 'coding' / 'outreach' / a free-form string (post
// Plan 16-02 import flow).
//
// Account label lookup uses `github_login` (D-NEW-5 field name) with fallback to
// `email` — covers both v2 OAuth-only accounts and any legacy v1 accounts that
// haven't completed the D-NEW-1 claim flow yet.

import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });
import mongoose from 'mongoose';
import { connectDB } from '../lib/db';
import Project from '../models/Project';
import Account from '../models/Account';
import Update from '../models/Update';

async function audit() {
  await connectDB();

  const v1Projects = await Project.find(
    {
      $or: [{ github_repos: { $exists: false } }, { github_repos: { $size: 0 } }],
      status: 'active',
    },
    { _id: 1, title: 1, created_by: 1, created_at: 1, classification: 1 },
  ).lean();

  console.log('project_id,title,created_by_label,thread_count,classification,created_at');
  for (const p of v1Projects) {
    const creator = await Account.findById(p.created_by, { email: 1, github_login: 1 }).lean();
    const threadCount = await Update.countDocuments({ project_id: p._id });
    const creatorLabel =
      (creator as { email?: string; github_login?: string } | null)?.github_login ??
      (creator as { email?: string; github_login?: string } | null)?.email ??
      'unknown';
    const classificationLabel =
      (p as { classification?: string | null }).classification ?? 'null (v1-mode)';
    const createdAt =
      (p as { created_at?: Date }).created_at instanceof Date
        ? (p as { created_at: Date }).created_at.toISOString()
        : '';
    console.log(
      `${p._id},"${p.title.replace(/"/g, '""')}",${creatorLabel},${threadCount},${classificationLabel},${createdAt}`,
    );
  }

  console.error(
    `\n${v1Projects.length} v1-mode (MongoDB-canonical) project(s) — not yet migrated to a GitHub repo.`,
  );
  await mongoose.disconnect();
  process.exit(0);
}

audit().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});
