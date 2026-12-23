import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PortfolioService } from '../portfolio.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PLAID_CLIENT } from '../plaid/plaid-client.provider';
import { PlaidSecretsService } from '../secrets/plaid-secrets.service';
import { RiskInputAdapter } from '../../risk-engine/risk-input.adapter';
import {
  MULTI_ACCOUNT_ENTRY,
  expectedAggregatedHoldingsCount,
} from '../../dev/seed-roster';
import {
  buildOptionSecurity,
  buildFixedIncomeSecurity,
  buildAdrSecurity,
} from './fixtures/plaid-responses';

/**
 * Phase 5.1a — integration spec covering the upsertSecurities orchestration
 * across a heterogeneous Plaid Security[] (option + bond + ADR simultaneously).
 *
 * Per D-08 of 5.1a-CONTEXT.md: asserts all 6 new columns are populated correctly
 * on each of the 3 resulting `Security` rows.
 *
 * Implementation note: this spec captures upsert calls via a jest-mocked
 * PrismaService rather than hitting a live DB. A future Phase 4 follow-up can
 * promote this to a testcontainers-backed round trip when DB-bootstrapping
 * infrastructure lands.
 */
describe('PortfolioService — integration: heterogeneous securities round-trip (D-08)', () => {
  it('persists option_contract + fixed_income + ADR fields across 3-fixture upsert call', async () => {
    const upsertCalls: any[] = [];
    const upsertMock = jest.fn((args: any) => {
      upsertCalls.push(args);
      return Promise.resolve({ id: `row-${args.create.plaidSecurityId}` });
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        PortfolioService,
        { provide: PLAID_CLIENT, useValue: {} },
        { provide: PrismaService, useValue: { security: { upsert: upsertMock } } },
        { provide: PlaidSecretsService, useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();
    const service = moduleRef.get(PortfolioService);

    const securities = [buildOptionSecurity(), buildFixedIncomeSecurity(), buildAdrSecurity()];
    const idMap = await (service as any).upsertSecurities(securities);

    // 3 upserts performed in fixture order
    expect(upsertMock).toHaveBeenCalledTimes(3);
    expect(upsertCalls).toHaveLength(3);

    // idMap is built: plaid_security_id -> row id
    expect(idMap.get('sec_option_aapl_call')).toBe('row-sec_option_aapl_call');
    expect(idMap.get('sec_treasury_tips_2030')).toBe('row-sec_treasury_tips_2030');
    expect(idMap.get('sec_baba_adr')).toBe('row-sec_baba_adr');

    // Call 0: option — option_contract populated, fixed_income = JsonNull
    const optCall = upsertCalls[0];
    expect(optCall.create.subtype).toBe('option');
    expect(optCall.create.optionContract).toEqual({
      contract_type: 'call',
      expiration_date: '2026-12-19',
      strike_price: 200,
      underlying_security_ticker: 'AAPL',
    });
    expect(optCall.create.fixedIncome).toBe(Prisma.JsonNull);
    expect(optCall.create.marketIdentifierCode).toBe('XCBO');
    expect(optCall.create.cfiCode).toBe('OCASPS');
    expect(optCall.create.isCashEquivalent).toBe(false);

    // Call 1: bond — fixed_income populated, option_contract = JsonNull
    const bondCall = upsertCalls[1];
    expect(bondCall.create.subtype).toBe('treasury inflation protected securities');
    expect(bondCall.create.fixedIncome).toEqual({
      yield_rate: { percentage: 4.25, type: 'coupon' },
      maturity_date: '2030-05-15',
      issue_date: '2025-05-15',
      face_value: 1000,
    });
    expect(bondCall.create.optionContract).toBe(Prisma.JsonNull);
    expect(bondCall.create.cfiCode).toBe('DBVUFR');
    expect(bondCall.create.isCashEquivalent).toBe(false);

    // Call 2: ADR — subtype + MIC + CFI populated, both JSONB = JsonNull
    const adrCall = upsertCalls[2];
    expect(adrCall.create.subtype).toBe('depositary receipt');
    expect(adrCall.create.marketIdentifierCode).toBe('XNYS');
    expect(adrCall.create.cfiCode).toBe('ESVUFR');
    expect(adrCall.create.optionContract).toBe(Prisma.JsonNull);
    expect(adrCall.create.fixedIncome).toBe(Prisma.JsonNull);
    expect(adrCall.create.isCashEquivalent).toBe(false);
  });
});

/**
 * Phase 08 Plan 10 Task 3 (SPEC Req 3) — multi-account aggregation.
 *
 * The seeded multi-account roster user (seed-roster.ts MULTI_ACCOUNT_ENTRY) links
 * >=2 Plaid items under ONE userId. After ingest, risk-input.adapter.buildInput
 * aggregates ALL holdings across BOTH items into ONE portfolio input — the engine
 * receives one portfolio for the userId, not one-per-item. This asserts the
 * aggregated holdings count === the sum of the per-account holdingsCount values
 * recorded on the roster entry (live ingest → adapter → engine input).
 *
 * The existing integration specs in this file mock PrismaService rather than
 * hitting a live DB; this test follows the same pattern by mocking
 * portfolioHolding.findMany to return the union of the multi-account user's
 * holdings (the shape the live Plaid ingest persists across its two items).
 */
describe('RiskInputAdapter — integration: multi-account aggregation (Req 3)', () => {
  it('aggregates holdings across the multi-account user\'s linked items into ONE portfolio with count = sum across accounts', async () => {
    const userId = MULTI_ACCOUNT_ENTRY.userId;

    // expectedSum = sum of the per-account holdingsCount recorded on the roster
    // entry (Task 1). For the locked roster that is 2 (Fidelity) + 3 (Schwab) = 5.
    const expectedSum = expectedAggregatedHoldingsCount(MULTI_ACCOUNT_ENTRY);

    // Build the persisted-holding rows the way the live ingest lands them: each of
    // the roster's >=2 accounts contributes its holdings under a DISTINCT
    // plaidItemId, all under the ONE userId. buildInput queries by userId and must
    // fold them into a single input.holdings array (cross-item aggregation).
    const dbHoldings = MULTI_ACCOUNT_ENTRY.accounts.flatMap((acct, itemIdx) =>
      acct.holdings.map((h, i) => ({
        id: `${userId}-item${itemIdx}-h${i}`,
        userId,
        plaidItemId: `plaiditem-${itemIdx}`,
        plaidAccountId: `acct-${itemIdx}`,
        securityId: `sec-${itemIdx}-${i}`,
        quantity: new Prisma.Decimal(h.quantity),
        institutionValue: new Prisma.Decimal(h.institutionValue),
        institutionPrice: h.closePrice != null ? new Prisma.Decimal(h.closePrice) : null,
        costBasis: h.costBasis != null ? new Prisma.Decimal(h.costBasis) : null,
        isoCurrencyCode: 'USD',
        priceAsOf: new Date(),
        security: {
          tickerSymbol: h.ticker,
          name: h.ticker,
          isoCurrencyCode: 'USD',
          closePrice: h.closePrice != null ? new Prisma.Decimal(h.closePrice) : null,
        },
      })),
    );

    const findManyMock = jest.fn(() => Promise.resolve(dbHoldings));

    const moduleRef = await Test.createTestingModule({
      providers: [
        RiskInputAdapter,
        {
          provide: PrismaService,
          useValue: { portfolioHolding: { findMany: findManyMock } },
        },
      ],
    }).compile();
    const adapter = moduleRef.get(RiskInputAdapter);

    const { input } = await adapter.buildInput(userId, {
      cashValue: 0,
      asOf: new Date(),
    });

    // The adapter queried ONCE by userId (not per-item) — one aggregated portfolio.
    expect(findManyMock).toHaveBeenCalledTimes(1);
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId } }),
    );

    // Aggregated count = sum across the seeded user's linked accounts (the
    // contract Task 4's manual multi-account probe also confirms live).
    expect(input.holdings.length).toBe(expectedSum);
  });
});
