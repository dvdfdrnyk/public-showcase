import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { IsInt, IsISO8601, IsOptional, Max, Min } from 'class-validator';
import { CrossReferenceService } from './cross-reference.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';

/**
 * RunCrossReferenceDto — the POST /deals/:id/cross-reference body (Plan 10.5-05, REQ-3). The
 * as-of date + coverage requirement + freshness window are INPUTS (no wall-clock, Pitfall 4) so
 * the same fixture + the same as-of date yields the same outcome (D-15 determinism).
 */
export class RunCrossReferenceDto {
  /** The evaluation/as-of date (ISO 8601). Defaults to the deal's createdAt if absent. */
  @IsOptional()
  @IsISO8601()
  asOf?: string;

  /** The required statement-period coverage in months (the lender requirement). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  requiredCoverageMonths?: number;

  /** The application-freshness window in days. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  freshnessWindowDays?: number;
}

/**
 * CrossReferenceController (Plan 10.5-05, REQ-3, D-03). The §9 identity/consistency surface.
 * NOT @Public() — orgId comes from the verified token, never the URL/body (D-19). Org-scoped in
 * the service (a cross-org deal id -> 403, no existence leak).
 *
 *   - POST /deals/:id/cross-reference   run the six §9 checks; emit advisory kind='consistency'
 *                                       discrepancies (3-state + similarity %); NEVER auto-DQ.
 */
@Controller()
export class CrossReferenceController {
  constructor(private readonly crossReference: CrossReferenceService) {}

  @Post('deals/:id/cross-reference')
  @HttpCode(HttpStatus.OK)
  async run(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: RunCrossReferenceDto,
  ) {
    return this.crossReference.runChecks({
      orgId: user.orgId,
      dealId: id,
      asOf: dto.asOf ? new Date(dto.asOf) : undefined,
      requiredCoverageMonths: dto.requiredCoverageMonths,
      freshnessWindowDays: dto.freshnessWindowDays,
    });
  }
}
