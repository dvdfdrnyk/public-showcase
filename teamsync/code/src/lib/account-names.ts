/**
 * Display-name uniqueness between members (N6). Names are compared by
 * `displayNameKey` (lib/display-name.ts), the same key @mentions use.
 *
 * The keys are computed over the accounts at check time instead of being
 * stored: a stored key field would need a backfill migration, and a unique
 * index on it would fail to build on any team that already has two members
 * whose names differ only by case or width. A team is tens of accounts, so
 * reading their names is cheap. The cost: two renames to the same new name at
 * the same instant can both pass (no index to stop the second). That race
 * needs two people typing the same new name at once, and its result is only
 * an ambiguous @mention, never a security boundary.
 */
import mongoose from 'mongoose';
import Account from '@/models/Account';
import { MAX_DISPLAY_NAME_LENGTH, cutDisplayName, displayNameKey, normalizeDisplayName } from '@/lib/display-name';

type Id = mongoose.Types.ObjectId | string;

/**
 * Whether another ACTIVE account's name has the same key as `name`. Only
 * active accounts count: they are the ones @mentions resolve to and the team
 * roster shows as members. A pending, suspended or denied account does not
 * hold its name. (When a team admin approves or reactivates one whose key an
 * active member took meanwhile, the status route gives it a suffixed name:
 * nameOnActivation below.)
 */
export async function isDisplayNameTaken(name: string, exceptAccountId?: Id): Promise<boolean> {
  const key = displayNameKey(name);
  const filter: Record<string, unknown> = { status: 'active' };
  if (exceptAccountId !== undefined) filter._id = { $ne: new mongoose.Types.ObjectId(String(exceptAccountId)) };
  const others = await Account.find(filter, { name: 1 }).lean<Array<{ name?: unknown }>>();
  return others.some((a) => typeof a.name === 'string' && displayNameKey(a.name) === key);
}

/**
 * The name a new GitHub sign-up gets: the GitHub login, normalized, unique.
 *
 * Unique against EVERY existing account, whatever its status (stricter than
 * isDisplayNameTaken): a new account is usually pending, and once a host
 * approves it, it must not collide with a member who already holds the name.
 * A suffix costs nothing at sign-up.
 *
 * On a collision the suffix is deterministic: `login-2`, then `login-3`, …,
 * the first whose key is free. It always ends: each suffix gives a new key,
 * and only finitely many keys are taken. Sign-up never fails over a name.
 */
export async function pickSignUpName(githubLogin: string, githubId: number): Promise<string> {
  const normalized = normalizeDisplayName(githubLogin);
  // A GitHub login is ASCII letters, digits and hyphens, so this fallback is
  // for a malformed API answer only.
  const base = normalized.ok ? normalized.name : `github-${githubId}`;
  const accounts = await Account.find({}, { name: 1 }).lean<Array<{ name?: unknown }>>();
  return firstFreeName(base, keysOf(accounts));
}

/**
 * The name an account keeps when a team admin approves or reactivates it: its
 * own, unless an active member took that name (by key) while it was not
 * active; then the first free `name-2`, `name-3`, … among active members.
 */
export async function nameOnActivation(name: string, accountId: Id): Promise<string> {
  const filter = { status: 'active', _id: { $ne: new mongoose.Types.ObjectId(String(accountId)) } };
  const active = await Account.find(filter, { name: 1 }).lean<Array<{ name?: unknown }>>();
  return firstFreeName(name, keysOf(active));
}

function keysOf(accounts: Array<{ name?: unknown }>): Set<string> {
  const taken = new Set<string>();
  for (const a of accounts) if (typeof a.name === 'string') taken.add(displayNameKey(a.name));
  return taken;
}

/**
 * `base` if its key is free, else the first free `base-2`, `base-3`, … (it
 * always ends: each suffix is a new key). Never longer than
 * MAX_DISPLAY_NAME_LENGTH: a longer base (a name stored before the limit
 * dropped to 64) is cut first, and the base is cut again to make room for the
 * suffix, so an approval or a sign-up never fails over a name's length.
 */
function firstFreeName(rawBase: string, taken: ReadonlySet<string>): string {
  const base = cutDisplayName(rawBase);
  if (!taken.has(displayNameKey(base))) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${cutDisplayName(base, MAX_DISPLAY_NAME_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(displayNameKey(candidate))) return candidate;
  }
}
