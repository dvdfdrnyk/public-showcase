import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { getAllAccounts } from '@/lib/accounts';
import { NextResponse } from 'next/server';

export const GET = withAuth(async (_req, _context, _user) => {
  await connectDB();
  // Single-sourced with lib/accounts so the projection (password_hash + the
  // encrypted GitHub OAuth token blobs stripped) can never drift between the
  // route and the Server-Component path.
  const accounts = await getAllAccounts();
  // Cache-Control: `private` is mandatory here — this is an authenticated response
  // and the list omits password_hash but still contains member PII; a shared/CDN
  // cache (`public`/`s-maxage`) could leak it across users. Short 15s max-age: the
  // member roster changes infrequently but is used to render avatars/mentions on
  // many screens, so a brief private window de-dupes burst fetches. `must-revalidate`
  // refetches once stale instead of serving an expired roster.
  return NextResponse.json(
    { accounts },
    { headers: { 'Cache-Control': 'private, max-age=15, must-revalidate' } },
  );
});
