import { Account } from '@/models';
import { ACCOUNT_SECRET_FIELDS } from '@/models/Account';

// E-02: shared view-preference union. The mutating Server Action that writes it
// lives in `@/lib/actions/view-preference` (a dedicated `'use server'` module) —
// it can't live here because this module is a server-only data lib that must NOT
// be reachable from the client bundle, whereas ProjectsPageClient imports the
// action. Keeping only the type here avoids a client→server-lib import.
export type ViewPreference = 'grid' | 'table' | 'list';

/**
 * Account fields that never leave the server (D-NEW-3), not even to the
 * account's owner or a host. Defined on the model, where every one is
 * `select: false`, so no query returns them unless it names them; only
 * lib/github-tokens.ts does. Re-exported here for the response helpers below.
 */
export { ACCOUNT_SECRET_FIELDS };

/**
 * Mongo projection that drops ACCOUNT_SECRET_FIELDS. The schema already leaves
 * them out of every query; account routes also pass this as a second, explicit
 * guard, e.g. `findByIdAndUpdate(id, update, { projection: ACCOUNT_SECRET_PROJECTION })`.
 */
export const ACCOUNT_SECRET_PROJECTION: Record<(typeof ACCOUNT_SECRET_FIELDS)[number], 0> = {
  password_hash: 0,
  github_oauth_token_enc: 0,
  github_oauth_refresh_token_enc: 0,
  token: 0,
};

/**
 * The fields every member may see about every other member: what the team
 * roster renders (see getAllAccounts below). An account's own settings
 * (notification preferences, follows, preload and machine-access choices, the
 * unread count, email suppression) are self-only: the owner and a host get
 * them from GET /api/accounts/:id, everyone else gets just these.
 */
export const ACCOUNT_ROSTER_PROJECTION = {
  name: 1,
  email: 1,
  status: 1,
  role: 1,
  tag_color: 1,
  avatar_url: 1,
  github_login: 1,
  github_avatar_url: 1,
  working_on_today: 1,
  pinned_projects: 1,
} as const;

/** A copy of an already-loaded account without ACCOUNT_SECRET_FIELDS. */
export function withoutAccountSecrets<T extends object>(account: T): Omit<T, (typeof ACCOUNT_SECRET_FIELDS)[number]> {
  const copy: Record<string, unknown> = { ...(account as Record<string, unknown>) };
  for (const field of ACCOUNT_SECRET_FIELDS) delete copy[field];
  return copy as Omit<T, (typeof ACCOUNT_SECRET_FIELDS)[number]>;
}

/**
 * All accounts, projected to only the fields list consumers actually render —
 * mirrors GET /api/accounts so a Server Component can load the team roster
 * directly instead of fetching that route over loopback HTTP. Caller must have
 * an open DB connection (e.g. via a prior `getAuthedUser()` / `connectDB()`),
 * matching the existing data-lib convention (see lib/projects.ts, lib/tags.ts).
 *
 * v2.0.7 payload/privacy trim (perf-leftovers item 5): this used to be a NEGATIVE
 * projection (strip `password_hash` + the two encrypted GitHub OAuth token blobs)
 * and shipped every remaining field — including each member's full
 * `notification_preferences`, `preload_prefs`, and `followed_projects` — to every
 * signed-in client on a roster no consumer renders those from. It is now an
 * explicit POSITIVE projection of exactly what the roster consumers use:
 *   - TeamPage / ProjectsPageClient (AccountListItem): name, tag_color,
 *     avatar_url, working_on_today, pinned_projects.
 *   - projects/[id] accounts map: name, avatar_url, tag_color.
 *   - useAssignableUsers (issue-assignee picker): github_login, github_avatar_url,
 *     avatar_url, tag_color, name.
 *   - ReplyComposer @mention list: name, tag_color.
 *   - Settings → Team Management (host): name, email, status, role.
 * `_id` is always included by Mongo. Self-only fields (notification_preferences,
 * preload_prefs, followed_projects, view_preference) load from /api/auth/me or the
 * per-account /api/accounts/[id] route, never this list. The secret-bearing fields
 * (password_hash + the OAuth token blobs) are simply not in the include-list, so
 * they still never leave the server (D-NEW-3).
 */
export async function getAllAccounts() {
  return Account.find(
    // v2.0.7: exclude the reserved system Account (backs the AuditLog SYSTEM_ACTOR_ID
    // sentinel; role:'system'/status:'suspended') so it never surfaces in the team
    // roster, assignee picker, @mention list, or host Team Management.
    { role: { $ne: 'system' } },
    ACCOUNT_ROSTER_PROJECTION,
  ).lean();
}
