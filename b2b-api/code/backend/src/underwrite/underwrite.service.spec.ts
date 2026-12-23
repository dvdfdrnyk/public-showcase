// underwrite.service.spec.ts — Mode-A sync underwrite (Plan 06 Task 2;
// Req 1/2/8/11, D-18/29, T-09-23/25/34).
//
// Real eligibility + risk-input adapters (so the engine + gate actually run on the
// fixtures); mocked ReportsRepository / AuditService / MeteringService so we can
// assert: persisted shape (no raw positions, Req 8), exactly one audit row + one
// meter increment per underwrite (Req 9/11), decision_status (approved / denied on
// hard_reject / denied on floor breach, D-18), apr_tier unconnected_30pct (D-18),
// and reason_codes present in storage but absent from a base-tier serialization
// (D-29 tier gating).

import { UnderwriteService } from './underwrite.service';
import { EligibilityAdapter } from './eligibility.adapter';
import { RiskInputAdapter } from './risk-input.adapter';
import type { ReportsRepository } from '../reports/reports.repository';
import type { AuditService } from '../audit/audit.service';
import type { MeteringService } from '../metering/metering.service';
import type { ApiKeyPrincipal } from '../auth/api-key.decorator';
import type { ModeARequestDto } from './dto/mode-a.dto';
import {
  validModeAPortfolio,
  nakedShortCallPortfolio,
  type ModeAPortfolio,
} from '../../test/fixtures/portfolios';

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

const basePrincipal: ApiKeyPrincipal = {
  accountId: 'acct-1',
  env: 'sandbox',
  outputTier: 'base',
  rateTier: 'base',
  apiKeyId: 'key-1',
};

const fullPrincipal: ApiKeyPrincipal = { ...basePrincipal, outputTier: 'full' };

interface Mocks {
  service: UnderwriteService;
  create: jest.Mock;
  record: jest.Mock;
  increment: jest.Mock;
  lastCreateArg: () => Record<string, unknown>;
}

function build(): Mocks {
  // create echoes back a persisted row (id assigned) so the serializer can run.
  const create = jest.fn(async (input: Record<string, unknown>) => ({
    id: 'report-uuid-1',
    ...input,
  }));
  const record = jest.fn(async () => undefined);
  const increment = jest.fn(() => ({ simulatedCostUsd: 0, breakdown: {} }));

  const reports = { create } as unknown as ReportsRepository;
  const audit = { record } as unknown as AuditService;
  const metering = { increment } as unknown as MeteringService;

  const service = new UnderwriteService(
    new EligibilityAdapter(),
    new RiskInputAdapter(),
    reports,
    audit,
    metering,
  );

  return {
    service,
    create,
    record,
    increment,
    lastCreateArg: () => create.mock.calls[create.mock.calls.length - 1][0],
  };
}

describe('UnderwriteService.underwriteModeA', () => {
  const origFloor = process.env.UNDERWRITE_CREDIT_FLOOR_USD;
  afterEach(() => {
    if (origFloor === undefined) delete process.env.UNDERWRITE_CREDIT_FLOOR_USD;
    else process.env.UNDERWRITE_CREDIT_FLOOR_USD = origFloor;
  });

  it('approves a valid portfolio above floor: apr_tier unconnected_30pct, one audit + one meter, no raw positions persisted', async () => {
    process.env.UNDERWRITE_CREDIT_FLOOR_USD = '0';
    const m = build();
    const report = await m.service.underwriteModeA(toDto(validModeAPortfolio), fullPrincipal);

    expect(report.decision_status).toBe('approved');
    expect(report.apr_tier).toBe('unconnected_30pct');
    expect(report.apr_bps).toBe(3000);

    // Exactly one audit row + one meter increment.
    expect(m.record).toHaveBeenCalledTimes(1);
    expect(m.increment).toHaveBeenCalledTimes(1);
    expect(m.increment.mock.calls[0][0]).toMatchObject({
      apiKeyId: 'key-1',
      isUnderwrite: true,
      endpoint: 'POST /v1/underwrite',
    });

    // Req 8: the persisted report carries inputs_summary, NOT the raw positions.
    const persisted = m.lastCreateArg();
    expect(persisted.inputsSummary).toMatchObject({
      positionCount: validModeAPortfolio.positions.length,
    });
    expect((persisted.inputsSummary as { totalValue: number }).totalValue).toBeGreaterThan(0);
    expect(persisted.positions).toBeUndefined();
    // The raw-INPUT portfolio is never written. The Phase-9 analytics blob does
    // surface ONE derived ticker (concentration.max_ticker — the largest-weight
    // position, an OUTPUT of the concentration math, not the raw holdings list),
    // so the old blanket `"ticker"` substring ban no longer applies. Assert the
    // RAW-INPUT SIGNATURE is absent instead: the per-position DTO carries
    // quantity / cost_basis / option_contract keys that the analytics blob never
    // does — their presence would mean the raw holdings leaked.
    const serialized = JSON.stringify(persisted);
    expect(serialized).not.toContain('"quantity"');
    expect(serialized).not.toContain('"cost_basis"');
    expect(serialized).not.toContain('"option_contract"');
    expect(serialized).not.toContain('"is_cash_equivalent"');
  });

  it('captures + surfaces the Phase-9 analytics (F1 portfolio_value / P1 var / P2 concentration) on an approved full-tier underwrite', async () => {
    process.env.UNDERWRITE_CREDIT_FLOOR_USD = '0';
    const m = build();
    const report = await m.service.underwriteModeA(toDto(validModeAPortfolio), fullPrincipal);

    // F1 — portfolio_value is a first-class field (the submitted total).
    const submittedTotal = validModeAPortfolio.positions.reduce((s, p) => s + p.value, 0);
    expect(report.portfolio_value).toBe(submittedTotal);

    // P1 — VaR/CVaR across all three methods + ES99 (the previously-discarded values).
    expect(report.var).toBeTruthy();
    expect(report.var!.parametric.es99).toBeGreaterThan(0);
    expect(report.var!.parametric.v99).toBeGreaterThan(report.var!.parametric.v95);
    expect(report.var!.monte_carlo.v99).toBeGreaterThan(0);
    expect(report.var!.historical).toBeTruthy();
    expect(typeof report.var!.parametric.port_vol_ann).toBe('number');

    // P2 — concentration (HHI / Effective N / max weight + ticker / component VaR).
    expect(report.concentration).toBeTruthy();
    expect(report.concentration!.hhi).toBeGreaterThan(0);
    expect(report.concentration!.effective_n).toBeGreaterThan(0);
    expect(report.concentration!.max_weight).toBeGreaterThan(0);
    expect(report.concentration!.max_ticker.length).toBeGreaterThan(0);

    // DEP-1 — the analytics blob is persisted (derived OUTPUT, not raw input). The
    // raw positions are STILL absent (Req 8) — no ticker leaks through the blob.
    const persisted = m.lastCreateArg();
    expect(persisted.analytics).toBeTruthy();
    expect((persisted.analytics as { portfolio_value: number }).portfolio_value).toBe(submittedTotal);
    expect(persisted.positions).toBeUndefined();
  });

  it('gates the Phase-9 analytics by tier: base sees portfolio_value but NOT var/concentration', async () => {
    process.env.UNDERWRITE_CREDIT_FLOOR_USD = '0';
    const m = build();
    const report = await m.service.underwriteModeA(toDto(validModeAPortfolio), basePrincipal);
    // F1 is base/Free; P1/P2 are full/top-Paid (provisional placement).
    expect(report.portfolio_value).toBeGreaterThan(0);
    expect(report.var).toBeUndefined();
    expect(report.concentration).toBeUndefined();
  });

  it('denial path persists NULL analytics (no compute ran) — base-tier portfolio_value still 0-or-present', async () => {
    const m = build();
    await m.service.underwriteModeA(toDto(nakedShortCallPortfolio), fullPrincipal);
    const persisted = m.lastCreateArg();
    // Ineligible → no runRiskCompute → analytics omitted/null.
    expect(persisted.analytics ?? null).toBeNull();
  });

  it('denies a hard_reject portfolio: reason_codes persisted but ABSENT from a base-tier serialize; still meters once', async () => {
    const m = build();
    const report = await m.service.underwriteModeA(toDto(nakedShortCallPortfolio), basePrincipal);

    expect(report.decision_status).toBe('denied');
    expect(m.increment).toHaveBeenCalledTimes(1);
    expect(m.record).toHaveBeenCalledTimes(1);

    // reason_codes ARE persisted...
    const persisted = m.lastCreateArg();
    expect((persisted.reasonCodes as string[]).length).toBeGreaterThan(0);
    // ...but a base-tier serialization (the returned report) does NOT expose them (D-29).
    expect(report.reason_codes).toBeUndefined();
  });

  it('denies a hard_reject at full tier: reason_codes ARE exposed (D-29 full-tier gate)', async () => {
    const m = build();
    const report = await m.service.underwriteModeA(toDto(nakedShortCallPortfolio), fullPrincipal);
    expect(report.decision_status).toBe('denied');
    expect(Array.isArray(report.reason_codes)).toBe(true);
    expect((report.reason_codes as string[]).length).toBeGreaterThan(0);
  });

  it('denies when the computed limit is below the configurable floor; meters once', async () => {
    // An unreachably high floor forces a floor-breach denial on an otherwise-eligible portfolio.
    process.env.UNDERWRITE_CREDIT_FLOOR_USD = '1000000000';
    const m = build();
    const report = await m.service.underwriteModeA(toDto(validModeAPortfolio), basePrincipal);

    expect(report.decision_status).toBe('denied');
    expect(report.apr_tier).toBe('unconnected_30pct');
    expect(m.increment).toHaveBeenCalledTimes(1);
    expect(m.record).toHaveBeenCalledTimes(1);
  });
});
