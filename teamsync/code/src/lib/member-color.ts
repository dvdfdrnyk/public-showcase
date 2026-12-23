import Account from '@/models/Account';
import { randomTagColor } from './tag-colors';

/**
 * A new member's tag color (v2.0.10 row 2c): `hsl(h 65% 58%)` as hex, at a
 * hue away from the colors the team already uses (lib/tag-colors.ts). Members
 * join only through GitHub, so lib/github-app.ts (findOrClaimV1Account) is
 * the one place that calls it; the model's `#3B82F6` default stays for the
 * other paths (the system account, the dev seed script).
 *
 * The team is every account but the system one, whatever its status: a
 * pending or suspended member can come back with the color they have. Existing
 * colors are only read, never changed (Q3).
 *
 * Server-only (it reads the database).
 */
export async function pickNewMemberColor(random: () => number = Math.random): Promise<string> {
  const accounts = await Account.find({ role: { $ne: 'system' } }, { tag_color: 1 }).lean<Array<{ tag_color?: unknown }>>();
  return randomTagColor(accounts.map((a) => a.tag_color), random);
}
