import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { isDemoMode } from '@/lib/demo';
import { demoCatalog } from '@/lib/demo-github';

/**
 * GET /api/github/import/catalog: the demo copy's curated repos, for the
 * import picker and the "link a sample repo" picker (spec R2-1). Each entry
 * names its source and licence. Demo copy only; 404 elsewhere.
 */
export const GET = withAuth(async () => {
  if (!isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ repos: await demoCatalog() });
});
