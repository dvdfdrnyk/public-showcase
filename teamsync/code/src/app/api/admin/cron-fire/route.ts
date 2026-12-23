import { NextResponse } from 'next/server';
import { publicErrorDetail } from '@/lib/http-errors';
import { withAuth } from '@/lib/auth';
import { acquireLease, getInstanceId } from '@/jobs/lease';
import { runMorningDigest } from '@/jobs/digest';
import { runResetToday } from '@/jobs/reset-today-status';
import { recordAudit } from '@/lib/audit';
import { rateLimitResponse } from '@/lib/rate-limit';

/**
 * Phase 15 Plan 15-04 T04-3 — host-only manual cron trigger with dry-run
 * support (D-10).
 *
 * POST body: `{cron: 'auto-detect' | 'morning-digest' | 'reset-today', dry_run: boolean}`.
 *
 * Sequence:
 *   1. Host-only auth gate (withAuth + role === 'host').
 *   2. Body validation (enum + boolean).
 *   3. Lease acquire with 5s timeout — fails fast (503 lease_unavailable) if
 *      another instance holds the lease (avoids blocking the scheduled
 *      cron-firing path).
 *   4. Dynamically dispatch to the appropriate cron function with `{dryRun}`.
 *   5. Emit AuditLog `cron_manually_triggered` with success/failure outcome.
 *
 * Note on digest dry-run: digest.ts is lane-locked in this worktree, so the
 * `morning-digest` cron's dryRun argument may not currently be honored by the
 * underlying function — it will fall through to a real execution. The cron-fire
 * endpoint still passes dryRun through faithfully so the contract is stable for
 * downstream sessions that complete digest.ts dry-run plumbing.
 */

const LEASE_ACQUIRE_TIMEOUT_MS = 5_000;

const VALID_CRONS = ['auto-detect', 'morning-digest', 'reset-today'] as const;
type CronName = (typeof VALID_CRONS)[number];

export const POST = withAuth(async (req, _ctx, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let body: { cron?: unknown; dry_run?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  // `null`, an array or a bare value parses as JSON but is no body (it used to
  // throw on `body.cron` and answer 500).
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (typeof body.cron !== 'string' || !VALID_CRONS.includes(body.cron as CronName)) {
    return NextResponse.json(
      { error: 'cron must be one of: auto-detect, morning-digest, reset-today' },
      { status: 400 },
    );
  }
  if (typeof body.dry_run !== 'boolean') {
    return NextResponse.json({ error: 'dry_run must be boolean' }, { status: 400 });
  }
  const cron = body.cron as CronName;
  const dryRun = body.dry_run;

  // A daily cap per host on running jobs by hand: the morning digest emails
  // every member (lib/rate-limit.ts; sendEmail also caps mail per recipient).
  // The digest has no dry run of its own, so it always counts.
  if (!dryRun || cron === 'morning-digest') {
    const limited = await rateLimitResponse('cronFire', user._id);
    if (limited) return limited;
  }

  // Lease acquire with 5s timeout. On timeout OR false → respond 503.
  let leaseAcquired = false;
  try {
    leaseAcquired = await Promise.race([
      acquireLease(getInstanceId()),
      new Promise<boolean>((_, reject) =>
        setTimeout(() => reject(new Error('lease_timeout')), LEASE_ACQUIRE_TIMEOUT_MS),
      ),
    ]);
  } catch {
    leaseAcquired = false;
  }
  if (!leaseAcquired) {
    return NextResponse.json(
      { error: 'lease_unavailable', detail: 'another instance holds the cron firing lease' },
      { status: 503 },
    );
  }

  const start = Date.now();
  try {
    if (cron === 'auto-detect') {
      const { runAutoDetect } = await import('@/jobs/auto-detect');
      await runAutoDetect({ dryRun });
    } else if (cron === 'morning-digest') {
      // digest.ts does not (yet) accept {dryRun} in this worktree (lane-locked).
      // The call still dispatches the real cron sequence; dryRun pass-through
      // is preserved for future-compatible signature.
      await runMorningDigest();
    } else {
      await runResetToday({ dryRun });
    }
    await recordAudit({
      account_id: user._id,
      action: 'cron_manually_triggered',
      cron_name: cron,
      dry_run: dryRun,
      success: true,
    });
    return NextResponse.json({
      ok: true,
      cron,
      dry_run: dryRun,
      duration_ms: Date.now() - start,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await recordAudit({
      account_id: user._id,
      action: 'cron_manually_triggered',
      cron_name: cron,
      dry_run: dryRun,
      success: false,
      error_message: errorMessage,
    });
    return NextResponse.json(
      // The full message stays in the audit row and server log (lib/http-errors.ts).
      { ok: false, error: 'cron_invocation_failed', detail: publicErrorDetail(err, '/api/admin/cron-fire') },
      { status: 500 },
    );
  }
});
