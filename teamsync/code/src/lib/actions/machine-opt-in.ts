'use server';

import { Account } from '@/models';
import { connectDB } from '@/lib/db';
import { getAuthedUser } from '@/lib/auth';
import { isDemoMode, type DemoActionKey } from '@/lib/demo';
import { logDemoAction } from '@/lib/demo-actions';
import { getRequestContext } from '@/lib/request-context';

/**
 * Phase 21 (SR-10) Server Action: self-only setter for the
 * `machine_access_opt_in` consent flag — a second authorization axis gating
 * whether THIS account's `email` + `github_login` may ever be returned to a
 * machine (MCP) credential (see `machine-projection.ts`, plan 21-03).
 *
 * Mirrors `view-preference.ts` exactly: lives in a dedicated `'use server'`
 * module (not colocated with a server-only data lib) so a Client Component
 * (the settings page) can import it directly.
 *
 * The subject is derived from the session (`getAuthedUser()`) — NEVER from a
 * client-supplied account id. This function takes no id parameter, so it is
 * structurally impossible for a caller to flip another account's flag: the
 * update is always keyed `{ _id: user._id }`. Do NOT add an id/target
 * parameter here — that would recreate the exact permissive-PATCH shape
 * (`/api/accounts/[id]` PATCH) the phase's RESEARCH explicitly calls out as
 * the pitfall to avoid (Pitfall 4).
 *
 * An unauthenticated call is a no-op — a failed persist must never surface an
 * error to a settings toggle (same best-effort contract as setViewPreference).
 */
export async function setMachineAccessOptIn(optIn: boolean): Promise<{ blocked: DemoActionKey } | void> {
  // Demo copy: the machine API is off, so the toggle is on the blocked list:
  // nothing is saved, and the caller reverts it with the blocked-action toast.
  if (isDemoMode()) {
    const codeId = getRequestContext()?.demoCodeId;
    if (codeId) await logDemoAction({ codeId, method: 'ACTION', pattern: 'setMachineAccessOptIn', outcome: 'blocked' });
    return { blocked: 'machine' };
  }
  const user = await getAuthedUser();
  if (!user) return;
  // A consent flag: only a real boolean counts (the string "false" used to opt in).
  if (typeof optIn !== 'boolean') return;
  await connectDB();
  await Account.updateOne({ _id: user._id }, { $set: { machine_access_opt_in: optIn } });
}
