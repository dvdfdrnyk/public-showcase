import { NextResponse } from 'next/server';
import { isDemoMode } from '@/lib/demo';
import { DemoAccessError, DemoAdminUnavailableError, demoAdminConfigured } from '@/lib/demo-admin';
import { DemoCodeTakenError, DemoSlotsFullError } from '@/lib/demo-codes';
import { recordAudit } from '@/lib/audit';
import type { AuditAction } from '@/models/AuditLog';

/**
 * Settings → Demo access (spec step 4): host only, in the real copy only.
 * The demo copy has no such section (404), a member gets 403, and a server
 * without the demo cluster's address or both code keys answers 503
 * `not_configured` (the section stays hidden).
 */
export function demoAccessGuard(user: { role: string }): NextResponse | null {
  if (isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (user.role !== 'host') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (!demoAdminConfigured()) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  return null;
}

const STATUS: Record<DemoAccessError['reason'], number> = {
  not_found: 404,
  busy: 409,
  no_archive: 409,
  invalid_code: 400,
  invalid_label: 400,
  too_large: 413,
};

/** The answer for a Settings action that couldn't be done; anything else is rethrown. */
export function demoAccessFailure(err: unknown): NextResponse {
  if (err instanceof DemoSlotsFullError) return NextResponse.json({ error: 'slots_full' }, { status: 409 });
  if (err instanceof DemoCodeTakenError) return NextResponse.json({ error: 'code_taken' }, { status: 409 });
  if (err instanceof DemoAccessError) return NextResponse.json({ error: err.reason }, { status: STATUS[err.reason] });
  if (err instanceof DemoAdminUnavailableError) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  throw err;
}

/** The request's JSON body, or an empty object. */
export async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * An audit row for a Demo access action in the real copy's audit log: who did
 * what to which code, by its internal id only (codes never appear in logs, and
 * the label stays in demo_control).
 */
export async function auditDemoAccess(
  user: { _id: unknown },
  action: Extract<AuditAction, `demo_code_${string}`>,
  codeId: string,
): Promise<void> {
  await recordAudit({ account_id: String(user._id), action, target_path: `demo-code/${codeId}`, success: true });
}
