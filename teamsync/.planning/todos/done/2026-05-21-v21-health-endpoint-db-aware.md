---
resolution_commit: 4f5991d
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-21
title: Make /api/health DB-aware (return 503 when MongoDB disconnected)
area: api
priority: medium
status: superseded — closes early during Phase 15 execute (D-12 ships full overhaul)
target_milestone: v2.1 (will close before)
discrepancy_source: Phase 13 CONTEXT.md D-13 vs actual code
closes_in_phase: 15
closes_via_decision: Phase 15 D-12
files:
  - code/src/app/api/health/route.ts
---

**UPDATE 2026-05-21 (Phase 15 discussion):** Phase 15 D-12 supersedes this v2.1 deferral. Phase 15 ships the full health-check overhaul (bootstrap-failed + DB-aware) as a same-file ~+10 LOC extension to the bootstrap-failure handling work. **Phase 15 execute will mark this todo COMPLETE** and move to `todos/resolved/` (or archive per current GSD convention).

Original v2.1 deferral content preserved below for context.

---


## Problem

Phase 13 CONTEXT.md D-13 describes the App Runner health-check probe semantics as: "returns 200 with `{ ok: true }` when DB connection is live; returns 503 if Mongoose is disconnected."

Actual implementation at `code/src/app/api/health/route.ts` returns **200 always** — no DB connectivity check. This was flagged by the Phase 13 background plan-agent during its research pass.

## Why deferred to v2.1

Phase 13 plan-agent's analysis (acceptable for v2.0 ship):
> App Runner's auto-rollback on probe failures handles the DB-disconnect case via request-traffic failures: if Mongoose is disconnected, actual `withAuth`-protected requests fail with 500/503, App Runner's instance-restart-on-error logic kicks in, the new instance reconnects.

So v2.0 ships with the existing 200-always health check. The DB-aware behavior described in CONTEXT.md is an optimization (faster App Runner rollback signal than waiting for traffic failures), not a correctness gap.

## v2.1 Solution

Update `code/src/app/api/health/route.ts` to:

```ts
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';

export async function GET() {
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return NextResponse.json({ ok: false, error: 'db_disconnected' }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: 'db_connect_failed' }, { status: 503 });
  }
}
```

## Verification

After change ships:
1. Disconnect MongoDB temporarily (or test against a known-bad URI)
2. Curl `/api/health` → confirm 503 response
3. Reconnect → confirm 200 response
4. Watch App Runner's health-check log in CloudWatch for the corresponding probe failure entries

## Scope

Single file change; ~15 LOC. Suitable as a polish item alongside any v2.1 release.
