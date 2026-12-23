// mode-b.dto.ts — the Mode B (Plaid Hosted Link) request DTO (D-19).
//
// Mode B accepts ONLY an opaque subject_ref. The endpoint mints a Hosted Link and
// returns the hosted URL; the consumer connects their brokerage in Plaid's hosted
// UI; the report is produced ASYNCHRONOUSLY by the verified SESSION_FINISHED
// webhook and retrievable by subject_ref / report id. No portfolio is submitted
// here — the holdings come from Plaid (Plaid-verified provenance → connected_12pct).
//
// subject_ref is opaque, length+charset constrained, NEVER PII (Req 8 / D-10) —
// the same constraint as Mode A.

import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

export class ModeBRequestDto {
  @ApiProperty({
    example: 'demo-subject-003',
    description: 'Opaque pseudonymous subject reference (alphanumerics . _ - : only) — NEVER PII.',
  })
  @IsString()
  @Length(1, 128)
  @Matches(/^[A-Za-z0-9._\-:]+$/, {
    message: 'subject_ref must be an opaque token (alphanumerics . _ - : only)',
  })
  subject_ref!: string;
}
