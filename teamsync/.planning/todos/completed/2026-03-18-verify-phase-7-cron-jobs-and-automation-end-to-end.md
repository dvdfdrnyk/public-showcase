---
created: 2026-03-18T10:43:06.920Z
title: Verify Phase 7 cron jobs and automation end-to-end
area: general
resolves_phase: 15
files:
  - code/src/jobs/auto-detect.ts
  - code/src/jobs/digest.ts
  - code/src/jobs/reset-today-status.ts
  - code/src/jobs/scheduler.ts
  - code/server.ts
  - code/src/app/digest/page.tsx
  - code/src/app/api/digest/route.ts
  - code/src/app/api/updates/[threadId]/regenerate-synopsis/route.ts
  - code/src/components/ThreadCard.tsx
---

## Problem

Phase 7 (cron jobs and automation) was fully implemented and passed 49 automated tests. Plan 07-09 reached the human-verify checkpoint after Task 1 (automated test suite) passed. Task 2 requires manual server start and visual verification of all Phase 7 features before the phase can be signed off and the verifier run.

Run `/gsd:verify-work 7` to perform structured UAT, or follow the steps below manually.

## Solution

**Step 1 — Start the server:**
```bash
cd "<repo>/code"
npm run dev
```
Expected in console: `Server ready on http://localhost:3000` followed by `[scheduler] Jobs registered — auto-detect: 0 23 * * *, digest: 0 9 * * *, reset: 0 0 0 * * *`

**Step 2 — Trigger auto-detect manually** (separate terminal):
```bash
cd "<repo>/code"
npx tsx -e "
import { runAutoDetect } from './src/jobs/auto-detect';
runAutoDetect().then(() => { console.log('done'); process.exit(0); }).catch(console.error);
"
```
Expected: `[auto-detect] Scanning X auto/hybrid projects` logs.

**Step 3 — Check /digest page:**
Open http://localhost:3000/digest
Expected: Page loads with "Morning Digest" heading, "Next run: 09:00", and either thread content or "No activity across your followed projects yesterday."

**Step 4 — Check retry synopsis button:**
Navigate to any auto-generated thread where `synopsis_fallback: true`.
Expected: "Retry synopsis generation" button appears below the synopsis.
(You may need to manually set `synopsis_fallback: true` on a thread document in MongoDB to test this.)

**Step 5 — Check /digest API:**
```bash
curl -s -H "Cookie: token=<YOUR_TOKEN>" "http://localhost:3000/api/digest"
```
Expected: JSON with `date`, `nextRunTime`, `lastRanAt`, `projects` fields.

Once all checks pass, type "approved" to complete 07-09 and run the phase verifier, or use `/gsd:verify-work 7` for structured UAT.
