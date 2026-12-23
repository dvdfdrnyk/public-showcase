import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { ENTITY_TYPES, US_STATES, type EntityType } from './create-deal.dto';
import { MAX_OWNERS, OwnerDto } from './owner.dto';

export { OwnerDto } from './owner.dto';

/**
 * UpdateDealDto — the validated PATCH /deals/:id body for the Merchant Profile editing feature.
 *
 * EVERY field is OPTIONAL (PATCH semantics — the form may save a subset). The scalar business
 * identity fields update the existing Deal columns; `business` + `owners` are persisted into the
 * `record_details` JSON column. A malformed value is a 422 at the edge (the global ValidationPipe),
 * never a 500.
 *
 * SENSITIVE-PII INVARIANT: an owner's ssn / dateOfBirth / homeAddress are NOT modelled on OwnerDto.
 * The pipe runs `whitelist: true`, so any such key the client sends is SILENTLY STRIPPED here and
 * can never reach the database — the record contract surfaces those fields (GET returns them empty)
 * but the future application-parser is the ONLY source that ever populates them, and only at
 * retrieval (Phase 11 PII gate). This is enforced structurally, not by convention.
 */

/**
 * BusinessExtraDto — the editable business-record fields that have no scalar Deal column. Stored in
 * `record_details.business`. Free-form display values (kept as the user/parser formats them).
 */
export class BusinessExtraDto {
  @IsOptional()
  @IsString()
  @Length(0, 200)
  industryName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  businessStartDate?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  businessAddress?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  secondaryAddress?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  city?: string;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  zip?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  requestedAmount?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  useOfFunds?: string;
}

export class UpdateDealDto {
  // ── scalar business identity (the existing Deal columns; same validators as create, optional) ──
  @IsOptional()
  @IsString()
  @Length(1, 200)
  legalName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  dba?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2}-?\d{7}$/, { message: 'ein must be a valid EIN (NN-NNNNNNN)' })
  ein?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2,6}$/, { message: 'naics must be a 2-6 digit NAICS code' })
  naics?: string;

  @IsOptional()
  @IsIn(US_STATES, { message: 'state must be a valid US state/territory code' })
  state?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1200)
  timeInBusinessMonths?: number;

  @IsOptional()
  @IsIn(ENTITY_TYPES, { message: `entityType must be one of ${ENTITY_TYPES.join(', ')}` })
  entityType?: EntityType;

  // ── nested editable JSON record (record_details) ──
  @IsOptional()
  @ValidateNested()
  @Type(() => BusinessExtraDto)
  business?: BusinessExtraDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OWNERS)
  @ValidateNested({ each: true })
  @Type(() => OwnerDto)
  owners?: OwnerDto[];
}
