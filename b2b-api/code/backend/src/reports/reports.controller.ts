import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  Req,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { API_KEY_SECURITY_SCHEME } from '../docs/openapi.bootstrap';
import {
  tieredReportResponse,
  REPORT_EXAMPLE_APPROVED,
  REPORT_EXAMPLE_DENIED,
} from '../underwrite/underwrite.controller';
import { ReportsRepository } from './reports.repository';
import { AuditService } from '../audit/audit.service';
import { MeteringService } from '../metering/metering.service';
import { serialize } from '../underwrite/report.serializer';
import { toFullReportRow } from '../underwrite/underwrite.service';
import type { AuthedRequest, Tier } from '../auth/api-key.decorator';

/**
 * ReportsController — GET /v1/reports/:id (Req 10/11, D-07/08).
 *
 * The single most security-sensitive read in the phase (BOLA, OWASP API #1):
 *   1. Resolve account+env from the guard-attached principal (NOT client input).
 *   2. findOwned — ownership is IN the WHERE clause; null → 403 for BOTH a
 *      non-existent id AND another tenant's id (no 404 existence leak; ids are
 *      opaque non-enumerable UUIDs).
 *   3. On success: write EXACTLY ONE append-only audit row AND call
 *      MeteringService.increment EXACTLY ONCE (Req 11 fetch-side wiring). Neither
 *      runs on the 403 path.
 *   4. Serialize the row down to the key's output tier (FIELD_TIERS, OWASP API #3).
 *
 * The route is guarded by the global ApiKeyGuard (APP_GUARD, registered in Plan
 * 08, ordered before the throttler) — it is NOT @Public().
 */
@ApiTags('reports')
@ApiSecurity(API_KEY_SECURITY_SCHEME)
@Controller('v1/reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsRepository,
    private readonly audit: AuditService,
    private readonly metering: MeteringService,
  ) {}

  @ApiOperation({
    summary: 'Fetch a report by id',
    description:
      'Returns a previously computed report, tier-minimized to the presenting key. ' +
      "Ownership is enforced in the query (BOLA): another tenant's id or an unknown " +
      'id returns 403 (no existence leak).',
  })
  @ApiParam({ name: 'id', description: 'Opaque non-enumerable report UUID' })
  @ApiOkResponse(
    tieredReportResponse({
      approved: { summary: 'Approved report', value: REPORT_EXAMPLE_APPROVED },
      denied: { summary: 'Denied report', value: REPORT_EXAMPLE_DENIED },
    }),
  )
  @Get(':id')
  async getReport(
    @Param('id') id: string,
    @Req() req: AuthedRequest & { ip?: string },
  ) {
    // The principal is guard-attached; defensively treat a missing principal as
    // unauthorized (the global guard normally guarantees it).
    const account = req.account;
    const apiKeyId = req.apiKeyId;
    const outputTier = req.outputTier;
    if (!account || !apiKeyId || !outputTier) {
      throw new ForbiddenException();
    }

    // BOLA: ownership scoped IN the query (account + env). null → 403 for both
    // not-found and not-yours.
    const row = await this.reports.findOwned({
      id,
      accountId: account.id,
      env: account.env,
    });
    if (!row) {
      throw new ForbiddenException();
    }

    const sourceIP = req.ip ?? 'unknown';

    // Exactly one append-only audit row per fetch (Req 9). subject_ref is opaque;
    // never PII/secret.
    await this.audit.record({
      apiKeyId,
      endpoint: 'GET /v1/reports/:id',
      subjectRef: row.subjectRef,
      outcome: 'fetched',
      sourceIP,
    });

    // Exactly one meter increment per successful fetch (Req 11 call-site wiring).
    this.metering.increment({
      apiKeyId,
      accountId: account.id,
      tier: outputTier as Tier,
      endpoint: 'GET /v1/reports/:id',
    });

    // Project to the key's output tier (server-side output minimization). The
    // row → FullReport mapping is the SHARED toFullReportRow (underwrite.service.ts)
    // — formerly a duplicated local toFullReport (the analysis doc's known DRY
    // violation), now centralized so the Phase-9 analytics fields cannot drift
    // between the write path and this read path.
    return serialize(toFullReportRow(row), outputTier as Tier);
  }
}
