import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import { findMentions } from '@/lib/mention-match';
import { displayNameKey } from '@/lib/display-name';

const MAX_MENTIONS = 20;

/**
 * Returns the account ids @mentioned in a reply body.
 * Rules:
 * - A mention is `@` plus an active account's name, exactly as the composer
 *   inserts it, so names with spaces ("@Dana Smith") match; compared by name
 *   key, so case and width don't matter: `@ＤＡＶＩＤ` reaches "David" (N6,
 *   lib/display-name.ts; lib/mention-match.ts: longest name first, no regex
 *   built from user text)
 * - `@` inside a word (an email address) is not a mention
 * - Author is excluded; each account appears at most once
 * - At most MAX_MENTIONS distinct names per reply; only active accounts
 * - Run AFTER reply is saved to prevent phantom notifications on failed saves
 */
export async function parseMentions(
  body: string,
  authorId: mongoose.Types.ObjectId | string,
): Promise<mongoose.Types.ObjectId[]> {
  if (!body.includes('@') && !body.includes('\uFF20')) return [];

  await connectDB();

  const accounts = await Account.find({ status: 'active' }, { name: 1 }).lean<
    Array<{ _id: mongoose.Types.ObjectId; name: string }>
  >();
  const byName = new Map<string, mongoose.Types.ObjectId[]>();
  for (const account of accounts) {
    if (typeof account.name !== 'string') continue;
    const key = displayNameKey(account.name);
    byName.set(key, [...(byName.get(key) ?? []), account._id]);
  }

  const authorIdStr = authorId.toString();
  const seenNames = new Set<string>();
  const seen = new Set<string>();
  const result: mongoose.Types.ObjectId[] = [];

  for (const match of findMentions(body, accounts.map((a) => a.name))) {
    const key = displayNameKey(match.name);
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    if (seenNames.size > MAX_MENTIONS) break;
    for (const id of byName.get(key) ?? []) {
      const idStr = id.toString();
      if (idStr === authorIdStr || seen.has(idStr)) continue;
      seen.add(idStr);
      result.push(id);
    }
  }

  return result;
}
