# Phase 16 — Pattern Map

**Generated:** 2026-05-25
**Source:** `16-CONTEXT.md` (30 locked decisions) + codebase scan of `code/src/` + recent PATTERNS reference (12-PATTERNS.md). RESEARCH.md not yet present at write time — pattern map derived from CONTEXT alone.
**Purpose:** For every file Phase 16 must create or modify, identify the closest existing analog in the codebase so the executor can mirror the established pattern rather than re-invent.

> Phase 16 is the **third on-ramp for project creation** (after v1 markdown import + Phase 10 migrate wizard). The schema rename (`repo_profile` → `classification`) is load-bearing across model, yml parser, conventions lib, 3 existing API routes, the migrate wizard, and an existing AuditLog enum — all the "MODIFY" cells in the table below stem from that rename. The 5 likely plan boundaries (16-01..16-05) come from CONTEXT's "Specific Ideas" section.

> CONTEXT D-09 already writes the exact yml shape verbatim; this PATTERNS doc does not reproduce it — see CONTEXT 16-CONTEXT.md:99-110.

---

## File classification

### Role categories

| Role | What it does | Phase 16 examples |
|------|-------------|-------------------|
| **Mongoose model (field rename)** | Rename `repo_profile` to `classification`; drop enum constraint | `Project.ts`, `AuditLog.ts` (modify) |
| **Lib utility (yml parser)** | Pure parser w/ structured errors + transition layer | `team-sync-yml.ts` (modify — schema_version 2, D-10a) |
| **Lib utility (sections classifier)** | Pure classifier — graceful fallback for unknown classifications | `conventions.ts` (modify — D-14) |
| **Lib utility (NEW — section auto-detector)** | Pure classifier — folder-name heuristics → render kind | `lib/github/detectSections.ts` (new) |
| **Lib utility (NEW — yml generator)** | Pure builder — D-09 yml shape from detected sections + classification | `lib/github/generateYml.ts` (new) |
| **Lib utility (NEW — URL parser)** | Pure parser — full-GitHub-URL regex (extracted from MigrateRepoWizard) | `lib/github/parseRepoUrl.ts` (new) |
| **Lib utility (NEW — Octokit metadata wrapper)** | Thin wrapper over Octokit installation client | `lib/github/getRepoMetadata.ts` (new) |
| **Authed API route (NEW probe)** | `withAuth(handler)` — URL-keyed; read-scope; install-gated | `app/api/github/import/preview/route.ts` (new) |
| **Authed API route (NEW atomic create)** | `withAuth(handler)` — re-runs probe + writes yml + creates Project + audit | `app/api/projects/import/route.ts` (new) |
| **Modified API routes (field rename consumers)** | TS find-and-replace of `repo_profile` → `classification` + `profile:` → `classification:` | `[id]/repo/structure/route.ts`, `[id]/github/link/route.ts`, `[id]/github/preview/route.ts` (modify) |
| **React modal component (NEW state-machine sub-modal)** | 6-state machine inside one modal shell (URL → install-gate → review/yml-exists / review/yml-missing / yml-malformed / already-linked) | `components/ImportFromGitHubModal.tsx` (new) |
| **React picker component (NEW — autocomplete)** | Editable input + DB-derived dropdown + accept-new-value | `components/ClassificationPicker.tsx` (new) |
| **Modified React components (TS rename + UI extension)** | `MigrateRepoWizard.tsx` field rename; `ProjectForm.tsx` second import button + import-meta routing | `components/MigrateRepoWizard.tsx`, `components/ProjectForm.tsx` (modify) |
| **Migration script (NEW backfill)** | One-shot rename script — read .env.local + connectDB + updateMany pipeline | `scripts/migrate-classification-rename.ts` (new) |
| **UAT runbook (NEW)** | 6-scenario operator walkthrough mirroring 12-VERIFICATION.md format | `.planning/phases/16-import-from-github/16-VERIFICATION.md` (new) |

### Data flow buckets

- **Import probe (read-scope, URL-keyed):** User pastes URL → `parseRepoUrl()` extracts owner/name → `withFreshToken(checkRepoAccess)` (user OAuth, auto-refresh) → `checkAppInstalledOnRepo(owner, name)` (installation auth) → if not installed, return 412 + install_url → else `getRepoMetadata`, `getRepoFileContent('.team-sync.yml')`, `getRepoFileContent('README.md')`, top-level git tree fetch + `detectSections()` heuristics + duplicate check via `Project.findOne({'github_repos.owner', 'github_repos.name'})` + `Project.distinct('classification')` → return shaped probe payload.

- **Import create (atomic write):** Client submits `_import_meta` + user-edited form fields → route re-runs probe → if still no duplicate AND yml still missing → `generateYml({classification, detected_sections})` then `commitAndPush(.team-sync.yml, …, TEAM_SYNC_BOT_AUTHOR)` → create Project with `classification`, `github_repos:[…]` → `recordAudit({action: 'project_imported'})` → 201 with project_id. On yml-write failure after Project create, cleanup deletes the Project doc.

- **Schema-rename cascade:** TS find-and-replace `repo_profile` → `classification` across Project model, AuditLog model, 3 API routes, MigrateRepoWizard. yml parser gains `schema_version: 2` + `classification:` field + transition layer (D-10a) emitting `legacy_yml_profile_warning` AuditLog on every v1-schema yml read at runtime. mongosh script runs once on deploy to rename existing docs.

- **Free-form classification UX:** `ClassificationPicker` mounts → fetch `/api/projects?distinct=classification` (or in-component query) returns `string[]` deduplicated suggestions → merged with hardcoded baseline `['coding', 'outreach']` → user picks existing OR types new + presses Enter to commit → value flows up to ImportFromGitHubModal state → into form via ProjectForm `_import_meta`.

---

## Files to create

### 1. `code/src/components/ImportFromGitHubModal.tsx` (NEW)

**Role:** Sub-modal mounted by `ProjectForm.tsx` Import-from-GitHub button (D-20). 6-state React state machine inside one shell (URL → app-install-gate → review-yml-exists / review-yml-missing / yml-malformed / already-linked). On import → calls `onImport(parsedFields, importMeta)` and parent closes the sub-modal.

**Closest analog:** `code/src/components/MigrateRepoWizard.tsx` (the existing 4-step wizard modal — uses the same dark-theme tokens, the same backdrop+escape discard-confirm pattern, and the same fetch-then-render structure). Phase 16 collapses 4 steps into 1 modal with state machine because the import flow is self-contained per D-20.

**Imports pattern (mirror lines 1-9 of MigrateRepoWizard):**
```typescript
'use client';
import { useEffect, useState } from 'react';
import { DiscardConfirmDialog } from './ConfirmDialog';
// Plan 16-02 lib (new):
import { parseRepoUrl } from '@/lib/github/parseRepoUrl';
import ClassificationPicker from './ClassificationPicker';
```

**State machine pattern (lines 176-186 — extend states):**
```typescript
const [step, setStep] = useState<'url' | 'install-gate' | 'review' | 'yml-malformed' | 'already-linked'>('url');
const [repoUrl, setRepoUrl] = useState('');
const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
const [classification, setClassification] = useState<string | null>(null);
// dirty-state guard pattern lines 224-244 — reuse verbatim
```

**App-install-gate UI pattern (lines 613-633):**
```tsx
{!previewResult.app_installed ? (
  <div className="border px-4 py-3 text-xs"
       style={{ color: '#EFECE7', borderColor: '#7a3a3a', background: '#3a1a1a' }}>
    team-sync GitHub App not installed on <code>{owner}</code>.
    <a href="https://github.com/apps/teamsync-app/installations/new"
       target="_blank" rel="noopener noreferrer" className="underline">Install</a>
  </div>
) : null}
```

**Probe-fetch pattern (lines 258-287 — adapt endpoint + payload):** Phase 16 calls `POST /api/github/import/preview` with `{ url }` instead of `{ owner, name, profile }`; the error→state-transition pattern is identical.

**Modal shell + DiscardConfirmDialog pattern (lines 400-436, 818-826):** Reuse verbatim — same #232323 / #EFECE7 / #A39C8F color tokens, same Escape+backdrop close-attempt guard, same backdrop blur layout.

**Data flow:**
- Imports: parseRepoUrl, ClassificationPicker, DiscardConfirmDialog
- Calls: `POST /api/github/import/preview` (D-17)
- Exposes: `onImport(parsedFields, importMeta)` callback → ProjectForm's `applyParsedFields` + `setImportMeta`
- Plan boundary: **16-03**

---

### 2. `code/src/components/ClassificationPicker.tsx` (NEW)

**Role:** Free-form classification picker (D-12). Renders an editable input + dropdown showing baseline `['coding','outreach']` + DB-distinct values. User can pick existing OR type a brand-new value (Enter / blur-with-non-empty-unique commits).

**Closest analog:** `code/src/components/TagCombobox.tsx` — identical pattern (typeahead + filter against `availableTags` + "Create new" option + onMouseDown/preventDefault to avoid input blur).

**Imports + ref pattern (TagCombobox lines 1-23):**
```typescript
'use client';
import { useState, useRef, useEffect } from 'react';
// no slugify needed — D-12: case-sensitive, values rendered as typed
```

**Filter + create-option pattern (lines 27-37 — drop slugify, use string equality):**
```typescript
const filteredOptions = availableClassifications.filter((c) => {
  if (selectedValue === c) return false;
  if (!inputValue) return true;
  return c.toLowerCase().includes(inputValue.toLowerCase());
});
const hasExactMatch = availableClassifications.includes(inputValue.trim());
const showCreateOption =
  inputValue.trim().length > 0 && !hasExactMatch;
```

**Dropdown + "Create" item pattern (lines 85-117 — adapt label):**
```tsx
{showCreateOption && (
  <li>
    <button type="button"
      onMouseDown={(e) => { e.preventDefault(); handleCreate(); }}
      className="w-full text-left px-3 py-2 text-sm text-[#DEDEDE] hover:bg-[#2E2E2E] transition-colors">
      Use &apos;{inputValue.trim()}&apos; as a new classification
    </button>
  </li>
)}
```

**Outside-click pattern (lines 62-70):** Reuse verbatim.

**Differences from TagCombobox:**
- Single value (not array) — `selectedValue: string` instead of `selectedTags[]`
- Case-sensitive (D-12) — no `normalizeSlug` call
- D-13 heuristic default value pre-populated by parent (visible on first render)
- D-06 read-only mode when yml already provides classification — annotation "(from `.team-sync.yml`)"

**Data flow:**
- Imports: react
- Receives: `availableClassifications: string[]`, `value: string | null`, `onChange(value)`, `readOnly?: boolean`
- Plan boundary: **16-03**

---

### 3. `code/src/lib/github/detectSections.ts` (NEW)

**Role:** Pure classifier — given a list of top-level tree entries, exclude build artifacts and map remaining folders to `{name, path, render}` via D-09a folder-name heuristics.

**Closest analog:** `code/src/lib/github/conventions.ts` — same pure-classifier shape (no I/O, takes tree_entries, returns shaped data). Plan 16-02 NEW module follows the same module-comment header convention.

**Module header pattern (conventions.ts lines 1-24):** Mirror — describe pattern, decisions, audit semantics if any.

**Pure-classifier signature pattern (conventions.ts lines 96-100):**
```typescript
export function detectSections(args: {
  tree_entries: TreeEntry[];  // top-level git tree, depth 1
}): Array<{ name: string; path: string; render: 'list' | 'grid' | 'timeline' | 'file_tree' }> {
  // D-09 exclusion list
  const EXCLUDE = new Set([
    '.git', 'node_modules', 'dist', '.next', 'coverage', '.cache',
    'target', '__pycache__', '.venv', 'venv', 'build', 'out',
    '.vercel', '.turbo',
  ]);
  // D-09a heuristic — folder-name match (case-insensitive)
  // … return shaped result
}
```

**Render-kind heuristic constants pattern (mirror conventions.ts:142 expectedRootFiles construction):** Build module-scope `Set`s, not inline literals. Comment with the CONTEXT decision IDs (D-09, D-09a).

**Data flow:**
- Imports: `TreeEntry` type from `@/models/RepoCache`
- Pure function — no I/O, no audit emission. Caller fetches the tree, passes it in.
- Plan boundary: **16-02**

---

### 4. `code/src/lib/github/generateYml.ts` (NEW)

**Role:** Pure builder — given `{classification, detected_sections}`, returns the yml string per D-09 shape (`schema_version: 2`, `classification:`, `sections:`, `ignore:`).

**Closest analog:** `code/src/lib/github/team-sync-yml.ts` (existing parser; the inverse direction). New module imports `TeamSyncYmlConfig` after Plan 16-01 widens it; uses `yaml` v2.x's `stringify` (matching the project's chosen lib per RESEARCH Q2 noted in team-sync-yml.ts line 7).

**Module header pattern (team-sync-yml.ts lines 1-26):** Same level of detail.

**`yaml` library serialization pattern (analog to parser line 28):**
```typescript
import YAML from 'yaml';
import { PROFILES } from '@/lib/profile-presets';

export function generateYml(args: {
  classification: string;
  detected_sections: Array<{ name: string; path: string; render: string }>;
}): string {
  // D-09: ignore: every PROFILES default path NOT in detected_sections
  const detectedPaths = new Set(args.detected_sections.map((s) => s.path));
  const profileDefaultPaths = [
    ...PROFILES.coding.sections.map((s) => s.path),
    ...PROFILES.outreach.sections.map((s) => s.path),
  ].filter((p) => p && !detectedPaths.has(p));
  return YAML.stringify({
    schema_version: 2,
    classification: args.classification,
    sections: args.detected_sections.map((s) => ({
      name: s.name, path: s.path, render: s.render,
    })),
    ignore: profileDefaultPaths,
  });
}
```

**Data flow:**
- Imports: `yaml`, `PROFILES`
- Pure function — no I/O
- Caller (the `/api/projects/import` route, Plan 16-02) chains: `detectSections() → generateYml() → commitAndPush()`
- Plan boundary: **16-02**

---

### 5. `code/src/lib/github/parseRepoUrl.ts` (NEW — extracted)

**Role:** Pure parser — full-GitHub-URL regex returning `{owner, name} | null`.

**Closest analog:** `code/src/components/MigrateRepoWizard.tsx` lines 94-102 — the exact regex + function already exists inline. Plan 16-02 verifies + extracts.

**Code to extract verbatim (MigrateRepoWizard.tsx:96-102):**
```typescript
const GITHUB_URL_RE = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;

export function parseRepoUrl(url: string): { owner: string; name: string } | null {
  const match = GITHUB_URL_RE.exec(url.trim());
  if (!match) return null;
  return { owner: match[1], name: match[2] };
}
```

**Migration step (Plan 16-02 task):**
1. Create `code/src/lib/github/parseRepoUrl.ts` with the verbatim code
2. Update MigrateRepoWizard.tsx to `import { parseRepoUrl } from '@/lib/github/parseRepoUrl'`
3. Delete the inline definition there

**Data flow:**
- Used by: `MigrateRepoWizard.tsx`, `ImportFromGitHubModal.tsx`, `/api/github/import/preview/route.ts`, `/api/projects/import/route.ts`
- Plan boundary: **16-02**

---

### 6. `code/src/lib/github/getRepoMetadata.ts` (NEW — Octokit wrapper)

**Role:** Wrapper around Octokit installation client's `GET /repos/{owner}/{repo}` returning `{owner, name, default_branch, description, private}`. Used by D-17 to populate the review-screen repo-metadata block.

**Closest analog:** `code/src/lib/github-app.ts:398-411` (`checkRepoAccess` — already calls this same endpoint via user token; new function uses installation token + returns more fields).

**Pattern (mirror github-app.ts:398-411 + 433-449):**
```typescript
import { getInstallationOctokit } from '@/lib/github-app';

export async function getRepoMetadata(owner: string, name: string): Promise<{
  owner: string; name: string; default_branch: string; description: string | null; private: boolean;
} | null> {
  const octokit = await getInstallationOctokit();
  try {
    const res = await octokit.request('GET /repos/{owner}/{repo}', { owner, repo: name });
    return {
      owner: res.data.owner.login,
      name: res.data.name,
      default_branch: res.data.default_branch ?? 'main',
      description: res.data.description ?? null,
      private: res.data.private ?? false,
    };
  } catch (err) {
    // is404 check — match the pattern in github-app.ts:408, 446
    if ((err as { status?: number })?.status === 404) return null;
    throw err;
  }
}
```

**Note (CONTEXT canonical refs):** Could equivalently live inside `lib/github-app.ts` as an exported function alongside `checkAppInstalledOnRepo`. Plan 16-02 picks the location; the patterns above apply either way.

**Data flow:**
- Imports: `getInstallationOctokit` from `@/lib/github-app`
- Used by: `/api/github/import/preview/route.ts`
- Plan boundary: **16-02**

---

### 7. `code/src/app/api/github/import/preview/route.ts` (NEW)

**Role:** URL-keyed probe endpoint per D-17. Validates URL → install-gate → access-check → fetch yml/README/tree → run `detectSections` heuristics + D-13 heuristic classification + DB-distinct suggestions + duplicate check. Returns shaped probe payload. No mutation.

**Closest analog:** `code/src/app/api/projects/[id]/github/preview/route.ts` — identical structure for install-gate + access-check + file-fetch. Phase 16's version is URL-keyed (no project id in path) and writes-no-state.

**Imports pattern (preview/route.ts:1-11 — adapt for new libs):**
```typescript
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import {
  checkRepoAccess, checkAppInstalledOnRepo, getRepoFileContent, withFreshToken,
} from '@/lib/github-app';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
// Plan 16-02 new libs:
import { parseRepoUrl } from '@/lib/github/parseRepoUrl';
import { detectSections } from '@/lib/github/detectSections';
import { getRepoMetadata } from '@/lib/github/getRepoMetadata';
import { parseAndValidate as parseYml } from '@/lib/github/team-sync-yml';
import type { AccountDocument } from '@/models/Account';
```

**withAuth + body-validation pattern (preview/route.ts:57-83 — adapt: URL string body, return invalid_url 400):**
```typescript
export const POST = withAuth(async (req, _context, user) => {
  let body: { url?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  if (!body.url) return NextResponse.json({ error: 'invalid_url' }, { status: 400 });
  const parsed = parseRepoUrl(body.url);
  if (!parsed) return NextResponse.json({ error: 'invalid_url' }, { status: 400 });
  const { owner, name } = parsed;
  // … install-gate FIRST per D-03 → access-check → metadata fetch
});
```

**Install-gate-first ordering (CONTRAST with preview/route.ts):** Existing analog (`[id]/github/preview`) does access-check first then install-check. **D-03 reverses this for import** — install-gate fires BEFORE access-check so the modal shows clean install copy without a partial state. Plan 16-02 implementation note: call `checkAppInstalledOnRepo` first; on `installed: false` return 412 with install_url; only then `withFreshToken(checkRepoAccess)`.

**withFreshToken + session-expired pattern (preview/route.ts:98-127):** Reuse verbatim for the access-check call.

**Duplicate check pattern (D-07 uses existing index per Project.ts:159):**
```typescript
const existing = await Project.findOne({
  'github_repos.owner': owner,
  'github_repos.name': name,
}).select('_id title').lean();
if (existing) {
  // include in 200 payload, not a separate status code (D-17)
  payload.already_linked_to_project_id = String(existing._id);
  payload.already_linked_project_title = existing.title;
}
```

**Suggestions query (D-12):**
```typescript
const distinctClassifications = await Project.distinct('classification', {
  classification: { $nin: [null, ''] },
});
payload.suggested_classifications = Array.from(new Set([
  'coding', 'outreach', ...distinctClassifications,
])).sort();
```

**No-audit pattern (CONTEXT: this is read-scope, no audit):** Same as existing preview route; no `recordAudit` call.

**Data flow:**
- Imports: github-app helpers, new libs, Project model
- Plan boundary: **16-02**

---

### 8. `code/src/app/api/projects/import/route.ts` (NEW — atomic create)

**Role:** Atomic create endpoint per D-18. Re-runs probe → if yml missing + still missing → `generateYml + commitAndPush` (TEAM_SYNC_BOT_AUTHOR) → create Project doc → emit `project_imported` AuditLog → 201. On yml-write failure after Project create, delete the Project doc + return 500.

**Closest analog:** `code/src/app/api/projects/[id]/github/link/route.ts` — same shape for creating/updating Project with `github_repos[]`, validating access, install-gating, and emitting AuditLog. Phase 16's variant CREATES a Project (not updates) and writes a yml-if-missing (not the multi-file scaffolding loop).

**Body-validation + access/install-gate pattern (link/route.ts:55-169):** Reuse the validation + auth + install-gate scaffolding; swap the multi-file scaffold loop for a single yml write.

**Project-create pattern (adapt link/route.ts:295-319 from `findByIdAndUpdate` to `Project.create`):**
```typescript
let createdProject;
try {
  createdProject = await Project.create({
    title: body.title,
    description: body.description ?? '',
    paths: body.paths ?? [],
    tags: body.tags ?? [],
    tracking_mode: body.tracking_mode ?? 'manual',
    classification: body.classification,
    github_repos: [{ owner, name, default_branch }],
    repo_url: `https://github.com/${owner}/${name}`,
    created_by: (user as { _id: mongoose.Types.ObjectId })._id,
    contributors: [(user as { _id: mongoose.Types.ObjectId })._id],
  });
} catch (err) {
  return NextResponse.json({ error: 'db_create_failed', detail: String(err) }, { status: 500 });
}
```

**yml-write ordering pattern (D-18 atomicity note):** Per CONTEXT D-18, Plan 16-02 finalizes ordering — current sketch is **Project create FIRST**, then yml write, with cleanup-on-yml-fail. Use Phase 12's `commitAndPush` from `code/src/lib/github/write.ts:164-217`:
```typescript
import { commitAndPush, TEAM_SYNC_BOT_AUTHOR } from '@/lib/github/write';
import { makeGitHubClient } from '@/lib/github/client';
import { generateYml } from '@/lib/github/generateYml';

if (importMeta.yml_was_missing) {
  try {
    const ymlContent = generateYml({
      classification: body.classification,
      detected_sections: importMeta.detected_sections,
    });
    // Note: commitAndPush in write.ts:164 currently expects a USER octokit
    // for CONTENT commits. Plan 16-02 decides whether to use bot identity
    // (installation octokit) or user identity — per D-09 the commit should be
    // signed via GHApp GPG with TEAM_SYNC_BOT_AUTHOR, so use the bot path.
    await commitAndPush({
      owner, name, path: '.team-sync.yml',
      content: ymlContent,
      message: 'chore: add .team-sync.yml via team-sync import',
      branch: default_branch,
      octokit: await getInstallationOctokit(),   // bot identity per D-18
      account: user as AccountDocument,
    });
  } catch (writeErr) {
    // Cleanup: delete the Project we just created
    await Project.deleteOne({ _id: createdProject._id });
    return NextResponse.json({ error: 'yml_write_failed', detail: String(writeErr) }, { status: 500 });
  }
}
```

**AuditLog pattern (link/route.ts:329-334):**
```typescript
await recordAudit({
  account_id: (user as { _id: mongoose.Types.ObjectId })._id,
  action: 'project_imported',   // NEW enum value added by Plan 16-01 per D-19
  repo: { owner, name },
  success: true,
});
```

**Data flow:**
- Imports: write.ts, github-app, audit, generateYml, Project model
- Plan boundary: **16-02**

---

### 9. `code/scripts/migrate-classification-rename.ts` (NEW)

**Role:** One-shot mongosh-equivalent migration per D-16. Runs `db.projects.updateMany({ repo_profile: { $exists: true } }, [{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }])` and parallel updateMany for AuditLog.

**Closest analog:** `code/scripts/inspect-v1-data.ts` (lines 1-26) for the dotenv bootstrap + connectDB convention; `code/scripts/sweep-v1-data.ts` for the dry-run/--execute flag pattern.

**Bootstrap pattern (inspect-v1-data.ts:1-26):**
```typescript
import 'dotenv/config';
import { config as dotenvConfig } from 'dotenv';
import path from 'path';

dotenvConfig({ path: path.resolve(process.cwd(), '.env.local') });

import mongoose from 'mongoose';
import { connectDB } from '../src/lib/db';
import Project from '../src/models/Project';
import AuditLog from '../src/models/AuditLog';

async function main() {
  const execute = process.argv.includes('--execute');
  await connectDB();
  console.log(`\n=== Phase 16 classification rename (mode: ${execute ? 'EXECUTE' : 'DRY RUN'}) ===\n`);
  // … updateMany aggregation pipeline
}
```

**Dry-run gate pattern (sweep-v1-data.ts:58-62):** Reuse — `npx tsx scripts/migrate-classification-rename.ts` defaults to dry-run; `--execute` actually mutates.

**Aggregation-pipeline updateMany pattern (D-16 CONTEXT verbatim — embed in `execute ? … : preview` branch):**
```typescript
if (execute) {
  const projResult = await Project.updateMany(
    { repo_profile: { $exists: true } },
    [{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }],
  );
  const auditResult = await AuditLog.updateMany(
    { repo_profile: { $exists: true } },   // verify AuditLog uses this field — D-16 footnote
    [{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }],
  );
  console.log(`Project: matched=${projResult.matchedCount}, modified=${projResult.modifiedCount}`);
  console.log(`AuditLog: matched=${auditResult.matchedCount}, modified=${auditResult.modifiedCount}`);
}
```

**Exit-code pattern (sweep-v1-data.ts:39):** `Exit codes: 0 success, 1 runtime error.`

**Data flow:**
- Imports: dotenv, mongoose, connectDB, Project, AuditLog
- Run order constraint: must run AFTER all code consumers updated (the 5 routes + 2 models per D-10). Document this in the script header.
- Plan boundary: **16-01**

---

### 10. `.planning/phases/16-import-from-github/16-VERIFICATION.md` (NEW)

**Role:** Operator UAT runbook covering D-NN scenarios (per CONTEXT specific-ideas Plan 16-05): yml-exists, yml-missing-auto-detect, yml-malformed-block, duplicate-block, App-not-installed-gate, free-form-classification.

**Closest analog:** `.planning/phases/12-repo-write-path-markdown-editor/12-VERIFICATION.md` — exact format: Pre-conditions block + Verdict table + per-scenario Setup/Action/Expected/Evidence-to-capture sections.

**Header + verdict-table pattern (12-VERIFICATION.md:1-79):** Mirror — `**Status:** PENDING — awaiting human verifier` + `**Plan reference:** [16-05-PLAN.md]` + Pre-conditions list + numbered verdict table with PASS/FAIL/Notes columns.

**Per-scenario format (12-VERIFICATION.md:84-135):**
```markdown
### Scenario N — <name>

**Covers:** D-NN, D-NN

**Setup:** <preconditions specific to this scenario>

**Action:** <step-by-step user flow>

**Expected:** <observable outcomes>

**Evidence to capture:** <screenshots, mongo queries, GitHub URLs>
```

**Scenarios to write (6 per CONTEXT 16-05 sketch):**
1. yml-exists valid → import respects yml's classification + sections verbatim (D-06)
2. yml-missing → auto-detect runs + generated yml committed on Create (D-09 + D-09a)
3. yml-malformed → inline error blocks import (D-08)
4. duplicate repo → banner + "Open existing →" replaces primary action (D-07)
5. App-not-installed → install-gate copy + deep-link + retry probe (D-03)
6. free-form classification → user types "coding-app" → flows to yml + Project doc (D-12)

**Data flow:**
- Plan boundary: **16-05**
- `autonomous: false` — operator gate after merge

---

## Files to modify

### 11. `code/src/models/Project.ts` (MODIFY — field rename)

**Lines to change:**

- **Line 40 (interface):** `repo_profile: 'coding' | 'outreach' | null;` → `classification: string | null;`
- **Lines 127-136 (schema):** Replace the `repo_profile` SchemaTypeOptions block with:
  ```typescript
  // D-10: free-form classification tag. Enum constraint dropped relative to Phase 10
  // (`repo_profile`) — v2 projects can declare any classification via the import flow.
  classification: { type: String, required: false, default: null },
  ```
- **Lines 158-159:** Index `{ 'github_repos.owner': 1, 'github_repos.name': 1 }` (D-07 dup check) — leave as-is.
- **Lines 166-170:** pre('save') length-0-or-1 hook — leave as-is.

**Closest analog:** This file is its own analog — the schema rename pattern mirrors how AuditLog progressively gains optional fields per phase (see AuditLog.ts:54-81 enum extensions).

**Plan boundary:** **16-01**

---

### 12. `code/src/lib/github/team-sync-yml.ts` (MODIFY — schema_version 2 + transition layer)

**Lines to change:**

- **Lines 38-48 (TeamSyncYmlConfig interface):** Widen `schema_version` to `1 | 2`; rename/replace `profile` with `classification: string`.
- **Lines 56-67 (ParseError code union):** Append per D-10a:
  ```typescript
  | 'legacy_profile_field'           // WARN — schema_version 1 + profile present
  | 'mismatched_schema'              // ERROR — schema_version 1 + classification field
  | 'legacy_field_with_new_schema'   // ERROR — schema_version 2 + profile field
  | 'conflicting_fields';            // ERROR — schema_version 2 + both
  ```
- **Lines 79-85 (TOP_LEVEL_KEYS):** Add `'classification'` to the set; **keep** `'profile'` because D-10a accepts legacy yml.
- **Lines 147-179 (schema_version + profile validators):** Restructure into the D-10a decision tree (5 cases — see CONTEXT 16-CONTEXT.md:135-141 for the exact tree).
- **Lines 227-236 (config build):** Map `obj.profile` → `config.classification` when in legacy mode; use `obj.classification` directly otherwise.

**Closest analog:** This file is its own analog — preserve the "always return result, never throw" pattern (line 102 onward). Errors short-circuit `config: null`; warnings flow through.

**Plan boundary:** **16-01**

---

### 13. `code/src/lib/github/conventions.ts` (MODIFY — graceful fallback)

**Lines to change:**

- **Lines 175-190 (`buildSectionsFromProfile`):** Per D-14:
  ```typescript
  export function buildSectionsFromProfile(args: {
    classification: string;       // renamed parameter, type relaxed from ProfileId
    tree_entries: TreeEntry[];
  }): RenderedSection[] {
    const profile = PROFILES[args.classification];
    if (!profile) return [];      // D-14 graceful fallback — yml's sections: carries the load
    return profile.sections.map((spec) => { /* unchanged */ });
  }
  ```
- **Lines 96-100 (`detectDeviations`):** Same `profile` parameter → rename to `classification`; `const profile = PROFILES[args.classification]; if (!profile) return { profile: args.classification as ProfileId, deviations: [] };`

**Closest analog:** This file is its own analog. D-15 explicitly: `applyTeamSyncYmlOverrides` (line 214) needs **no change** — already handles `ignore:` correctly.

**Plan boundary:** **16-01**

---

### 14. `code/src/app/api/projects/[id]/repo/structure/route.ts` (MODIFY — consumer)

**Lines to change:**
- TS find-and-replace `repo_profile` → `classification` across the file.
- The error path at line ~22 (`500 — v2 project missing 'repo_profile'`) becomes `classification` — keep the data-integrity check but rename.
- Add emission of `legacy_yml_profile_warning` AuditLog when yml's transition layer surfaces a v1 schema yml (D-10a footnote).

**Closest analog:** This file is its own analog. The audit-emission pattern at line ~40+ (`recordAudit({action: 'team_sync_yml_invalid', ...})`) is the template for the new `legacy_yml_profile_warning` emission.

**Plan boundary:** **16-01**

---

### 15. `code/src/app/api/projects/[id]/github/link/route.ts` (MODIFY — TS field rename)

**Lines to change:**
- Line 9 import `PROFILES` — leave as-is (still needed for the migrate wizard).
- Line 67 body type: `profile?: string` — rename to `classification?: string` (kept as enum-restricted at the route level per D-11; the migrate wizard's UX is enum-bound).
- Lines 78-95 (validation): rename param + error code; keep enum check `classification !== 'coding' && classification !== 'outreach'` per D-11.
- Lines 296-305 (`findByIdAndUpdate`): `repo_profile: profile` → `classification: classification`.

**Plan boundary:** **16-01**

---

### 16. `code/src/app/api/projects/[id]/github/preview/route.ts` (MODIFY — TS field rename)

**Lines to change:**
- Lines 63, 71, 78-83: `profile` → `classification` parameter rename; enum check unchanged (migrate wizard still enum-bound per D-11).
- Lines 174-188: `PROFILES[profile].files` → `PROFILES[classification].files`.

**Plan boundary:** **16-01**

---

### 17. `code/src/components/MigrateRepoWizard.tsx` (MODIFY — TS field rename only)

**Lines to change:**
- Line 21: comment "Pick profile" — leave as-is (UI label unchanged per D-11).
- Line 76: `pickerChoice?: PickerChoice` — unchanged.
- Lines 179, 199, 259, 271, 351, 356, 750, 762: `profile` → `classification` for the radio-state variable + payload field sent to `/github/link`.
- D-11 explicit: keep the radio-card UI bound to `['coding', 'outreach']` — DO NOT widen the wizard's UX.

**Closest analog:** This file is its own analog — UX preserved verbatim; field rename only.

**Plan boundary:** **16-01**

---

### 18. `code/src/components/ProjectForm.tsx` (MODIFY — second import button + import-meta routing)

**Lines to change:**

- **Around line 566 (existing "Import from Markdown" button):** Add sibling `📥 Import from GitHub` button per D-21:
  ```tsx
  <button type="button"
    onClick={() => setShowImportFromGitHub(true)}
    className="self-start text-xs text-[#A39C8F] border border-[#2E2E2E] px-3 py-1.5 hover:text-[#EFECE7] hover:border-[#EFECE7] uppercase tracking-widest transition-colors">
    📥 Import from GitHub
  </button>
  ```
- **New state (near line 200-240):** `const [showImportFromGitHub, setShowImportFromGitHub] = useState(false);` + `const [importMeta, setImportMeta] = useState<ImportMeta | null>(null);`
- **`applyParsedFields` (lines 228-247):** Extend to handle new fields per D-05 (D-21 says works as-is for the auto-fill payload — but add `classification` and `_import_meta` flow):
  ```typescript
  function applyParsedFields(parsed: ParsedFields & { classification?: string }): void {
    setTitle(parsed.title);
    setDescription(parsed.description);
    // … existing setters
    if (parsed.classification) setClassification(parsed.classification);
  }
  ```
- **Submit handler (lines 450-540):** Branch on `importMeta != null` → POST to `/api/projects/import` with `{ ...formFields, _import_meta }`; else use existing create endpoint.
- **Mount `<ImportFromGitHubModal />`** below the form when `showImportFromGitHub === true`, passing `onImport={(parsed, meta) => { applyParsedFields(parsed); setImportMeta(meta); setShowImportFromGitHub(false); }}`.

**Closest analog:** ProjectForm.tsx is its own analog — the existing markdown-import flow (lines 249-285) is the exact pattern to mirror for the GitHub-import flow (modal → applyParsedFields → form). The dirty-state + ConfirmDialog wiring at line ~265 (`initiateImport`) is reusable.

**Plan boundary:** **16-04**

---

### 19. `code/src/models/AuditLog.ts` (MODIFY — enum extension + optional field)

**Lines to change:**

- **Line 81 (`AuditLogAction` type union):** Append per D-19:
  ```typescript
  // --- Phase 16 additions (Plan 16-01 per D-19) ---
  | 'project_imported'              // /api/projects/import success
  | 'legacy_yml_profile_warning';   // /structure consumed v1-schema yml + legacy profile: field
  ```
- **Line 128 (`AUDIT_LOG_ACTIONS` array):** Append matching string entries — Phase 12-style append-only extension.
- **Optional field:** No new fields needed; the `repo` + `commit_message` + existing fields cover both new actions.
- **Field rename audit:** If the AuditLog actually has a `repo_profile` field in any existing doc, the D-16 migration script renames it to `classification`. The schema declaration in AuditLog.ts does NOT currently have such a field (per the file we read), so the schema doesn't need a rename — only the data-side migration.

**Closest analog:** This file is its own analog — Phase 11/12/14/15 all show the append-only enum-widening pattern (lines 54-81 + 100-128).

**Plan boundary:** **16-01**

---

## Shared patterns

### A. withFreshToken wrapper for user OAuth calls

**Source:** `code/src/lib/github-app.ts:380-388` + usage at `[id]/github/preview/route.ts:104-127` and `[id]/github/link/route.ts:131-154`.

**Apply to:** Both new routes (`/api/github/import/preview`, `/api/projects/import`). Wrap any `checkRepoAccess` call in `withFreshToken(user, async (accessToken) => …)`. On refresh-failure, return `{ error: 'session_expired' }` 401. Match the inline comment "session_expired" — exact code path used elsewhere.

### B. Octokit installation auth for App-keyed reads/writes

**Source:** `code/src/lib/github-app.ts:417-449`, `code/src/lib/github/write.ts:164-217`.

**Apply to:** `getRepoMetadata`, `detectSections` (tree fetch via `git/trees`), yml-write via `commitAndPush`. **Do NOT wrap installation calls in withFreshToken** — installation tokens are minted fresh per request from the App private key, not user-rotated. The `[id]/github/preview/route.ts` comment at lines 14-22 documents this distinction.

### C. Bot identity for App-signed commits

**Source:** `code/src/lib/github/write.ts:56-60` (`TEAM_SYNC_BOT_AUTHOR`).

**Apply to:** Phase 16's yml-write-on-import (D-09 + D-18). Commit message verbatim: `chore: add .team-sync.yml via team-sync import`. Author = TEAM_SYNC_BOT_AUTHOR. The Phase 10 wizard uses a similar bot identity in `putRepoFileContents` (`github-app.ts:540-541`) — the message format and bot name match.

### D. AuditLog emission — never wrap in try/catch

**Source:** `[id]/github/link/route.ts:256-265, 277-287, 328-334` — `recordAudit({...})` is called bare; `recordAudit` internally swallows DB errors per D-NEW-7.

**Apply to:** Both new routes (Plan 16-02). On success → `project_imported`. On `/structure` reading v1-schema yml → `legacy_yml_profile_warning`.

### E. ProjectForm dark-theme color tokens

**Source:** `MigrateRepoWizard.tsx:415-416` + throughout the file.

**Apply to:** `ImportFromGitHubModal.tsx`, `ClassificationPicker.tsx`. Tokens: `#121212` (bg), `#232323` (panel), `#2E2E2E` (border), `#EFECE7` (fg), `#A39C8F` (muted), `#7a3a3a` / `#3a1a1a` (error border/bg). All new UI mirrors these — no color choice freedom.

### F. install-gate copy + deep-link

**Source:** `MigrateRepoWizard.tsx:613-633`.

**Apply to:** ImportFromGitHubModal's State 2 (D-20 install-gate state). Same `https://github.com/apps/teamsync-app/installations/new` URL; same `target="_blank" rel="noopener noreferrer"` attributes; same `<code>{owner}</code>` interpolation.

### G. Modal dirty-state guard

**Source:** `MigrateRepoWizard.tsx:224-244` (isDirty derivation + Escape handler + handleCloseAttempt + DiscardConfirmDialog at line 818).

**Apply to:** `ImportFromGitHubModal.tsx`. From state 2 onward, Escape + backdrop click prompt discard; State 1 (URL entry) treats non-empty URL as dirty per the MigrateRepoWizard line 224 precedent.

### H. Body-scroll lock on modal open

**Source:** `MigrateRepoWizard.tsx:211-218`.

**Apply to:** `ImportFromGitHubModal.tsx`. Reuse the `document.body.style.overflow = 'hidden'` / `'previousOverflow'` pattern verbatim.

### I. Migration script bootstrap (dotenv + connectDB + dry-run gate)

**Source:** `code/scripts/inspect-v1-data.ts:1-26` + `code/scripts/sweep-v1-data.ts:42-62`.

**Apply to:** `code/scripts/migrate-classification-rename.ts`. Dry-run by default; `--execute` to actually mutate; log matched/modified counts; close mongoose connection on exit; exit codes 0/1.

---

## No analog found

| File | Why no exact analog | Planner guidance |
|------|---------------------|------------------|
| `lib/github/detectSections.ts` | NEW lib — no existing module performs folder-name-heuristic classification | Use `conventions.ts` (pure-classifier shape + module-header convention) as the structural template. D-09 + D-09a give the exact decision tree to implement. |
| `lib/github/generateYml.ts` | NEW lib — no existing module emits yml; only the parser exists | Use `team-sync-yml.ts` (the parser) as the structural inverse — same `yaml` v2.x lib, same type. D-09 gives the exact shape verbatim. |
| 6-state-machine modal (vs 4-step wizard) | MigrateRepoWizard is closest but uses linear-step navigation; Phase 16 uses branching states (yml-exists vs yml-missing vs malformed vs already-linked). | Single `step` discriminated-union state (`'url' \| 'install-gate' \| 'review' \| 'yml-malformed' \| 'already-linked'`); transitions driven by probe-response shape (D-17 status codes). |
| Phase-16 endpoint URL pattern (`/api/github/import/preview` instead of `/api/projects/{id}/...`) | This is the first route that's URL-keyed rather than project-id-keyed. | The implementation pattern (withAuth + JSON body + token-fetch) is identical; only the path differs. No new pattern needed — just no project-id path param. |

---

## Metadata

**Analog search scope:**
- `code/src/components/` (UI patterns: TagCombobox, MigrateRepoWizard, ProjectForm)
- `code/src/lib/github/` (lib gate: client, write, conventions, team-sync-yml)
- `code/src/lib/github-app.ts` (Octokit factory + helpers: checkRepoAccess, checkAppInstalledOnRepo, getRepoFileContent, putRepoFileContents, withFreshToken)
- `code/src/app/api/projects/[id]/github/preview/route.ts` + `link/route.ts` (route pattern)
- `code/src/app/api/projects/[id]/repo/structure/route.ts` (yml-error audit emission)
- `code/src/models/Project.ts` + `AuditLog.ts` (schema + enum extension patterns)
- `code/scripts/inspect-v1-data.ts` + `sweep-v1-data.ts` (migration script convention)
- `.planning/phases/12-repo-write-path-markdown-editor/12-VERIFICATION.md` (UAT runbook format)
- `.planning/phases/12-repo-write-path-markdown-editor/12-PATTERNS.md` (PATTERNS.md format reference)

**Files scanned:** ~15 source files, 2 planning artifacts.

**Files with strong analogs:** 11 / 16 (TagCombobox → ClassificationPicker; MigrateRepoWizard → ImportFromGitHubModal; `[id]/github/preview` → `/api/github/import/preview`; `[id]/github/link` → `/api/projects/import`; `inspect-v1-data.ts` → `migrate-classification-rename.ts`; conventions.ts → detectSections.ts structural template; team-sync-yml.ts → generateYml.ts inverse; ProjectForm.tsx self-analog; AuditLog enum extension self-analog; Project.ts self-analog; 12-VERIFICATION.md → 16-VERIFICATION.md).

**Files with no strong analog:** 0 — all 5 "no analog" cases above are partial-analog cases (close-but-different), not zero-analog cases.

**Pattern extraction date:** 2026-05-25
