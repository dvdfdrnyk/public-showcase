import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PortfolioService } from '../portfolio.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PLAID_CLIENT } from '../plaid/plaid-client.provider';
import { PlaidSecretsService } from '../secrets/plaid-secrets.service';
import {
  buildOptionSecurity,
  buildFixedIncomeSecurity,
  buildAdrSecurity,
  buildMoneyMarketSecurity,
  buildSecurity,
} from './fixtures/plaid-responses';

/**
 * Phase 5.1a — unit specs covering the 6 new optional fields written by
 * `upsertSecurities` per D-06 of 5.1a-CONTEXT.md.
 *
 * Strategy: invoke the (private) `upsertSecurities` method directly via an
 * `as any` cast and assert on the payload passed to `prisma.security.upsert`.
 * No DB hit; no `refreshHoldings` orchestration. The integration spec in
 * portfolio.integration.spec.ts covers the live-DB round trip.
 */
describe('PortfolioService.upsertSecurities — new eligibility fields', () => {
  function makeUpsertMock() {
    // Returns a `{ id: 'row-id-<plaid_security_id>' }` row so the idMap builds.
    // `args` is typed `any` because Prisma's SecurityUpsertArgs is generic + the
    // mock callsite reads many fields off `args.create` / `args.update`; a narrow
    // shape here would force every reader to cast.
    return jest.fn((args: any) =>
      Promise.resolve({ id: `row-id-${args.create.plaidSecurityId}` }),
    );
  }

  async function buildService(upsertMock: jest.Mock) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PortfolioService,
        { provide: PLAID_CLIENT, useValue: {} },
        { provide: PrismaService, useValue: { security: { upsert: upsertMock } } },
        { provide: PlaidSecretsService, useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();
    return moduleRef.get(PortfolioService);
  }

  it('option_contract round-trips on a derivative (D-07 case a)', async () => {
    const upsert = makeUpsertMock();
    const service = await buildService(upsert);
    const fixture = buildOptionSecurity();

    await (service as any).upsertSecurities([fixture]);

    expect(upsert).toHaveBeenCalledTimes(1);
    const args = upsert.mock.calls[0][0];
    expect(args.create.optionContract).toEqual({
      contract_type: 'call',
      expiration_date: '2026-12-19',
      strike_price: 200,
      underlying_security_ticker: 'AAPL',
    });
    expect(args.update.optionContract).toEqual(args.create.optionContract);
    expect(args.create.type).toBe('derivative');
    expect(args.create.subtype).toBe('option');
    expect(args.create.fixedIncome).toBe(Prisma.JsonNull);
    expect(args.update.fixedIncome).toBe(Prisma.JsonNull);
  });

  it('fixed_income round-trips on a fixed-income security (D-07 case b)', async () => {
    const upsert = makeUpsertMock();
    const service = await buildService(upsert);
    const fixture = buildFixedIncomeSecurity();

    await (service as any).upsertSecurities([fixture]);

    const args = upsert.mock.calls[0][0];
    expect(args.create.fixedIncome).toEqual({
      yield_rate: { percentage: 4.25, type: 'coupon' },
      maturity_date: '2030-05-15',
      issue_date: '2025-05-15',
      face_value: 1000,
    });
    expect(args.update.fixedIncome).toEqual(args.create.fixedIncome);
    expect(args.create.type).toBe('fixed income');
    expect(args.create.subtype).toBe('treasury inflation protected securities');
    expect(args.create.optionContract).toBe(Prisma.JsonNull);
    expect(args.update.optionContract).toBe(Prisma.JsonNull);
  });

  it('is_cash_equivalent round-trips on a money-market fund (D-07 case c)', async () => {
    const upsert = makeUpsertMock();
    const service = await buildService(upsert);
    const fixture = buildMoneyMarketSecurity();

    await (service as any).upsertSecurities([fixture]);

    const args = upsert.mock.calls[0][0];
    expect(args.create.isCashEquivalent).toBe(true);
    expect(args.update.isCashEquivalent).toBe(true);
  });

  it('subtype + market_identifier_code + cfi_code populate when present and coalesce to null when absent (D-07 case d)', async () => {
    const upsert = makeUpsertMock();
    const service = await buildService(upsert);
    const adr = buildAdrSecurity(); // all three strings present
    const stripped = buildSecurity({
      security_id: 'sec_stripped',
      subtype: null,
      market_identifier_code: null,
      cfi_code: null,
    });

    await (service as any).upsertSecurities([adr, stripped]);

    expect(upsert).toHaveBeenCalledTimes(2);
    // ADR call: all three populated
    const adrArgs = upsert.mock.calls[0][0];
    expect(adrArgs.create.subtype).toBe('depositary receipt');
    expect(adrArgs.create.marketIdentifierCode).toBe('XNYS');
    expect(adrArgs.create.cfiCode).toBe('ESVUFR');
    expect(adrArgs.update.subtype).toBe('depositary receipt');
    expect(adrArgs.update.marketIdentifierCode).toBe('XNYS');
    expect(adrArgs.update.cfiCode).toBe('ESVUFR');
    // Stripped call: all three coalesce to null
    const strippedArgs = upsert.mock.calls[1][0];
    expect(strippedArgs.create.subtype).toBeNull();
    expect(strippedArgs.create.marketIdentifierCode).toBeNull();
    expect(strippedArgs.create.cfiCode).toBeNull();
    expect(strippedArgs.update.subtype).toBeNull();
    expect(strippedArgs.update.marketIdentifierCode).toBeNull();
    expect(strippedArgs.update.cfiCode).toBeNull();
  });
});
