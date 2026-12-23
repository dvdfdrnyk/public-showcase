// eligibility.adapter.ts — Mode-A DTO → Plaid-shape → @23-street/risk-core eligibility.
//
// STATELESS, NO D-07 GRACE (09-RESEARCH.md Pitfall 7, lines 404-407): unlike
// apps/api's EligibilityService (which reads portfolio holdings from the DB and
// applies the D-07 24h grace via prior-evaluation row history), the B2B
// Mode-A path is STATELESS. It builds the Plaid-shaped Holding[]/Security[]/
// AccountBase[] DIRECTLY from the request DTO (no DB read) and calls the SHARED
// pure classifyHoldings + evaluateEligibility from @23-street/risk-core. The D-07
// grace is DELIBERATELY OMITTED: a lone_leg_no_cover hard_reject returns DIRECTLY
// as a denial, and the grace "pending" outcome must NEVER surface on the B2B API
// (there is no evaluation-history row to anchor a grace window). The forbidden
// outcome token is asserted-absent from this source by the Task-1 grep gate.
//
// FAIL-CLOSED (mirrors eligibility.service.ts:209-242): the classify+gate call is
// wrapped in try/catch; on a thrown classifier error it returns a
// classifier_error outcome (REASON_CODES.classifier_error → hard_reject), logging
// ONLY structural counts (holdingCount/securityCount) — never raw holdings/tickers
// (T-09-24 information-disclosure mitigation).

import { Injectable, Logger } from '@nestjs/common';
import {
  classifyHoldings,
  evaluateEligibility,
  REASON_CODES,
  SEVERITY_BY_CODE,
  type EligibilityOutcome,
  type RefreshTrigger,
} from '@23-street/risk-core';
import type { Holding, Security as PlaidSecurity, AccountBase } from 'plaid';
import type { ModeARequestDto, PositionDto } from './dto/mode-a.dto';

/**
 * The stateless refresh trigger for the B2B sync path. The pure gate ignores
 * refreshTrigger (it is stateless), but the signature requires a value — 'on_demand'
 * reflects a caller-initiated synchronous underwrite. It is NOT DB-derived.
 */
const STATELESS_REFRESH_TRIGGER: RefreshTrigger = 'on_demand';

/** Single synthetic account — the B2B caller submits one consolidated portfolio. */
const SYNTHETIC_ACCOUNT_ID = 'mode-a-account';

@Injectable()
export class EligibilityAdapter {
  private readonly logger = new Logger(EligibilityAdapter.name);

  /**
   * Build Plaid-shaped inputs from the Mode-A DTO and run the shared pure
   * classifier + gate, fail-closed. Returns the EligibilityOutcome (never throws
   * for a classifier fault — that becomes classifier_error).
   */
  toEligibility(dto: ModeARequestDto): EligibilityOutcome {
    const { holdings, securities, accounts } = this.buildPlaidShape(dto.positions);

    try {
      const classification = classifyHoldings(holdings, securities, accounts);
      return evaluateEligibility(classification, STATELESS_REFRESH_TRIGGER);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'unknown classifier error';
      // PII-redacted: ONLY structural counts + errMsg (never raw holdings/tickers).
      this.logger.error(
        { errMsg, holdingCount: holdings.length, securityCount: securities.length },
        'classifier_error fail-closed (stateless Mode-A)',
      );
      return {
        outcome: 'classifier_error',
        reasonCodes: [
          {
            code: REASON_CODES.classifier_error,
            tier: 'unknown',
            section: 'A',
            severity: SEVERITY_BY_CODE.classifier_error,
            position_ids: [],
            detected_at: new Date().toISOString(),
          },
        ],
        engineInvoked: false,
        errorMessage: errMsg,
      };
    }
  }

  /**
   * Map the DTO positions to Plaid Holding[]/Security[]/AccountBase[] (the
   * eligibility.service.ts:142-198 shape). One synthetic account; each position
   * gets a synthetic security_id so the classifier's account-scoped grouping works.
   */
  private buildPlaidShape(positions: PositionDto[]): {
    holdings: Holding[];
    securities: PlaidSecurity[];
    accounts: AccountBase[];
  } {
    const holdings: Holding[] = [];
    const securities: PlaidSecurity[] = [];

    positions.forEach((p, i) => {
      const securityId = `mode-a-sec-${i}`;
      const quantity = p.quantity;
      const institutionValue = p.value;
      const institutionPrice = quantity !== 0 ? p.value / Math.abs(quantity) : null;

      holdings.push({
        account_id: SYNTHETIC_ACCOUNT_ID,
        security_id: securityId,
        quantity,
        institution_value: institutionValue,
        institution_price: institutionPrice,
        cost_basis: p.cost_basis ?? null,
        iso_currency_code: 'USD',
        unofficial_currency_code: null,
        vested_quantity: null,
        vested_value: null,
        institution_price_as_of: null,
      } as Holding);

      securities.push({
        security_id: securityId,
        ticker_symbol: p.ticker ?? null,
        cusip: null,
        isin: null,
        name: null,
        type: p.type,
        subtype: p.subtype ?? null, // 5.1a
        option_contract: (p.option_contract ?? null) as unknown as PlaidSecurity['option_contract'], // 5.1a
        fixed_income: (p.fixed_income ?? null) as unknown as PlaidSecurity['fixed_income'], // 5.1a
        iso_currency_code: 'USD',
        unofficial_currency_code: null,
        market_identifier_code: p.market_identifier_code ?? null, // 5.1a
        cfi_code: p.cfi_code ?? null, // 5.1a
        is_cash_equivalent: p.is_cash_equivalent ?? false, // 5.1a
        close_price: institutionPrice,
        close_price_as_of: null,
      } as PlaidSecurity);
    });

    const accounts: AccountBase[] = [
      {
        account_id: SYNTHETIC_ACCOUNT_ID,
        type: 'investment',
        subtype: 'brokerage',
      } as AccountBase,
    ];

    return { holdings, securities, accounts };
  }
}
