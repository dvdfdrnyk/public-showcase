'use server';

import { Account } from '@/models';
import { connectDB } from '@/lib/db';
import { getAuthedUser } from '@/lib/auth';
import { isDemoMode } from '@/lib/demo';
import { logDemoAction } from '@/lib/demo-actions';
import { getRequestContext } from '@/lib/request-context';
import type { ViewPreference } from '@/lib/accounts';

/**
 * E-02 Server Action: persist the signed-in user's projects-list view preference
 * (grid/table/list) to their Account document. Called (fire-and-forget) from
 * ProjectsPageClient alongside the cookie write; the cookie is the fast
 * first-paint hint, the DB value is the durable source of truth that survives a
 * cleared cookie, a different device, and the client Router Cache on
 * nav-away-and-back.
 *
 * Lives in a dedicated `'use server'` module (file-level directive) — NOT
 * colocated with the server-only data lib (lib/accounts.ts) — because a Client
 * Component (ProjectsPageClient) imports it, and an inline `'use server'` inside
 * a mixed server/client-reachable module is illegal in Next.js.
 *
 * The user is derived from the session (getAuthedUser) — never from a client-
 * supplied id — so a caller can only ever mutate their OWN preference. Invalid
 * modes and unauthenticated calls are no-ops (best-effort; a failed persist must
 * never surface an error to a view toggle).
 */
export async function setViewPreference(mode: ViewPreference): Promise<void> {
  if (mode !== 'grid' && mode !== 'table' && mode !== 'list') return;
  const user = await getAuthedUser();
  if (!user) return;
  await connectDB();
  await Account.updateOne({ _id: user._id }, { $set: { view_preference: mode } });
  // Demo copy: a save into the code's copy, in the action log like any other.
  const codeId = isDemoMode() ? getRequestContext()?.demoCodeId : undefined;
  if (codeId) await logDemoAction({ codeId, method: 'ACTION', pattern: 'setViewPreference', outcome: 'saved' });
}
