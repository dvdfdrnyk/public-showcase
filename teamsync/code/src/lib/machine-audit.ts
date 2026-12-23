import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import RequestLog from '@/models/RequestLog';
import { isIP } from 'net';
import { trustedProxyHops } from '@/lib/client-address';
import { TEXT } from '@/lib/limits';

/**
 * Machine-call audit logger (SR-12).
 *
 * The audit trail is the ONLY human-independent oversight control for a
 * non-human identity (spec §3.5) — so a machine-call log write must never be
 * silently discarded on failure. This module deliberately mirrors
 * `lib/audit.ts`'s `recordAudit` never-throws-but-surfaces-failure pattern
 * (a `dual_write_failed` structured console.log escape hatch) instead of
 * copying auth.ts's human-path fire-and-forget bare empty-catch discard
 * pattern, which drops rows under load with no trace.
 *
 * `logMachineCall` NEVER throws into its caller — a logging failure must not
 * itself turn into a 500 for the underlying request — but a failure IS always
 * surfaced via the structured log line so CloudWatch metric filters can alarm
 * on it, rather than vanishing.
 */

export interface LogMachineCallCredential {
  _id: string | mongoose.Types.ObjectId;
}

export interface LogMachineCallCaller {
  _id: string | mongoose.Types.ObjectId;
}

export interface LogMachineCallInput {
  req: NextRequest;
  credential: LogMachineCallCredential;
  caller: LogMachineCallCaller;
  response: NextResponse;
  startedAt: number;
}

/**
 * Extracts the caller's IP from `x-forwarded-for`. App Runner terminates at
 * an ALB, so a socket/`req.ip`-style address would record the load balancer,
 * not the caller — defeating the point of separating a leaked credential's
 * use from legitimate use.
 *
 * Behind TRUST_PROXY trusted proxies the entry the nearest one added is used
 * (as lib/client-address.ts counts clients), which the caller can't choose;
 * otherwise the first hop. Either way only a real address is kept (node
 * `isIP`, at most TEXT.ipAddress characters, port and brackets dropped):
 * whatever else the header holds is never stored.
 */
export function clientIpFromRequest(req: NextRequest): string | undefined {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (!forwardedFor) return undefined;
  const entries = forwardedFor.split(',').map((e) => e.trim()).filter(Boolean);
  if (entries.length === 0) return undefined;
  const hops = trustedProxyHops();
  const entry = hops > 0 ? entries[Math.max(0, entries.length - hops)] : entries[0];
  return validAddress(entry);
}

/** `raw` as a bare IPv4 or IPv6 address (port, brackets and zone dropped), or undefined. */
function validAddress(raw: string | undefined): string | undefined {
  if (!raw || raw.length > TEXT.ipAddress + 8) return undefined; // room for brackets and a port
  let value = raw;
  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(value);
  if (bracketed) value = bracketed[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/.test(value)) value = value.slice(0, value.lastIndexOf(':'));
  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  return isIP(value) !== 0 && value.length <= TEXT.ipAddress ? value : undefined;
}

/**
 * Awaits the machine-call RequestLog write and, on failure, emits a
 * structured `dual_write_failed` log line — mirroring `recordAudit` — instead
 * of a bare empty-catch silent discard. Never throws.
 */
export async function logMachineCall(input: LogMachineCallInput): Promise<void> {
  const { req, credential, caller, response, startedAt } = input;

  let route = req.url;
  try {
    route = new URL(req.url).pathname;
  } catch {
    // Malformed URL — fall back to the raw req.url string above; logging
    // must never throw regardless of URL parse failures.
  }
  // The path as called (which project a credential read is the point of this
  // log), but never longer than TEXT.logRoute: a path can carry up to Node's
  // 16 KB header limit, and the row is kept 90 days.
  route = route.slice(0, TEXT.logRoute);

  const doc = {
    auth_method: 'machine' as const,
    acting_credential_id: String(credential._id),
    on_behalf_of: caller._id,
    source_ip: clientIpFromRequest(req),
    route,
    method: req.method,
    timestamp: new Date(),
    duration_ms: Date.now() - startedAt,
    outcome: response.status < 400 ? 'success' : 'error',
  };

  try {
    await connectDB();
    await RequestLog.create(doc);
  } catch (err) {
    // DB write failed — surface it, do NOT silently discard (SR-12/T-08).
    try {
      console.log(
        JSON.stringify({
          tag: 'requestlog',
          ...doc,
          dual_write_failed: true,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } catch {
      // Even structured logging failed — last resort, caller still proceeds.
    }
  }
}
