import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { getAllTags } from '@/lib/tags';
import { NextResponse } from 'next/server';

export const GET = withAuth(async (_req, _context, _user) => {
  await connectDB();
  const tags = await getAllTags();
  // Cache-Control: `private` (never a shared/CDN cache — this is behind withAuth;
  // see note below) with a short 30s freshness window. Tags are a slow-changing,
  // workspace-wide reference list (no per-user fields), so a 30s private cache
  // cuts repeat fetches on rapid navigation while staying fresh. `must-revalidate`
  // forces a conditional refetch once stale rather than serving an expired copy.
  // No `s-maxage`/`public`: the payload itself is workspace-global, but the route
  // is auth-gated and we keep ALL authed reads on a uniform `private` policy to
  // remove any chance of a proxy caching an authenticated response.
  return NextResponse.json(
    { tags },
    { headers: { 'Cache-Control': 'private, max-age=30, must-revalidate' } },
  );
});
