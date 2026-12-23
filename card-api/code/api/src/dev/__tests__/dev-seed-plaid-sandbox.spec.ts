import { BadRequestException } from '@nestjs/common';
import { DevController } from '../dev.controller';
import {
  buildSandboxCustomUserConfig,
  SANDBOX_CUSTOM_POSITIONS,
  SANDBOX_INSTITUTION_ID,
} from '../sandbox-custom-user';

/**
 * Phase 08 resume — Plaid-Sandbox real-ticker seed.
 *
 *  1. buildSandboxCustomUserConfig() produces the real mock portfolio with
 *     priceable tickers (pure; always runs).
 *  2. POST /dev/seed-plaid-sandbox mints a custom-user override token and runs
 *     the real exchange + reassess path (direct-instantiated controller with
 *     mocked deps — proves the wiring, no DB / no Plaid network).
 */
describe('sandbox custom-user config', () => {
  it('mirrors the mock portfolio with real, priceable equity tickers', () => {
    const config = buildSandboxCustomUserConfig();
    const acct = config.override_accounts[0];

    expect(config.override_accounts).toHaveLength(1);
    expect(acct.type).toBe('investment');
    expect(acct.holdings).toHaveLength(15);
    // Every holding is a plain equity with a real ticker (engine-priceable; no
    // synthetic NHX105509-style symbols).
    expect(acct.holdings.every((h) => h.security.type === 'equity')).toBe(true);
    const tickers = acct.holdings.map((h) => h.security.ticker_symbol);
    expect(tickers).toEqual(SANDBOX_CUSTOM_POSITIONS.map(([t]) => t));
    expect(tickers).toContain('LLY');
    expect(tickers).toContain('META');
    // starting_balance == sum(price*shares) == the mock's ~$128.4k.
    const total = SANDBOX_CUSTOM_POSITIONS.reduce((s, [, , q, p]) => s + q * p, 0);
    expect(acct.starting_balance).toBeCloseTo(128452.12, 2);
    expect(acct.starting_balance).toBeCloseTo(total, 2);
    expect(acct.meta.name).toBe('Brokerage Account');
  });
});

describe('DevController.seedPlaidSandbox', () => {
  const USER = 'demo-eligible-low';

  function build() {
    const sandboxPublicTokenCreate = jest.fn(async () => ({
      data: { public_token: 'public-sandbox-custom-xyz' },
    }));
    const exchangePublicToken = jest.fn(async () => ({
      itemId: 'item-sandbox-1',
      institutionName: 'First Platypus Bank',
    }));
    const getSummary = jest.fn(async () => ({ totalValue: 128452.12 }));
    const assess = jest.fn(async () => undefined);
    const deleteMany = jest.fn(async () => ({ count: 0 }));

    const prisma = {
      user: { findUnique: jest.fn(async () => ({ id: USER, email: `${USER}@roster.local` })) },
      portfolioHolding: { deleteMany },
      plaidItem: { deleteMany },
      eligibilityEvaluation: { deleteMany },
    };
    const controller = new DevController(
      prisma as any,
      {} as any, // eligibility (unused here)
      {} as any, // sessionStore (unused here)
      { exchangePublicToken, getSummary } as any,
      { assess } as any,
      {} as any, // marketData (unused by seedPlaidSandbox)
      { sandboxPublicTokenCreate } as any,
      {} as any, // liveSim (unused by seedPlaidSandbox)
      {} as any, // secrets (unused by seedPlaidSandbox)
    );
    return { controller, sandboxPublicTokenCreate, exchangePublicToken, assess, getSummary, prisma };
  }

  it('mints a custom-user override token then runs the real exchange + reassess', async () => {
    const { controller, sandboxPublicTokenCreate, exchangePublicToken, assess } = build();

    const res = await controller.seedPlaidSandbox({ userId: USER });

    // Custom-user override drives the real-ticker payload.
    expect(sandboxPublicTokenCreate).toHaveBeenCalledTimes(1);
    const arg = (sandboxPublicTokenCreate.mock.calls as any)[0][0];
    expect(arg.institution_id).toBe(SANDBOX_INSTITUTION_ID);
    expect(arg.options.override_username).toBe('user_custom');
    expect(arg.options.override_password).toContain('"ticker_symbol":"LLY"');

    // Reuses the real exchange path with the minted token, then reassesses.
    expect(exchangePublicToken).toHaveBeenCalledWith(USER, 'public-sandbox-custom-xyz');
    expect(assess).toHaveBeenCalledTimes(1);

    expect(res).toMatchObject({
      userId: USER,
      itemId: 'item-sandbox-1',
      institutionName: 'First Platypus Bank',
      positionsSeeded: 15,
    });
  });

  it('rejects a missing userId', async () => {
    const { controller } = build();
    await expect(controller.seedPlaidSandbox({})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an unknown user (FK safety)', async () => {
    const { controller, prisma } = build();
    prisma.user.findUnique = jest.fn(async () => null) as any;
    await expect(controller.seedPlaidSandbox({ userId: 'ghost' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('DevController.seedRosterLive', () => {
  function build() {
    const sandboxPublicTokenCreate = jest.fn(async (req: any) => ({
      data: { public_token: `pub-${req.institution_id}` },
    }));
    let n = 0;
    const exchangePublicToken = jest.fn(async () => ({
      itemId: `item-${++n}`,
      institutionName: 'Sandbox Bank',
    }));
    const getSummary = jest.fn(async () => ({ totalValue: 1 }));
    const assess = jest.fn(async () => undefined);
    // Every ticker closes at $100 now, $80 a year ago → quantity =
    // round(targetMV*weight/100), cost basis = quantity*80.
    const getTicker = jest.fn(async () => ({ lastClose: 100, adjClose: [80, 90, 100] }));
    const evaluate = jest.fn(async () => undefined);
    // Only the ineligible user's gate hard-rejects.
    const getLatest = jest.fn(async (uid: string) =>
      uid === 'demo-ineligible'
        ? { outcome: 'hard_reject', reasonCodes: [{ code: 'portfolio_naked_short_call' }] }
        : { outcome: 'eligible', reasonCodes: [] },
    );
    const riskAssessmentCreate = jest.fn(async () => ({}));
    const deleteMany = jest.fn(async () => ({ count: 0 }));
    const upsert = jest.fn(async ({ where }: any) => ({ id: where.id }));

    const prisma = {
      user: { upsert },
      portfolioHolding: { deleteMany },
      plaidItem: { deleteMany },
      eligibilityEvaluation: { deleteMany },
      riskAssessment: { create: riskAssessmentCreate },
    };
    const controller = new DevController(
      prisma as any,
      { evaluate, getLatest } as any,
      {} as any,
      { exchangePublicToken, getSummary } as any,
      { assess } as any,
      { getTicker } as any,
      { sandboxPublicTokenCreate } as any,
      {} as any, // liveSim (unused by seedRosterLive)
      {} as any, // secrets (unused by seedRosterLive)
    );
    return { controller, sandboxPublicTokenCreate, exchangePublicToken, assess, getTicker, riskAssessmentCreate };
  }

  it('seeds every connected state as real Plaid, sized from real closes; ineligible → option + denial', async () => {
    const { controller, sandboxPublicTokenCreate, exchangePublicToken, assess, getTicker, riskAssessmentCreate } =
      build();

    const res = await controller.seedRosterLive();

    // 4 eligible + multi-account + ineligible = 6 (the 3 unconnected prospects are skipped).
    expect(res.seeded).toBe(6);
    // Accounts: low1 + med1 + high1 + critical1 + multi2 + ineligible1 = 7.
    expect(sandboxPublicTokenCreate).toHaveBeenCalledTimes(7);
    expect(exchangePublicToken).toHaveBeenCalledTimes(7);
    expect(getTicker).toHaveBeenCalled();

    // First connected state (demo-eligible-low): AAPL 40% of $60k @ $100 → 240 shares.
    const firstPw = (sandboxPublicTokenCreate.mock.calls as any)[0][0].options.override_password;
    expect(firstPw).toContain('"ticker_symbol":"AAPL"');
    expect(firstPw).toContain('"quantity":240');
    // Distinct per-account mask (meta.number) — not the 0000 default.
    expect(firstPw).toContain('"number":"4021"');
    // Real cost basis = qty(240) × ~1y-ago close (80) = 19200 → real PnL.
    expect(firstPw).toContain('"cost_basis":19200');

    // The ineligible state goes through as a short-call option leg.
    const optionCall = (sandboxPublicTokenCreate.mock.calls as any).find((c: any) =>
      c[0].options.override_password.includes('"type":"derivative"'),
    );
    expect(optionCall).toBeDefined();
    expect(optionCall[0].options.override_password).toContain('"contract_type":"call"');
    expect(optionCall[0].options.override_password).toContain('"quantity":-1');

    // Ineligible persists the generic-denial snapshot; the 5 eligible users get an engine verdict.
    expect(riskAssessmentCreate).toHaveBeenCalledTimes(1);
    expect(assess).toHaveBeenCalledTimes(5);
  });
});
