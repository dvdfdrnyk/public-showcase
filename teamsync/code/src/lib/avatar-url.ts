/**
 * What a profile picture may be. Every teammate's browser loads it, so it is
 * none (null), one of the app's own files (`/api/files/<24hex>`), or a GitHub
 * avatar, at most TEXT.avatarUrl characters: never another host, `data:` or
 * `javascript:`, which would let a member make every teammate's browser fetch
 * a URL they control.
 *
 * This is the shape only. Whether a member may use a given file is checked on
 * the server (lib/file-access.ts canUseAsAvatar: their own upload, for their
 * own account). No server imports: Settings uses the same check.
 */

import { TEXT } from '@/lib/limits';

/** One of the app's own files, as the upload route answers with it. */
export const AVATAR_FILE_URL = /^\/api\/files\/([0-9a-f]{24})$/i;

/**
 * GitHub's avatar host: the one picture from outside the app an account may
 * show. GitHub sign-in stores the `avatar_url` GitHub's API answers with
 * (`https://avatars.githubusercontent.com/u/<id>?v=4`). Only the characters a
 * URL path and query use: no spaces, quotes or angle brackets.
 */
export const GITHUB_AVATAR_URL = /^https:\/\/avatars\.githubusercontent\.com\/[A-Za-z0-9._~\-/?=&%+]*$/;

/** A GitHub avatar URL of at most TEXT.avatarUrl characters. */
export function isGitHubAvatarUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= TEXT.avatarUrl && GITHUB_AVATAR_URL.test(value);
}

/** Null, one of the app's own files, or a GitHub avatar, at most TEXT.avatarUrl characters. */
export function isAllowedAvatarUrl(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string' || value.length > TEXT.avatarUrl) return false;
  return AVATAR_FILE_URL.test(value) || GITHUB_AVATAR_URL.test(value);
}
