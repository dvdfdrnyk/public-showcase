/**
 * GET /api/machine/projects/:id/inbox — machine-facing project-scoped inbox
 * list (SR-11, SR-14). Dormant until the `withAuth` machine branch ships
 * (plan 21-07).
 *
 * Reuses the Plan 17-02 lib-gate verbatim: `validateProjectAndRepo` (project
 * lookup + v2-mode + live repo-access check) and `listIssues` (the SAME
 * function the human project-scoped inbox route calls). Every GitHub call
 * inside those functions is wrapped in `withFreshToken(account, …)` — the
 * CALLER's own user-to-server token, decrypted from the machine caller's
 * resolved owner Account (SR-14). This route never imports or reaches the
 * GitHub App installation client.
 *
 * SR-11 field list (per `IssueSummary`): issue_number, title, state, labels,
 * assignees, created_at, updated_at, closed_at, due_date, html_url. No body
 * at the list level (matches the existing human route/lib-gate shape — a
 * list summary never carries body; the single-issue detail route below
 * does, and fences it per SR-08).
 */
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { listIssues } from '@/lib/inbox/issues';
import { mapInboxError, validateProjectAndRepo } from '@/app/api/projects/[id]/inbox/_shared';
import { RANGE, parseWholeNumber } from '@/lib/limits';

/** Items per page when `?per_page` is absent. */
const DEFAULT_PER_PAGE = 30;

export const GET = withAuth(async (req, ctx, user) => {
  // Paging first: each distinct page is a GitHub call and a cache row, so only
  // whole numbers in range (RANGE.page, RANGE.perPage) get that far.
  const url = new URL(req.url);
  const pageRaw = url.searchParams.get('page');
  const perPageRaw = url.searchParams.get('per_page');
  const page = pageRaw === null ? 1 : parseWholeNumber(pageRaw, RANGE.page);
  if (page === null) {
    return NextResponse.json({ error: 'invalid_page' }, { status: 400 });
  }
  const per_page = perPageRaw === null ? DEFAULT_PER_PAGE : parseWholeNumber(perPageRaw, RANGE.perPage);
  if (per_page === null) {
    return NextResponse.json({ error: 'invalid_per_page' }, { status: 400 });
  }

  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const stateParam = url.searchParams.get('state');
  const state: 'open' | 'closed' | 'all' =
    stateParam === 'closed' || stateParam === 'all' ? stateParam : 'open';

  try {
    const items = await listIssues({
      owner: repo.owner,
      name: repo.name,
      account: user,
      state,
      per_page,
      page,
    });
    return NextResponse.json({ items, total: items.length }, { status: 200 });
  } catch (err) {
    return mapInboxError(err);
  }
});
