// eligibility.adapter.spec.ts — Mode-A eligibility + risk-input adapters (Plan 06
// Task 1; Req 1, D-17, T-09-20/24). Stateless reuse of @23-street/risk-core pure fns,
// fail-closed, NO D-07 grace.

import { readFileSync } from 'fs';
import { join } from 'path';
import { EligibilityAdapter } from './eligibility.adapter';
import { RiskInputAdapter, DEFAULT_VOL } from './risk-input.adapter';
import type { ModeARequestDto } from './dto/mode-a.dto';
import {
  validModeAPortfolio,
  nakedShortCallPortfolio,
  type ModeAPortfolio,
} from '../../test/fixtures/portfolios';

/** The fixtures use snake_case keys that already match the DTO shape. */
function toDto(p: ModeAPortfolio): ModeARequestDto {
  return {
    subject_ref: p.subject_ref,
    positions: p.positions.map((pos) => ({
      ticker: pos.ticker,
      quantity: pos.quantity,
      value: pos.value,
      cost_basis: pos.cost_basis,
      type: pos.type,
      subtype: pos.subtype,
      option_contract: pos.option_contract as never,
      fixed_income: pos.fixed_income as never,
      market_identifier_code: pos.market_identifier_code,
      cfi_code: pos.cfi_code,
      is_cash_equivalent: pos.is_cash_equivalent,
    })),
  } as ModeARequestDto;
}

describe('EligibilityAdapter (stateless, reuse pure fns, no grace)', () => {
  const adapter = new EligibilityAdapter();

  it('resolves a valid diversified portfolio to an eligible outcome', () => {
    const outcome = adapter.toEligibility(toDto(validModeAPortfolio));
    expect(outcome.outcome).toBe('eligible');
    expect(outcome.engineInvoked).toBe(true);
  });

  it('resolves the naked-short-call fixture to a hard_reject — returned directly, NO grace pending state', () => {
    const outcome = adapter.toEligibility(toDto(nakedShortCallPortfolio));
    expect(outcome.outcome).toBe('hard_reject');
    // The naked-short-call hard_reject must surface directly — never the D-07
    // grace's pending state (Pitfall 7). The classifier recognises the lone short
    // call as either the named naked_short_call L4 strategy or, lacking a cover,
    // the lone_leg_no_cover special code — both are hard_reject and both deny.
    expect(outcome.outcome).not.toBe('pending_classification');
    const codes = outcome.reasonCodes.map((r) => r.code);
    expect(codes.some((c) => c === 'naked_short_call' || c === 'lone_leg_no_cover')).toBe(true);
    expect(outcome.reasonCodes.some((r) => r.severity === 'hard_reject')).toBe(true);
  });

  it('fails closed to classifier_error (not a throw) on a malformed position', () => {
    // A derivative with no option_contract and a null ticker is the kind of
    // structurally-broken holding the classifier can throw on; the adapter must
    // catch and return classifier_error, never propagate the throw.
    const broken: ModeARequestDto = {
      subject_ref: 'subj-broken',
      positions: [
        {
          ticker: null,
          quantity: -5,
          value: 100,
          cost_basis: null,
          type: 'derivative',
          subtype: 'option',
          // option_contract intentionally absent → classifier path may throw
          option_contract: null,
          fixed_income: null,
          market_identifier_code: null,
          cfi_code: null,
          is_cash_equivalent: false,
        },
      ],
    } as ModeARequestDto;

    let outcome;
    expect(() => {
      outcome = adapter.toEligibility(broken);
    }).not.toThrow();
    // It is either a clean classification (unclassifiable_security hard_reject) or
    // the fail-closed classifier_error — both are hard_reject-severity denials and
    // NEVER a pending_classification or a thrown error.
    expect(['classifier_error', 'hard_reject']).toContain(outcome!.outcome);
    expect(outcome!.outcome).not.toBe('pending_classification');
  });

  it('does NOT read any DB / eligibility history (no Prisma / grace surface in the source)', () => {
    const src = readFileSync(join(__dirname, 'eligibility.adapter.ts'), 'utf8');
    expect(src).toContain('@23-street/risk-core');
    expect(src).toContain('classifyHoldings');
    expect(src).not.toMatch(/PrismaService|portfolioHolding|eligibilityEvaluation|pending_classification/);
  });
});

describe('RiskInputAdapter (stateless DTO → RiskComputeInput)', () => {
  const adapter = new RiskInputAdapter();

  it('maps a valid equity portfolio to a non-empty RiskComputeHolding[]', () => {
    const input = adapter.toComputeInput(toDto(validModeAPortfolio));
    expect(input.holdings.length).toBe(validModeAPortfolio.positions.length);
    for (const h of input.holdings) {
      expect(typeof h.symbol).toBe('string');
      expect(h.marketValue).toBeGreaterThan(0);
      expect(h.vol).toBe(DEFAULT_VOL); // fixtures provide no vol → documented default
    }
  });

  it('routes cash-equivalent positions to cashValue, not the holdings universe', () => {
    const dto: ModeARequestDto = {
      subject_ref: 'subj-cash',
      positions: [
        {
          ticker: 'AAPL',
          quantity: 10,
          value: 2000,
          cost_basis: 1500,
          type: 'equity',
          subtype: 'common stock',
          option_contract: null,
          fixed_income: null,
          market_identifier_code: 'XNAS',
          cfi_code: null,
          is_cash_equivalent: false,
        },
        {
          ticker: null,
          quantity: 1,
          value: 5000,
          cost_basis: null,
          type: 'other',
          subtype: 'money market',
          option_contract: null,
          fixed_income: null,
          market_identifier_code: null,
          cfi_code: null,
          is_cash_equivalent: true,
        },
      ],
    } as ModeARequestDto;

    const input = adapter.toComputeInput(dto);
    expect(input.holdings.length).toBe(1);
    expect(input.cashValue).toBe(5000);
  });
});
