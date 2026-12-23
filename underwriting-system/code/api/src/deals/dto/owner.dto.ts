import {
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/**
 * OwnerDto — one PERSISTED business owner on the editable merchant record. Shared by BOTH the create
 * (intake) and update DTOs, so it lives in its own leaf module (no imports from create/update) to
 * avoid a circular DTO dependency.
 *
 * A company can have multiple owners (the record carries an array). Only the non-sensitive contact +
 * ownership fields live here. The SENSITIVE identity fields (ssn / dateOfBirth / homeAddress) are
 * DELIBERATELY ABSENT: the record contract surfaces them (GET returns them empty) but they are NEVER
 * stored at rest — the future application-parser is the only source that populates them at retrieval
 * (Phase 11 PII gate). Because the global ValidationPipe runs whitelist:true, any such key the client
 * sends is SILENTLY STRIPPED, so a sensitive value can never reach the database.
 */
/** The most owners one merchant record carries (a bound on the array, not a business rule). */
export const MAX_OWNERS = 20;

export class OwnerDto {
  @IsOptional()
  @IsString()
  @Length(0, 100)
  firstName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 100)
  lastName?: string;

  // Validate the email FORMAT only when a non-empty value is supplied, so clearing the field (or an
  // owner with no email yet) still saves, while a malformed address is rejected (422).
  @IsOptional()
  @ValidateIf((o: OwnerDto) => o.email !== undefined && o.email !== '')
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  phone?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  ownershipPct?: number;
}
