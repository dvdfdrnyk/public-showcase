// mode-c.dto.ts — the Mode C (delegated Plaid access token) request DTO (D-19).
//
// Mode C accepts a caller-supplied Plaid access_token the subscriber already holds.
// The server pulls holdings with it (investmentsHoldingsGet), runs the SAME compute
// path, and returns a tiered report inline (sync). Plaid-verified provenance →
// connected_12pct.
//
// SECURITY (T-09-35 token-handoff / info-disclosure): the access_token is validated
// server-side (length/charset/prefix) and is NEVER echoed in the response, logged,
// or persisted — it is used only for the one server-side holdings pull and then
// discarded with the rest of the raw input (Req 8). The opaque subject_ref keys the
// persisted report (NEVER PII).

import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

export class ModeCRequestDto {
  @ApiProperty({
    example: 'demo-subject-002',
    description: 'Opaque pseudonymous subject reference (alphanumerics . _ - : only) — NEVER PII.',
  })
  @IsString()
  @Length(1, 128)
  @Matches(/^[A-Za-z0-9._\-:]+$/, {
    message: 'subject_ref must be an opaque token (alphanumerics . _ - : only)',
  })
  subject_ref!: string;

  /**
   * A caller-supplied Plaid access token (e.g. access-sandbox-...). Validated for
   * shape only; the live Plaid call rejects an invalid/expired/foreign token. Never
   * echoed/logged/persisted (T-09-35).
   */
  @ApiProperty({
    example: 'access-sandbox-REPLACE-ME',
    description: 'Caller-supplied Plaid access token; used once server-side, never echoed, logged or stored.',
  })
  @IsString()
  @Length(8, 256)
  @Matches(/^access-[A-Za-z0-9-]+$/, {
    message: 'accessToken must be a Plaid access token',
  })
  accessToken!: string;
}
