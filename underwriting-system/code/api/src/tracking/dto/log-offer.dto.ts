import {
  IsIn,
  IsInt,
  IsNumber,
  IsString,
  Length,
  Min,
  ValidateIf,
} from 'class-validator';

/**
 * LogResponseDto — the validated manual-response intake (Plan 10-14, req 12). A logged
 * lender response is ONE of three shapes, discriminated by `responseType`:
 *
 *   - approved              — the lender approved (no terms required).
 *   - declined              — the lender declined; a `declineReason` is REQUIRED and recorded
 *                             on the timeline (req 12 acceptance: a declined response records
 *                             its reason).
 *   - offer                 — the lender extended an offer; the four offer terms
 *                             (amount / factorRate / termMonths / paymentCadence) are REQUIRED
 *                             and validated (the multi-offer comparison reads these — 10-15 FE).
 *
 * Every field is class-validator-constrained so a malformed body is a 422 (the global
 * ValidationPipe, errorHttpStatusCode UNPROCESSABLE_ENTITY), NEVER a 500 (T-10-61). The
 * conditional `@ValidateIf` mirrors the b2b-api discriminated-DTO discipline (D-04): the
 * offer terms are only validated when `responseType === 'offer'`, so an approved/declined
 * body needs none of them, but a negative amount on an offer body is a hard 422.
 *
 * The global pipe runs with `whitelist: true`, so any unlisted field is stripped — the body
 * cannot smuggle an orgId, a lenderId-override, or a server-assigned field (orgId comes from
 * the verified JWT; the lender + deal come from the route/body and are ownership-checked, D-19).
 */

/** The three logged-response shapes (req 12). */
export const RESPONSE_TYPES = ['approved', 'declined', 'offer'] as const;
export type ResponseType = (typeof RESPONSE_TYPES)[number];

/** The three offer payment cadences (mirrors the design-prompt screen 9 + the multi_offer fixture). */
export const PAYMENT_CADENCES = ['daily', 'weekly', 'monthly'] as const;
export type PaymentCadence = (typeof PAYMENT_CADENCES)[number];

export class LogResponseDto {
  /** Which lender this response is from (org-scoped + ownership-checked in the service). */
  @IsString()
  @Length(1, 200)
  lenderId!: string;

  /** approved | declined | offer — the response discriminator. */
  @IsIn(RESPONSE_TYPES, {
    message: `responseType must be one of ${RESPONSE_TYPES.join(', ')}`,
  })
  responseType!: ResponseType;

  /**
   * REQUIRED on a declined response (the timeline records WHY a lender declined, req 12
   * acceptance). Ignored on approved / offer.
   */
  @ValidateIf((o: LogResponseDto) => o.responseType === 'declined')
  @IsString()
  @Length(1, 500)
  declineReason?: string;

  /**
   * The offer principal in whole dollars. REQUIRED + non-negative on an offer. A negative
   * amount is a 422 (T-10-61), never a 500.
   */
  @ValidateIf((o: LogResponseDto) => o.responseType === 'offer')
  @IsInt()
  @Min(0)
  amount?: number;

  /** The offer factor rate (e.g. 1.32). REQUIRED + >= 1 on an offer (a factor below 1 is invalid). */
  @ValidateIf((o: LogResponseDto) => o.responseType === 'offer')
  @IsNumber()
  @Min(1)
  factorRate?: number;

  /** The offer term in months. REQUIRED + >= 1 on an offer. */
  @ValidateIf((o: LogResponseDto) => o.responseType === 'offer')
  @IsInt()
  @Min(1)
  termMonths?: number;

  /** daily | weekly | monthly. REQUIRED on an offer. */
  @ValidateIf((o: LogResponseDto) => o.responseType === 'offer')
  @IsIn(PAYMENT_CADENCES, {
    message: `paymentCadence must be one of ${PAYMENT_CADENCES.join(', ')}`,
  })
  paymentCadence?: PaymentCadence;
}
