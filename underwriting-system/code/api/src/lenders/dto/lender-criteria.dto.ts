import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { US_STATES } from '../../deals/dto/create-deal.dto';

/**
 * LenderCriteriaDto — the STRUCTURED criteria questionnaire (Plan 10-10, req 9,
 * D-17). This is the locked criteria-intake shape: every field is a closed-ended
 * dropdown / scale / numeric / enum / constrained list. There is NO free-text
 * "describe your box" field and there is NO LLM and NO PDF parse anywhere in this
 * spine — the design-prompt's "parse the uploaded criteria sheet" convenience is a
 * refinement-wave-only affordance (10-17, optional, never auto-activates, never an
 * external LLM per the locks). D-17 makes the questionnaire the source of truth.
 *
 * THE 10-11 CONTRACT: the matching engine (next wave) reads exactly these fields
 * off the active LenderCriteriaVersion.criteria Json — knockout rules
 * (restrictedIndustries / restrictedStates / maxExistingPositions /
 * minMonthlyRevenue / minTimeInBusinessMonths / ficoFloor / maxNegativeDays /
 * nsfTolerance / advanceSize range / minAverageDailyBalance) then a fit score.
 * Do NOT rename a field without updating 10-11. The questionnaire mirrors
 * design-prompt screen 8 (the criteria editor fields) one-for-one.
 *
 * Every field is class-validator constrained so a malformed criteria payload is a
 * 422 at the edge (global ValidationPipe), never a 500.
 */
export class LenderCriteriaDto {
  /** Minimum true monthly revenue the merchant must clear (USD). */
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minMonthlyRevenue!: number;

  /** Minimum time in business, in months. */
  @IsInt()
  @Min(0)
  @Max(1200)
  minTimeInBusinessMonths!: number;

  /** FICO floor (a self-reported / provided FICO). 0 = no FICO requirement. */
  @IsInt()
  @Min(0)
  @Max(850)
  ficoFloor!: number;

  /**
   * Restricted industries — a list of NAICS codes the lender will NOT fund. A
   * deal whose NAICS matches is knocked out (10-11). Each entry is a 2-6 digit
   * NAICS code; the list is capped to bound the payload.
   */
  @IsArray()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  @Matches(/^\d{2,6}$/, {
    each: true,
    message: 'restrictedIndustries entries must be 2-6 digit NAICS codes',
  })
  restrictedIndustries!: string[];

  /**
   * Restricted states — US state/territory codes the lender will NOT fund. Each
   * entry must be a valid US state/territory code (the same closed set the deal
   * intake uses) so a typo is a 422, never a silent never-match.
   */
  @IsArray()
  @ArrayMaxSize(US_STATES.length)
  @IsIn(US_STATES, {
    each: true,
    message: 'restrictedStates entries must be valid US state/territory codes',
  })
  restrictedStates!: string[];

  /** Maximum number of EXISTING MCA positions the lender tolerates. */
  @IsInt()
  @Min(0)
  @Max(100)
  maxExistingPositions!: number;

  /**
   * Position appetite — which advance position the lender will take: 1st, 2nd or
   * 3rd. A closed scale (1 | 2 | 3); anything else is a 422 (the plan's named
   * acceptance: positionAppetite out of 1st-3rd -> 422).
   */
  @IsIn([1, 2, 3], { message: 'positionAppetite must be 1, 2 or 3 (1st-3rd)' })
  positionAppetite!: 1 | 2 | 3;

  /** Maximum negative days across the statement window the lender tolerates. */
  @IsInt()
  @Min(0)
  @Max(366)
  maxNegativeDays!: number;

  /** NSF tolerance — maximum NSF count the lender tolerates. */
  @IsInt()
  @Min(0)
  @Max(1000)
  nsfTolerance!: number;

  /** Minimum advance the lender will write (USD) — the low end of its range. */
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  advanceSizeMin!: number;

  /** Maximum advance the lender will write (USD) — the high end of its range. */
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  advanceSizeMax!: number;

  /** Minimum average daily balance the merchant must hold (USD). */
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  minAverageDailyBalance!: number;

  /**
   * Per-lender advance multiple (§12, D-07) — the lender's supportable advance as a multiple of
   * the merchant's true monthly revenue (e.g. 1.2 = 1.2x monthly revenue), clamped at sizing time
   * into [advanceSizeMin, advanceSizeMax]. Extends the 10-10 structured questionnaire. A sane
   * non-integer range (0.1..3.0); the api-tier DEFAULT_ADVANCE_MULTIPLE (scoring.config.ts)
   * applies when a save omits it. Keep this field in lockstep with types.ts LenderCriteria — see
   * the 10-11-contract comment above; do NOT rename without updating 10-11.
   */
  @IsNumber()
  @Min(0.1)
  @Max(3.0)
  advanceMultiple!: number;

  /**
   * Stipulations the lender requires before funding — its "required package contents" (the closing
   * document checklist). NOT a matching field (the 10-11 engine ignores it); it rides on the criteria
   * version so each lender's list is per-lender and versioned. Surfaced per selected lender on
   * Submissions and collected on Closing. Optional; an omitted save leaves the lender with none.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 120, { each: true })
  requiredPackageContents?: string[];
}

/**
 * SaveCriteriaDto — the PUT /lenders/:id/criteria body. Carries the structured
 * criteria questionnaire and an OPTIONAL per-lender fit `weights` map (D-13). The
 * fit-score FORMULA that consumes the weights is 10-11; here we only persist
 * sane, validated weights alongside the criteria version so the matching engine
 * has them. Weights are a small map of named knobs (0..1 each); the service
 * supplies sane defaults when omitted so a v1 save never has to specify them.
 */
export class CriteriaWeightsDto {
  @IsOptional()
  @IsInt({ message: 'weight values are integer basis points (0..100)' })
  @Min(0)
  @Max(100)
  revenue?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  timeInBusiness?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  fico?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  positions?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  averageDailyBalance?: number;
}

export class SaveCriteriaDto {
  @ValidateNested()
  @Type(() => LenderCriteriaDto)
  criteria!: LenderCriteriaDto;

  /** Optional per-lender fit weights (D-13). Defaulted by the service if omitted. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CriteriaWeightsDto)
  weights?: CriteriaWeightsDto;
}
