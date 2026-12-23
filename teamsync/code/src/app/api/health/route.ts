import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import SystemConfig from '@/models/SystemConfig';
import AuditLog from '@/models/AuditLog';
import { recordAudit } from '@/lib/audit';
import { getAppVersion } from '@/lib/version';
import { isDemoMode } from '@/lib/demo';

/**
 * Phase 15 Plan 15-04 T04-1 — full /api/health overhaul (D-12). Closes the
 * v2.1 todo `2026-05-21-v21-health-endpoint-db-aware.md` (superseded).
 *
 * **Status semantics:**
 *   - 200 `{ok: true}` — DB connected AND bootstrap not in failed state
 *   - 503 `{ok: false, error: 'db_disconnected'}` — mongoose.connection.readyState !== 1
 *   - 503 `{ok: false, error: 'bootstrap_failed', detail: ...}` — SystemConfig.bootstrap_failed present
 *   - 503 `{ok: false, error: 'db_connect_failed'}` — connectDB() threw
 *
 * Probe cadence (Phase 13 D-13): App Runner probes every 10s. To avoid AuditLog
 * noise, health_check_failed audits are debounced to ONE per 60s. The most
 * recent `health_check_failed` row's timestamp is checked before emitting a new
 * one. Probe failures still hit the body — the audit is a sampled
 * forensic record, not a real-time event log.
 *
 * **Unauthenticated** (App Runner LB probes don't carry JWT cookies). v1 was
 * also unauthenticated; preserved.
 *
 * **The demo copy** (DEMO_MODE) reports only whether its own database
 * connection opens: it runs no bootstrap (lib/bootstrap-runner.ts), never opens
 * the default connection (lib/demo-db.ts), and writes no audit rows.
 */

const SYSTEM_ACTOR_ID = new mongoose.Types.ObjectId('000000000000000000000000');
const AUDIT_DEBOUNCE_MS = 60_000;

type HealthReason = 'db_disconnected' | 'db_connect_failed' | 'bootstrap_failed';

async function maybeAuditFailure(reason: HealthReason, detail?: unknown): Promise<void> {
  try {
    // Debounce: skip emit if last health_check_failed is < AUDIT_DEBOUNCE_MS ago.
    const recent = await AuditLog.findOne({ action: 'health_check_failed' })
      .sort({ timestamp: -1 })
      .lean<{ timestamp: Date }>();
    if (recent && Date.now() - recent.timestamp.getTime() < AUDIT_DEBOUNCE_MS) {
      return;
    }
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: 'health_check_failed',
      success: false,
      health_check_reason: reason,
      error_message: detail ? String(detail) : undefined,
    });
  } catch {
    // Audit failure must never block the health response.
  }
}

export async function GET(): Promise<NextResponse> {
  if (isDemoMode()) {
    try {
      await connectDB();
      return NextResponse.json({ ok: true, version: getAppVersion() });
    } catch {
      return NextResponse.json({ ok: false, error: 'db_connect_failed' }, { status: 503 });
    }
  }
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      await maybeAuditFailure('db_disconnected');
      return NextResponse.json({ ok: false, error: 'db_disconnected' }, { status: 503 });
    }
    const cfg = await SystemConfig.findOne({ key: 'bootstrap' }).lean<{
      bootstrap_failed?: { at: Date; error_message: string };
    }>();
    if (cfg?.bootstrap_failed) {
      await maybeAuditFailure('bootstrap_failed', cfg.bootstrap_failed.error_message);
      // This route is public (load-balancer probes carry no session), so it says
      // when bootstrap failed but not why: the message stays in the audit log
      // and SystemConfig for the host (/api/admin/rebootstrap).
      return NextResponse.json(
        { ok: false, error: 'bootstrap_failed', detail: { at: cfg.bootstrap_failed.at } },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: true, version: getAppVersion() });
  } catch (err) {
    await maybeAuditFailure('db_connect_failed', err);
    return NextResponse.json({ ok: false, error: 'db_connect_failed' }, { status: 503 });
  }
}
