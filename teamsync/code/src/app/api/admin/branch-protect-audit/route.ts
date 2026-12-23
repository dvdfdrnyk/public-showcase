import { NextResponse } from 'next/server';
import { publicErrorDetail } from '@/lib/http-errors';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { getBranchProtection } from '@/lib/github-app';

/**
 * GET /api/admin/branch-protect-audit
 *
 * Host-only, read-only branch-protection audit endpoint. Iterates every Project
 * whose `github_repos[0]` is populated (length >= 1) and inspects the canonical
 * branch's protection rules via the GitHub App installation token. Reports
 * which of the four v2.0 mitigation rules are missing per repo.
 *
 * **Read-only (D-17):** programmatic enforcement of branch-protection rules
 * (rejecting writes to non-compliant repos) is deferred to the v2.X CISO review
 * pass. v2.0 ships the audit-and-report-only surface as evidence for that
 * deferred review.
 *
 * **No AuditLog write (D-10):** read-trail is not in v2.0 audit scope. We emit
 * a single structured `console.log({tag:'branch-protect-audit',...})` line for
 * CloudWatch ops visibility, but no AuditLog row is created — `recordAudit()`
 * is NOT called by this route.
 *
 * **Per-repo error capture:** if the GitHub API call for a given repo throws
 * (network blip, App lost access, etc.), we capture the error message on that
 * repo's entry instead of failing the entire audit. Other repos still get
 * inspected. The aggregate `repos[]` therefore mixes success-shape entries
 * (with `missing_protections: string[]`) and error-shape entries (with
 * `missing_protections: null` and an `error` field).
 *
 * Response shape:
 *   {
 *     audited_at: ISO-8601 string,
 *     repos: Array<{
 *       project_id: string,
 *       project_title: string,
 *       owner: string,
 *       name: string,
 *       branch: string,
 *       missing_protections: string[] | null,
 *       error?: string,
 *     }>
 *   }
 *
 * Missing-protection keys (in canonical order):
 *   - 'require_pr'             — required_pull_request_reviews not configured
 *   - 'dismiss_stale'          — dismiss_stale_reviews not enabled
 *   - 'require_signed'         — required_signatures not enabled
 *   - 'require_status_checks'  — required_status_checks has no contexts
 *
 * A repo with NO branch protection at all (GitHub returns 404 → getBranchProtection
 * returns null) will have ALL FOUR keys in missing_protections.
 *
 * Spec: Plan 10-05 T1.
 */
export const GET = withAuth(async (_req, _context, user) => {
  // Step 1: host-only gate. `withAuth` already verified the JWT + account status.
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'host_only' }, { status: 403 });
  }

  await connectDB();

  // Step 2: query every v2-mode project (length>=1 github_repos).
  // Projection trims to the three fields we need + identifying metadata.
  const projects = await Project.find(
    { 'github_repos.0': { $exists: true } },
    { _id: 1, title: 1, github_repos: 1 },
  ).lean();

  // Step 3: per-repo branch-protection inspection.
  const repos: Array<{
    project_id: string;
    project_title: string;
    owner: string;
    name: string;
    branch: string;
    missing_protections: string[] | null;
    error?: string;
  }> = [];

  for (const project of projects) {
    // v2.0 invariant: github_repos.length === 1. Read the canonical (first) entry.
    const repo = project.github_repos[0];
    const owner = repo.owner;
    const name = repo.name;
    const branch = repo.default_branch;

    try {
      const protection = await getBranchProtection(owner, name, branch);
      const missing: string[] = [];
      if (!protection?.required_pull_request_reviews) {
        missing.push('require_pr');
      }
      if (!protection?.required_pull_request_reviews?.dismiss_stale_reviews) {
        missing.push('dismiss_stale');
      }
      if (!protection?.required_signatures?.enabled) {
        missing.push('require_signed');
      }
      if (
        !protection?.required_status_checks?.contexts ||
        protection.required_status_checks.contexts.length === 0
      ) {
        missing.push('require_status_checks');
      }
      repos.push({
        project_id: String(project._id),
        project_title: project.title,
        owner,
        name,
        branch,
        missing_protections: missing,
      });
    } catch (err) {
      repos.push({
        project_id: String(project._id),
        project_title: project.title,
        owner,
        name,
        branch,
        missing_protections: null,
        error: publicErrorDetail(err, '/api/admin/branch-protect-audit'),
      });
    }
  }

  const auditedAt = new Date();

  // Step 4: structured ops trace. NOT an AuditLog row (D-10).
  // CloudWatch metric filters keyed on tag:'branch-protect-audit' surface audit invocations.
  console.log(
    JSON.stringify({
      tag: 'branch-protect-audit',
      audited_at: auditedAt.toISOString(),
      repo_count: projects.length,
      missing_total: repos.reduce(
        (sum, r) => sum + (r.missing_protections?.length ?? 0),
        0,
      ),
      error_count: repos.filter((r) => r.error).length,
    }),
  );

  return NextResponse.json({
    audited_at: auditedAt.toISOString(),
    repos,
  });
});
