import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PortfolioService, type AccountSnapshot } from '../portfolio.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PLAID_CLIENT } from '../plaid/plaid-client.provider';
import { PlaidSecretsService } from '../secrets/plaid-secrets.service';

/**
 * Phase 08 resume — Plaid-Sandbox account-identity migration.
 *
 * Covers the two new behaviors with no DB hit:
 *  1. `toAccountSnapshot` (private, via `as any`) normalizes the Plaid
 *     investmentsHoldingsGet `accounts[]` into the persisted snapshot shape,
 *     tolerating partial / missing fields.
 *  2. `getAccounts` returns each item's snapshot filtered to investment-type
 *     accounts only (brokerage/IRA/401k — never the user's checking/credit/loan),
 *     preserves the item-level fields, and is null-safe when no snapshot exists.
 *
 * The DB-backed exchange/refresh round trip (that the snapshot actually persists)
 * is covered by plaid-cancel.spec.ts + the live sandbox walkthrough.
 */
describe('PortfolioService — Plaid account snapshot + investment filtering', () => {
  async function buildService(findMany: jest.Mock) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PortfolioService,
        { provide: PLAID_CLIENT, useValue: {} },
        {
          provide: PrismaService,
          useValue: { plaidItem: { findMany } },
        },
        { provide: PlaidSecretsService, useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();
    return moduleRef.get(PortfolioService);
  }

  // Mirrors the real sandbox payload: 1 investment account + 1 depository.
  const sandboxAccounts = [
    {
      account_id: 'inv-1',
      name: 'Plaid IRA',
      official_name: null,
      mask: '5555',
      type: 'investment',
      subtype: 'ira',
      balances: { current: 320.76, available: null, iso_currency_code: 'USD' },
    },
    {
      account_id: 'dep-1',
      name: 'Plaid Checking',
      official_name: 'Plaid Gold Standard 0% Interest Checking',
      mask: '0000',
      type: 'depository',
      subtype: 'checking',
      balances: { current: 110, available: 100, iso_currency_code: 'USD' },
    },
  ];

  it('toAccountSnapshot normalizes Plaid accounts (and tolerates partial objects)', async () => {
    const service = await buildService(jest.fn());
    const snap: AccountSnapshot[] = (service as any).toAccountSnapshot([
      ...sandboxAccounts,
      // Partial object (the failed-exchange test fixture shape) must not throw.
      { account_id: 'partial-1' },
    ]);

    expect(snap[0]).toEqual({
      accountId: 'inv-1',
      name: 'Plaid IRA',
      officialName: null,
      mask: '5555',
      type: 'investment',
      subtype: 'ira',
      currentBalance: 320.76,
      availableBalance: null,
      isoCurrencyCode: 'USD',
    });
    // Missing fields coalesce to null / 'unknown' rather than throwing.
    expect(snap[2]).toEqual({
      accountId: 'partial-1',
      name: null,
      officialName: null,
      mask: null,
      type: 'unknown',
      subtype: null,
      currentBalance: null,
      availableBalance: null,
      isoCurrencyCode: null,
    });
  });

  it('getAccounts returns ONLY investment accounts, preserving item-level fields', async () => {
    const snapshot: AccountSnapshot[] = [
      {
        accountId: 'inv-1',
        name: 'Plaid IRA',
        officialName: null,
        mask: '5555',
        type: 'investment',
        subtype: 'ira',
        currentBalance: 320.76,
        availableBalance: null,
        isoCurrencyCode: 'USD',
      },
      {
        accountId: 'dep-1',
        name: 'Plaid Checking',
        officialName: null,
        mask: '0000',
        type: 'depository',
        subtype: 'checking',
        currentBalance: 110,
        availableBalance: 100,
        isoCurrencyCode: 'USD',
      },
    ];
    const findMany = jest.fn(async () => [
      {
        itemId: 'item-1',
        institutionId: 'ins_109508',
        institutionName: 'First Platypus Bank',
        status: 'active',
        errorCode: null,
        linkedAt: new Date('2026-06-04T00:00:00Z'),
        lastRefreshedAt: new Date('2026-06-04T00:00:00Z'),
        accountsSnapshot: snapshot,
      },
    ]);
    const service = await buildService(findMany);

    const result = await service.getAccounts('user-1');

    expect(result).toHaveLength(1);
    expect(result[0].institutionName).toBe('First Platypus Bank');
    expect(result[0].status).toBe('active');
    // depository filtered out — only the investment account surfaces.
    expect(result[0].accounts).toHaveLength(1);
    expect(result[0].accounts[0]).toMatchObject({
      accountId: 'inv-1',
      name: 'Plaid IRA',
      mask: '5555',
      type: 'investment',
      currentBalance: 320.76,
    });
  });

  it('getAccounts is null-safe when an item has no snapshot (pre-migration rows)', async () => {
    const findMany = jest.fn(async () => [
      {
        itemId: 'legacy-item',
        institutionId: null,
        institutionName: 'Legacy Brokerage',
        status: 'active',
        errorCode: null,
        linkedAt: new Date('2026-05-01T00:00:00Z'),
        lastRefreshedAt: null,
        accountsSnapshot: null,
      },
    ]);
    const service = await buildService(findMany);

    const result = await service.getAccounts('user-1');

    expect(result[0].accounts).toEqual([]);
    expect(result[0].institutionName).toBe('Legacy Brokerage');
  });
});
