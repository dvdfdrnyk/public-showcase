// Wave-0 anchor — Mode A turned GREEN by Plan 06; Modes B/C remain Plan 09.
// See 09-VALIDATION.md test map (Req 1, T-09-20/24).
//
// The exhaustive Mode-A eligibility/adapter assertions live in
// eligibility.adapter.spec.ts; this anchor proves the Mode-A behavior contract
// (raw-holdings adapter, fail-closed, no grace; naked-short → denied) at the
// test-map path while leaving the B/C provenance assertion as a Plan-09 todo.

import { EligibilityAdapter } from './eligibility.adapter';
import {
  validModeAPortfolio,
  nakedShortCallPortfolio,
  type ModeAPortfolio,
} from '../../test/fixtures/portfolios';
import type { ModeARequestDto } from './dto/mode-a.dto';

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

describe('underwrite modes (A raw / B hosted-link / C delegated) [Plan 06/09]', () => {
  const adapter = new EligibilityAdapter();

  it('Mode A: raw-holdings eligibility adapter, fail-closed, no grace', () => {
    const outcome = adapter.toEligibility(toDto(validModeAPortfolio));
    expect(outcome.outcome).toBe('eligible');
    // Stateless: never a grace "pending" outcome.
    expect(outcome.outcome).not.toBe('pending_classification');
  });

  it('Mode A: naked-short-call portfolio → decision_status denied (hard_reject)', () => {
    const outcome = adapter.toEligibility(toDto(nakedShortCallPortfolio));
    expect(outcome.outcome).toBe('hard_reject');
  });

  it('Modes B/C: Plaid-verified provenance → connected_12pct APR tier (1200 bps)', async () => {
    // The shared underwriteFromPortfolio path stamps apr_tier/apr_bps from the
    // provenance arg ONLY (D-18). Assert the connected provenance persists
    // connected_12pct / 1200 (vs Mode A's unconnected_30pct / 3000) by capturing the
    // ReportsRepository.create payload.
    let created: Record<string, unknown> | undefined;
    const reports = { create: jest.fn(async (input: Record<string, unknown>) => {
      created = input;
      return { id: 'rpt_1', ...input };
    }) } as never;
    const audit = { record: jest.fn(async () => undefined) } as never;
    const metering = { increment: jest.fn() } as never;
    const riskInput = {
      toComputeInput: () => ({ holdings: [], cashValue: 100_000 }),
    } as never;

    const { UnderwriteService } = await import('./underwrite.service');
    const svc = new UnderwriteService(adapter, riskInput, reports, audit, metering);

    const principal = {
      accountId: 'acct_1',
      env: 'sandbox' as const,
      outputTier: 'full' as const,
      rateTier: 'full' as const,
      apiKeyId: 'key_1',
    };

    await svc.underwriteFromPortfolio(toDto(validModeAPortfolio), principal, 'connected_12pct');
    expect(created).toBeDefined();
    expect(created!.aprTier).toBe('connected_12pct');
    expect(created!.aprBps).toBe(1200);

    created = undefined;
    await svc.underwriteFromPortfolio(toDto(validModeAPortfolio), principal, 'unconnected_30pct');
    expect(created!.aprTier).toBe('unconnected_30pct');
    expect(created!.aprBps).toBe(3000);
  });
});
