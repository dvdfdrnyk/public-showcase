import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { noStore } from '@/lib/no-store';
import { withoutAccountSecrets } from '@/lib/accounts';

/**
 * GET /api/auth/me — returns the authenticated user, stripped of secrets.
 *
 * Strips:
 *   - password_hash (existing v1 baseline)
 *   - github_oauth_token_enc      (D-NEW-3 — encrypted access token)
 *   - github_oauth_refresh_token_enc (D-NEW-3 — encrypted refresh token)
 *
 * The frontend AppShell can display the avatar from `github_avatar_url` (D-NEW-5);
 * pre-revision code referenced `github_username` for avatar lookup — under D-NEW-5
 * that field is split into `github_login` (username) + `github_avatar_url` (URL).
 */
export const GET = noStore(withAuth(async (_req, _context, user) => {
  // The shared list (lib/accounts.ts) also drops the old pre-JWT `token`.
  return NextResponse.json({ user: withoutAccountSecrets(user) });
}));
