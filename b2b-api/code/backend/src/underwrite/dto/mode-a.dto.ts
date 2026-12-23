// mode-a.dto.ts — the Mode-A (raw holdings JSON, v1 DEFAULT) request DTO (D-17).
//
// Mode A is the v1 default input mode: the caller POSTs self-reported holdings as
// JSON. The DTO mirrors the full engine + Phase 5.1 eligibility input shape so the
// eligibility classifier + the compute engine both run from this one payload — the
// per-position ticker/quantity/value/cost_basis + security type + the 5.1a fields
// (subtype, option_contract, fixed_income, MIC, CFI, is_cash_equivalent).
//
// SECURITY (T-09-20 tampering / T-09-21 DoS): every field is class-validator
// constrained. Malformed input is rejected by the global ValidationPipe as a 422 —
// never a 500/stack trace. There is NO LONGER a hard `@ArrayMaxSize` cap on the
// positions array: a portfolio of 1..SYNC_POSITION_LIMIT (20) is underwritten
// synchronously; over SYNC_POSITION_LIMIT the controller transparently enqueues the
// request onto the async bulk lane (poll GET /v1/jobs/:id). The T-09-21 DoS backstop
// is now the 256KB body-size cap (main.ts MAX_BODY_BYTES → 413) + the global
// throttler. The opaque subject_ref is length/charset constrained and is NEVER PII
// (Req 8 — pseudonymous reference only).
//
// OpenAPI: @ApiProperty/@ApiPropertyOptional decorators populate the /docs request
// schema (the @nestjs/swagger CLI plugin is intentionally not used — it fails this
// codebase's AST transform; explicit decorators are the contained alternative).

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * LEGACY constant (documented, no longer a validation cap). Historically the
 * positions array was hard-capped at UNDERWRITE_MAX_POSITIONS (default 100) via
 * `@ArrayMaxSize`, rejecting an oversize array with a 422. That hard cap was
 * REMOVED (2026-06-17): the sync/async split is now governed by
 * SYNC_POSITION_LIMIT below, and the T-09-21 DoS backstop is the body-size cap +
 * throttler. Kept as a documented constant so any external import does not break.
 */
export const MAX_POSITIONS = Number(process.env.UNDERWRITE_MAX_POSITIONS ?? 100);

/**
 * Synchronous-compute position threshold (T-09-21 DoS, 2026-06-17). A portfolio of
 * 1..SYNC_POSITION_LIMIT positions is underwritten synchronously (inline tiered
 * report); a portfolio OVER this limit is transparently enqueued onto the async
 * bulk lane by the controller and the caller polls GET /v1/jobs/:id. Read from
 * UNDERWRITE_SYNC_POSITIONS at module-eval; default 20.
 */
export const SYNC_POSITION_LIMIT = Number(process.env.UNDERWRITE_SYNC_POSITIONS ?? 20);

/** The security types the engine + eligibility classifier understand (D-17). */
export const SECURITY_TYPES = ['equity', 'derivative', 'fixed income', 'other'] as const;

/** Option-contract sub-shape (5.1a) — present only for option positions. */
export class OptionContractDto {
  @ApiProperty({ enum: ['put', 'call'], example: 'call' })
  @IsIn(['put', 'call'])
  contract_type!: 'put' | 'call';

  @ApiProperty({ example: '2026-12-18', description: 'Option expiration (ISO date).' })
  @IsString()
  @Length(1, 32)
  expiration_date!: string;

  @ApiProperty({ example: 220 })
  @IsNumber()
  @Min(0)
  strike_price!: number;

  @ApiProperty({ example: 'AAPL' })
  @IsString()
  @Length(1, 16)
  underlying_security_ticker!: string;
}

/** Fixed-income sub-shape (5.1a) — present only for fixed-income positions. */
export class FixedIncomeDto {
  @ApiPropertyOptional({ example: '2030-01-31', nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  maturity_date?: string | null;

  @ApiPropertyOptional({ example: 1000, nullable: true })
  @IsOptional()
  @IsNumber()
  face_value?: number | null;
}

/**
 * A single self-reported position. Mirrors the eligibility.service.ts:169-188
 * field set (the 5.1a columns) so classifyHoldings can run on it directly.
 */
export class PositionDto {
  /** Ticker — nullable for option legs (the contract identifies the underlying). */
  @ApiPropertyOptional({
    example: 'AAPL',
    nullable: true,
    description: 'Ticker — nullable for option legs (the contract identifies the underlying).',
  })
  @IsOptional()
  @IsString()
  @Length(1, 16)
  @Matches(/^[A-Za-z0-9.\-]+$/, { message: 'ticker has invalid characters' })
  ticker?: string | null;

  /** Signed share/contract count (options: contracts × 100 per Plaid api.d.ts:24637). */
  @ApiProperty({
    example: 200,
    description: 'Signed share/contract count (options: contracts × 100; short = negative).',
  })
  @IsNumber()
  quantity!: number;

  /** Self-reported current USD market value. */
  @ApiProperty({ example: 36000, description: 'Self-reported current USD market value of the position.' })
  @IsNumber()
  value!: number;

  @ApiPropertyOptional({ example: 24000, nullable: true, description: 'Total cost basis (USD).' })
  @IsOptional()
  @IsNumber()
  cost_basis?: number | null;

  @ApiProperty({ enum: SECURITY_TYPES, example: 'equity' })
  @IsIn(SECURITY_TYPES as unknown as string[])
  type!: string;

  // ── Phase 5.1a eligibility fields (D-17) ──────────────────────────────────
  @ApiPropertyOptional({ example: 'common stock', nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  subtype?: string | null;

  @ApiPropertyOptional({ type: () => OptionContractDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => OptionContractDto)
  option_contract?: OptionContractDto | null;

  @ApiPropertyOptional({ type: () => FixedIncomeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => FixedIncomeDto)
  fixed_income?: FixedIncomeDto | null;

  /** Market Identifier Code (ISO 10383), e.g. XNAS / XNYS. */
  @ApiPropertyOptional({ example: 'XNAS', nullable: true, description: 'Market Identifier Code (ISO 10383).' })
  @IsOptional()
  @IsString()
  @Length(0, 8)
  market_identifier_code?: string | null;

  /** CFI code (ISO 10962). */
  @ApiPropertyOptional({ example: 'ESVUFR', nullable: true, description: 'CFI code (ISO 10962).' })
  @IsOptional()
  @IsString()
  @Length(0, 8)
  cfi_code?: string | null;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  is_cash_equivalent?: boolean;

  /**
   * Optional self-reported annualised volatility (decimal) for this position.
   * Live market-data sourcing is OUT of v1 Mode-A scope — values are
   * self-reported, so vol is either provided here or the documented default is
   * used by the risk-input adapter. (See risk-input.adapter.ts DEFAULT_VOL.)
   */
  @ApiPropertyOptional({
    example: 0.28,
    description: 'Optional self-reported annualised volatility (decimal); defaulted if omitted.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  vol?: number;
}

/**
 * The Mode-A underwrite request body.
 *
 * - subject_ref: opaque, length+charset constrained, NEVER PII (Req 8).
 * - positions: 1.. (no hard cap); 1..SYNC_POSITION_LIMIT underwritten synchronously,
 *   over the limit is transparently enqueued to the async bulk lane (poll GET
 *   /v1/jobs/:id). Body-size cap (main.ts) is the DoS backstop.
 * - cash_value: optional self-reported cash collateral (defaults to 0).
 */
export class ModeARequestDto {
  @ApiProperty({
    example: 'demo-subject-001',
    description: 'Opaque pseudonymous subject reference (alphanumerics . _ - : only) — NEVER PII.',
  })
  @IsString()
  @Length(1, 128)
  @Matches(/^[A-Za-z0-9._\-:]+$/, {
    message: 'subject_ref must be an opaque token (alphanumerics . _ - : only)',
  })
  subject_ref!: string;

  @ApiProperty({
    type: [PositionDto],
    description:
      `1..${SYNC_POSITION_LIMIT} positions are underwritten synchronously; over ` +
      `${SYNC_POSITION_LIMIT} is enqueued to the async bulk lane (poll GET /v1/jobs/:id).`,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PositionDto)
  positions!: PositionDto[];

  /** Self-reported cash collateral (USD). Optional; defaults to 0. */
  @ApiPropertyOptional({ example: 5000, description: 'Self-reported cash collateral (USD); defaults to 0.' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cash_value?: number;

  /** Optional previous-day utilisation (0..1) for the credit adjustment. */
  @ApiPropertyOptional({ example: 0.3, minimum: 0, maximum: 1, description: 'Previous-day utilisation (0..1).' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  prev_day_util?: number;
}
