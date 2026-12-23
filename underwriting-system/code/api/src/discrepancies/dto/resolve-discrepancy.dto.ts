import { IsIn, IsString, Length, ValidateIf } from 'class-validator';

/**
 * ResolveDiscrepancyDto — the POST /deals/:id/discrepancies/:discrepancyId/resolve body
 * (Plan 10.5-05, REQ-4, D-04). Mirrors the lender-criteria.dto.ts class-validator precedent.
 *
 * D-04 resolution contract:
 *   - Approve  = ONE-CLICK: { action: 'approve' } with NO reason required.
 *   - Disqualify = REASON REQUIRED: { action: 'disqualify', reason: '<1..1000 chars>' };
 *     a disqualify WITHOUT a reason is a 422 at the edge (the global ValidationPipe), never a 500.
 *
 * The conditional requirement is enforced with @ValidateIf: `reason` is required + length-checked
 * ONLY when action === 'disqualify'; for an approve it is optional/absent (V5 input validation,
 * threat T-105-12).
 */
export class ResolveDiscrepancyDto {
  /** The resolution action — a closed enum; anything else is a 422. */
  @IsIn(['approve', 'disqualify'], {
    message: "action must be 'approve' or 'disqualify'",
  })
  action!: 'approve' | 'disqualify';

  /**
   * The disqualify reason — REQUIRED (non-empty, <= 1000 chars) when action is 'disqualify',
   * optional/absent for an approve. @ValidateIf gates ALL of reason's validation to a disqualify:
   * for an approve the field is not validated at all (so an approve with no reason passes); for a
   * disqualify @IsString + @Length apply, so a missing or empty reason is a 422 at the edge.
   */
  @ValidateIf((o: ResolveDiscrepancyDto) => o.action === 'disqualify')
  @IsString()
  @Length(1, 1000, {
    message: 'a disqualify requires a reason of 1 to 1000 characters',
  })
  reason?: string;
}
