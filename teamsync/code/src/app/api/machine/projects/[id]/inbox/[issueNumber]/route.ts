/**
 * GET /api/machine/projects/:id/inbox/:issueNumber — machine-facing single
 * Issue read (SR-08, SR-11, SR-14). Dormant until the `withAuth` machine
 * branch ships (plan 21-07).
 *
 * ADDED (allowlist reconciliation): `MACHINE_ALLOWLIST` (plan 21-02) already
 * carries `GET /api/machine/projects/:id/inbox/:issueNumber` as one of the
 * confirmed v1 routes, but this file was NOT in this plan's original
 * `files_modified` list — an oversight fixed here so every allowlist entry
 * has a matching route file (per the operator-confirm reconciliation
 * requirement). See this plan's SUMMARY.md "Deviations" for detail.
 *
 * Reuses the Plan 17-02 lib-gate verbatim: `validateProjectAndRepo` + the
 * SAME `getIssue` function the human single-issue route calls — every
 * GitHub call is wrapped in `withFreshToken(account, …)` using the machine
 * caller's OWN resolved owner Account, never the installation token
 * (SR-14).
 *
 * SR-11 field list: issue_number, state, labels, assignees, created_at,
 * updated_at, closed_at, due_date, html_url, plus `title`/`body` — the two
 * human-authored fields — each wrapped in the untrusted-content envelope
 * (SR-08). `frontmatter` (workspace-internal metadata: context_files,
 * estimated_time, rollup, due_date carrier) is intentionally dropped; only
 * the already-extracted `due_date` scalar rides on `IssueSummary` and is
 * kept.
 */
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { getIssue } from '@/lib/inbox/issues';
import { mapInboxError, validateProjectAndRepo } from '@/app/api/projects/[id]/inbox/_shared';
import { fenceUntrusted } from '@/lib/machine-content';
import { RANGE, parseWholeNumber } from '@/lib/limits';

/** A plain whole number in GitHub's issue range (`1e3`, `0x10` and `1.0` are not). */
async function parseIssueNumber(
  ctx: { params: Promise<Record<string, string>> },
): Promise<number | null> {
  const { issueNumber } = await ctx.params;
  return parseWholeNumber(issueNumber, RANGE.issueNumber);
}

export const GET = withAuth(async (_req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const issueNumber = await parseIssueNumber(ctx);
  if (issueNumber === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  try {
    const issue = await getIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      issueNumber,
    });
    // Drop workspace-internal frontmatter; fence the two human-authored
    // fields (SR-08) before they ever reach the response body.
    const { title, body, frontmatter: _frontmatter, ...rest } = issue;
    void _frontmatter;
    return NextResponse.json(
      { issue: { ...rest, title: fenceUntrusted(title), body: fenceUntrusted(body) } },
      { status: 200 },
    );
  } catch (err) {
    return mapInboxError(err);
  }
});
