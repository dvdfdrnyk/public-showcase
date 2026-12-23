/**
 * PortfolioService.refreshHoldings checks that the item belongs to the caller
 * before it reads the access token or calls Plaid (IDOR on the itemId in the
 * request body). Another cardholder's item and an unknown item are both a 404
 * with no side effect; the owner's refresh goes through.
 */
import { NotFoundException } from '@nestjs/common';
import { PortfolioService } from '../portfolio.service';

function build(item: { id: string; userId: string; itemId: string } | null) {
  const tx = {
    portfolioHolding: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
    plaidItem: { update: jest.fn(async () => ({})) },
  };
  const prisma = {
    plaidItem: { findUnique: jest.fn(async () => item) },
    security: { upsert: jest.fn() },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)),
  };
  const plaid = {
    investmentsHoldingsGet: jest.fn(async () => ({
      data: { holdings: [], securities: [], accounts: [] },
    })),
  };
  const secrets = { getAccessToken: jest.fn(async () => 'access-standin-brokerage-1-abc') };
  const service = new PortfolioService(plaid as any, prisma as any, secrets as any, {} as any);
  return { service, prisma, plaid, secrets, tx };
}

describe('PortfolioService.refreshHoldings ownership', () => {
  const victimItem = { id: 'row-1', userId: 'victim', itemId: 'item-victim' };

  it("404s on another cardholder's item and touches neither the secret store nor Plaid", async () => {
    const { service, plaid, secrets, prisma } = build(victimItem);
    await expect(service.refreshHoldings('attacker', 'item-victim')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(secrets.getAccessToken).not.toHaveBeenCalled();
    expect(plaid.investmentsHoldingsGet).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('404s on an item that does not exist', async () => {
    const { service, secrets } = build(null);
    await expect(service.refreshHoldings('attacker', 'item-nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(secrets.getAccessToken).not.toHaveBeenCalled();
  });

  it("refreshes the owner's own item", async () => {
    const { service, secrets, plaid, tx } = build(victimItem);
    await expect(service.refreshHoldings('victim', 'item-victim')).resolves.toEqual({
      holdingsCount: 0,
    });
    expect(secrets.getAccessToken).toHaveBeenCalledWith('victim', 'item-victim');
    expect(plaid.investmentsHoldingsGet).toHaveBeenCalledTimes(1);
    expect(tx.plaidItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'row-1' } }),
    );
  });
});
