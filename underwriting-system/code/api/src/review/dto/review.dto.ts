import { ArrayMaxSize, IsArray, IsOptional, IsString, Length } from 'class-validator';

/**
 * Review-surface DTOs (Plan 10-13, req 11). Every field is class-validator-constrained so a
 * malformed body is a 422 (the global ValidationPipe), never a 500. The global pipe runs with
 * `whitelist: true`, so any unlisted field is stripped — the body cannot smuggle an orgId or a
 * server-assigned field (orgId always comes from the verified JWT, never the body — D-19).
 */

/** PATCH /review/:dealId/assign — set the assignee on a deal. */
export class AssignDto {
  @IsString()
  @Length(1, 200)
  assignedRepId!: string;
}

/** POST /deals/:id/email-body — build the addressed (unsent) email body for a lender. */
export class EmailBodyDto {
  @IsString()
  @Length(1, 200)
  lenderId!: string;
}

/** POST /deals/:id/send — send (record only) to the selected lender(s). */
export class SendDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 200, { each: true })
  @IsOptional()
  lenderIds?: string[];
}
