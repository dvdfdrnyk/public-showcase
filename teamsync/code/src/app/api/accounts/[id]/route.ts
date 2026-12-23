import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Account } from '@/models';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import Notification from '@/models/Notification';
import { canUseAsAvatar, isAllowedAvatarUrl } from '@/lib/file-access';
import { ACCOUNT_ROSTER_PROJECTION, ACCOUNT_SECRET_PROJECTION } from '@/lib/accounts';
import { isDisplayNameTaken } from '@/lib/account-names';
import {
  NAME_INVISIBLE_CHARACTERS_ERROR,
  NAME_INVISIBLE_CHARACTERS_TEXT,
  NAME_TAKEN_ERROR,
  NAME_TAKEN_TEXT,
  NAME_TOO_LONG_ERROR,
  NAME_TOO_LONG_TEXT,
  displayNameKey,
  normalizeDisplayName,
} from '@/lib/display-name';
import { TEXT, tooLongMessage } from '@/lib/limits';

export const GET = withAuth(async (_req, context, user) => {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }
  await connectDB();
  // The owner and a host see the account's own settings too; every other
  // member sees what the team roster shows (lib/accounts.ts). Secret fields
  // are select:false on the model and never come back either way.
  const selfView = String(user._id) === id || user.role === 'host';
  const account = await Account.findById(
    id,
    selfView ? ACCOUNT_SECRET_PROJECTION : ACCOUNT_ROSTER_PROJECTION,
  ).lean();
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  return NextResponse.json({ account });
});

export const PATCH = withAuth(async (req: NextRequest, context, user) => {
  const { id } = await context.params;
  // Only the account's owner, or a host, may change its name, colour or
  // picture. Everyone else gets the same 403 the account sub-routes give.
  if (String(user._id) !== id && user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }
  await connectDB();
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // Only allow safe fields — never update token via this route
  const { name, tag_color, avatar_url } = body;
  if (avatar_url !== undefined && avatar_url !== null && typeof avatar_url !== 'string') {
    return NextResponse.json({ error: 'avatar_url must be a string or null' }, { status: 400 });
  }
  const current = await Account.findById(id, { name: 1, avatar_url: 1 }).lean<{
    name?: unknown;
    avatar_url?: string | null;
  }>();
  if (!current) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  // Settings sends the name and the picture with every save. A value sent back
  // exactly as stored is no change, and is never refused: a name or picture
  // stored before today's rules (a 90-character name, a picture on another
  // host) must not stop a member changing their colour. It is not written
  // again either, so the schema never re-checks it.
  const keepsName = typeof name === 'string' && typeof current.name === 'string' && name === current.name;
  const keepsAvatar = avatar_url !== undefined && avatar_url === (current.avatar_url ?? null);

  // tag_color ends up in a style attribute (mention chips, avatars), so it must
  // be a plain hex colour; name and avatar_url must be strings. A new name is
  // stored normalized (lib/display-name.ts: NFKC, one space between words, no
  // control or invisible characters, at most TEXT.displayName characters after that).
  let newName: string | undefined;
  if (name !== undefined && !keepsName) {
    const normalized = normalizeDisplayName(name);
    if (!normalized.ok && normalized.reason === 'invisible_characters') {
      return NextResponse.json(
        { error: NAME_INVISIBLE_CHARACTERS_ERROR, message: NAME_INVISIBLE_CHARACTERS_TEXT },
        { status: 400 },
      );
    }
    if (!normalized.ok && normalized.reason === 'too_long') {
      return NextResponse.json({ error: NAME_TOO_LONG_ERROR, message: NAME_TOO_LONG_TEXT }, { status: 400 });
    }
    if (!normalized.ok) {
      return NextResponse.json({ error: 'name must be a non-empty string' }, { status: 400 });
    }
    newName = normalized.name;
  }
  if (tag_color !== undefined && (typeof tag_color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(tag_color))) {
    return NextResponse.json({ error: 'tag_color must be a hex colour like #3B82F6' }, { status: 400 });
  }
  if (avatar_url !== undefined && !keepsAvatar) {
    if (typeof avatar_url === 'string' && avatar_url.length > TEXT.avatarUrl) {
      return NextResponse.json({ error: tooLongMessage('avatar_url', TEXT.avatarUrl) }, { status: 400 });
    }
    // Every teammate's browser loads a profile picture, so a new one is one of
    // the app's own files or a GitHub avatar (the one GitHub sign-in stores),
    // never another host, `data:` or `javascript:` (lib/avatar-url.ts). Null
    // removes the picture.
    if (!isAllowedAvatarUrl(avatar_url)) {
      return NextResponse.json(
        { error: 'avatar_url must be an uploaded picture or a GitHub avatar' },
        { status: 400 },
      );
    }
    // A profile picture that points at one of our files makes that file readable
    // to every member, so it must be the caller's own upload on their own account
    // (lib/file-access.ts).
    if (!(await canUseAsAvatar(user, id, current.avatar_url, avatar_url))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }
  // Names are unique between active members, by key (lib/account-names.ts), so
  // an @mention reaches one person. Keeping your own name, or changing only
  // its case or spacing, is never refused: Settings sends the name with every
  // save, and two members who shared a name before this rule must still be
  // able to change their colour.
  if (newName !== undefined) {
    const keepsKey = typeof current.name === 'string' && displayNameKey(current.name) === displayNameKey(newName);
    if (!keepsKey && (await isDisplayNameTaken(newName, id))) {
      return NextResponse.json({ error: NAME_TAKEN_ERROR, message: NAME_TAKEN_TEXT }, { status: 409 });
    }
  }
  const update: Record<string, unknown> = {};
  if (newName !== undefined) update.name = newName;
  if (tag_color !== undefined) update.tag_color = tag_color;
  if (avatar_url !== undefined && !keepsAvatar) update.avatar_url = avatar_url;
  const account =
    Object.keys(update).length === 0
      ? await Account.findById(id, ACCOUNT_SECRET_PROJECTION).lean()
      : await Account.findByIdAndUpdate(
          id,
          { $set: update },
          { returnDocument: 'after', projection: ACCOUNT_SECRET_PROJECTION },
        ).lean();
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  return NextResponse.json({ account });
});

export const DELETE = withAuth(async (_req: NextRequest, context, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }
  if (id === String(user._id)) {
    return NextResponse.json({ error: 'Cannot delete your own account' }, { status: 400 });
  }
  await connectDB();
  const account = await Account.findById(id).lean();
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  // Active and pending accounts are suspended or denied first, so a delete is
  // never the first step against a working account.
  if (account.status !== 'suspended' && account.status !== 'denied') {
    return NextResponse.json({ error: 'Only suspended or denied accounts can be deleted' }, { status: 400 });
  }
  await Account.deleteOne({ _id: id });
  await Notification.deleteMany({ recipient_id: id });
  return NextResponse.json({ ok: true });
});
