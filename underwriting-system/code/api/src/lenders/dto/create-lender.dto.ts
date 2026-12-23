import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { AFFINITY_TIERS } from '../../matching/scoring.config';

/**
 * CreateLenderDto — the validated new-lender intake (Plan 10-10, req 9). A lender
 * is a funding source the criteria/match engine targets. Reimplemented standalone
 * from the b2b-api class-validator discipline (D-04 — no import).
 *
 * A lender is created with a `name`; `status` defaults to 'active' (the Lender
 * model @default) and may be set explicitly to 'paused'. `affinity` (the
 * broker<->lender relationship tier, D-13/D-14) is OPTIONAL and defaults to 'none'
 * (the Lender model @default) — it feeds the positive-only affinity bonus on the
 * fit score (10-11). EVERY field is constrained so a malformed body is a 422
 * (global ValidationPipe), never a 500.
 */

/** The two lender lifecycle states (req 9: a lender is active or paused). */
export const LENDER_STATUSES = ['active', 'paused'] as const;
export type LenderStatus = (typeof LENDER_STATUSES)[number];

/** The broker<->lender affinity tiers (D-13/D-14), sourced from scoring.config (SoT). */
export const LENDER_AFFINITIES = AFFINITY_TIERS;
export type LenderAffinity = (typeof LENDER_AFFINITIES)[number];

export class CreateLenderDto {
  @IsString()
  @Length(1, 200)
  name!: string;

  /** Optional at create — defaults to 'active' (the Lender model default). */
  @IsOptional()
  @IsIn(LENDER_STATUSES, {
    message: `status must be one of ${LENDER_STATUSES.join(', ')}`,
  })
  status?: LenderStatus;

  /**
   * Optional broker<->lender relationship tier (D-13/D-14). Defaults to 'none' (the
   * Lender model @default) when omitted. Validated against the SoT affinity tiers so
   * a typo is a 422, never a silent never-bonus.
   */
  @IsOptional()
  @IsIn(LENDER_AFFINITIES, {
    message: `affinity must be one of ${LENDER_AFFINITIES.join(', ')}`,
  })
  affinity?: LenderAffinity;
}

/**
 * UpdateLenderDto — the PATCH /lenders/:id body. A lender's mutable fields (apart
 * from criteria, which is its own versioned surface) are `status` (pause /
 * reactivate) and `affinity` (the broker<->lender relationship tier). Both are
 * OPTIONAL so a PATCH can change either independently; an empty PATCH is a no-op.
 */
export class UpdateLenderStatusDto {
  @IsOptional()
  @IsIn(LENDER_STATUSES, {
    message: `status must be one of ${LENDER_STATUSES.join(', ')}`,
  })
  status?: LenderStatus;

  /** Optional broker<->lender relationship tier (D-13/D-14). */
  @IsOptional()
  @IsIn(LENDER_AFFINITIES, {
    message: `affinity must be one of ${LENDER_AFFINITIES.join(', ')}`,
  })
  affinity?: LenderAffinity;
}
