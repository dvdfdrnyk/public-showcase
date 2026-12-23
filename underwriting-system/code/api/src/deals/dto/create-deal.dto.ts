import { Type } from 'class-transformer';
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
import { MAX_OWNERS, OwnerDto } from './owner.dto';

/**
 * CreateDealDto — the validated new-deal intake payload (Plan 10-06, req 4,
 * T-10-30). Reimplemented standalone from the b2b-api mode-a.dto class-validator
 * discipline (D-04 — no import).
 *
 * EVERY field is constrained so a malformed body is rejected by the global
 * ValidationPipe as a 422, never a 500 / stack trace. The DTO captures the
 * merchant personal info and the business identity (req 4: legal name, DBA, EIN,
 * NAICS, state, time-in-business, entity type). The whole DTO is also persisted
 * as the merchantInfo Json blob on the Deal row so nothing is silently dropped.
 */

/** The entity types the intake form (and the criteria/match engine) understands. */
export const ENTITY_TYPES = ['LLC', 'Corp', 'SoleProp', 'Partnership'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/** US states + DC + territories — @IsIn rejects a typo/free-text state at the edge. */
export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
  'DC', 'PR', 'VI', 'GU', 'AS', 'MP',
] as const;

export class CreateDealDto {
  // ── merchant personal info ────────────────────────────────────────────────
  @IsString()
  @Length(1, 200)
  merchantName!: string;

  /** Ownership percentage 0-100 (optional — not always supplied at intake). */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  ownershipPct?: number;

  /** A self-reported FICO if the broker has it (optional). */
  @IsOptional()
  @IsInt()
  @Min(300)
  @Max(850)
  ficoIfProvided?: number;

  // ── business identity ─────────────────────────────────────────────────────
  @IsString()
  @Length(1, 200)
  legalName!: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  dba?: string;

  /**
   * EIN — two digits, an OPTIONAL hyphen, then seven digits (e.g. 12-3456789 or
   * 123456789). A malformed EIN is a 422 at the edge (T-10-30 input validation).
   */
  @IsString()
  @Matches(/^\d{2}-?\d{7}$/, {
    message: 'ein must be a valid EIN (NN-NNNNNNN)',
  })
  ein!: string;

  /** NAICS industry code (2-6 digits). */
  @IsString()
  @Matches(/^\d{2,6}$/, { message: 'naics must be a 2-6 digit NAICS code' })
  naics!: string;

  @IsIn(US_STATES, { message: 'state must be a valid US state/territory code' })
  state!: string;

  @IsInt()
  @Min(0)
  @Max(1200)
  timeInBusinessMonths!: number;

  @IsIn(ENTITY_TYPES, {
    message: `entityType must be one of ${ENTITY_TYPES.join(', ')}`,
  })
  entityType!: EntityType;

  // ── owners (optional; the editable multi-owner record persisted at intake) ──
  // The non-sensitive owner fields captured on New Deal. Persisted into record_details.owners by
  // the service so a new deal carries its owners from creation. SENSITIVE identity (ssn / dob /
  // home address) is NOT modelled on OwnerDto and is stripped by the whitelist (Phase 11 PII).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OWNERS)
  @ValidateNested({ each: true })
  @Type(() => OwnerDto)
  owners?: OwnerDto[];
}
