import { Controller, Get, Param, Post } from '@nestjs/common';
import { MatchingService } from './matching.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { toMatchesView, type MatchesView } from './matches-view';

/**
 * MatchingController (Plan 10-11, Task 3 — req 10). The matching surface for a deal.
 * NOT @Public(), so the global JwtAuthGuard requires a verified JWT and attaches req.user;
 * orgId comes from the verified token, NEVER the URL/body (D-19/T-10-52). Both routes are
 * org-scoped in the service (a non-owned deal -> 403, no existence leak).
 *
 *   - POST /deals/:id/match   run knockout->fit matching; persist the MatchRun + results
 *   - GET  /deals/:id/matches read the LATEST run's results (qualified + disqualified),
 *                             LAZILY materializing a first run once statements have parsed
 *
 * BOTH routes return the SAME FE MatchesView ({ dealId, qualified[], disqualified[] }) so the
 * frontend's runMatch() (POST) and getMatches() (GET) consume one shape (FE-live-integration).
 * The POST writes ONE append-only audit row (req 3): a `match` action on the deal target.
 */
@Controller('deals')
export class MatchingController {
  constructor(
    private readonly matching: MatchingService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Run matching for a deal (org-scoped). Persists the run and returns the ranked results as the
   * FE MatchesView (parity with GET — the FE's runMatch() expects the same { dealId, qualified[],
   * disqualified[] } shape, not the engine-native MatchRunView).
   */
  @Post(':id/match')
  async match(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
  ): Promise<MatchesView> {
    const run = await this.matching.run({ orgId: user.orgId, dealId: id });
    await this.audit.record({
      actorId: user.userId,
      action: 'match',
      targetType: 'deal',
      targetId: id,
      orgId: user.orgId,
    });
    return toMatchesView(id, run);
  }

  /**
   * Read the latest MatchRun results for a deal (org-scoped), assembled into the FE MatchesView
   * shape: the engine results SPLIT into `qualified` (QualifiedMatch) + `disqualified`
   * (DisqualifiedMatch), per the frontend contract (src/seed/seedData.ts -> MatchesView).
   * Org-scoping + the 403 (no existence leak) live in the service (latest() checks ownership
   * BEFORE returning, so a cross-org deal id still 403s before any auto-run below).
   *
   * AUTO-SURFACE (C2): statement parsing is ASYNC — the Python worker writes ScrubMetric rows +
   * the terminal parse_job status straight to the DB (D-07: the row is the queue; there is NO
   * worker->API callback to hook). So matching is materialized LAZILY on the first read: when
   * there is no run yet AND the deal is parse-ready, run + persist matching here so matches appear
   * without a manual "Re-run matching" click. A deal that is NOT parse-ready yields the VALID EMPTY
   * view ({ dealId, qualified:[], disqualified:[] }) and persists NOTHING — we must never write a
   * premature empty/partial run, because latest() would then return it and suppress the real run
   * once the worker's scrub lands.
   */
  @Get(':id/matches')
  async matches(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
  ): Promise<MatchesView> {
    const scope = { orgId: user.orgId, dealId: id };
    const latest = await this.matching.latest(scope);
    if (latest) return toMatchesView(id, latest);

    // No run yet — lazily materialize the first run once the deal's statements have finished
    // parsing (see isParseReady). Otherwise return the empty view (persisting nothing).
    if (await this.isParseReady(scope)) {
      const run = await this.matching.run(scope);
      return toMatchesView(id, run);
    }
    return toMatchesView(id, null);
  }

  /**
   * Parse-readiness gate for the lazy auto-run. TRUE only when BOTH hold (org-scoped counts):
   *   - the worker has written at least one ScrubMetric row for the deal (scrub data exists), and
   *   - no parse_job for the deal is still `queued`/`in_progress` (its statements finished parsing).
   *
   * The scrub-present check is the load-bearing invariant: matching only produces a meaningful run
   * when parsed scrub exists, so it stops a premature empty run from being persisted. The
   * no-in-flight check additionally holds the run until ALL statements are parsed, so a multi-file
   * deal never materializes a PARTIAL run that latest() would then pin (the manual re-run button
   * covers any later refresh). A deal seeded with scrub but no parse_job rows (demo/tests) is ready.
   */
  private async isParseReady(scope: { orgId: string; dealId: string }): Promise<boolean> {
    const [scrubCount, inFlight] = await Promise.all([
      this.prisma.scrubMetric.count({
        where: { orgId: scope.orgId, dealId: scope.dealId },
      }),
      this.prisma.parseJob.count({
        where: {
          orgId: scope.orgId,
          dealId: scope.dealId,
          status: { in: ['queued', 'in_progress'] },
        },
      }),
    ]);
    return scrubCount > 0 && inFlight === 0;
  }
}
