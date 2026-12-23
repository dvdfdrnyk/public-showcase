// WR-01 EVIDENCE (one-time, manual): run the following psql against the local
// 23-street-db AFTER any Phase 4 refresh has populated at least one security row to
// confirm that Prisma.JsonNull lands as JSONB 'null' (not SQL NULL):
//
//   SELECT plaid_security_id,
//          option_contract,
//          option_contract IS NULL AS is_sql_null,
//          jsonb_typeof(option_contract) AS jb_type
//   FROM securities
//   WHERE option_contract IS NULL OR jsonb_typeof(option_contract) = 'null'
//   LIMIT 5;
//
// Expected output for rows written through PortfolioService.upsertSecurities:
//   is_sql_null = false  AND  jb_type = 'null'
// That proves JSON `null` was written (not SQL NULL). The classifier's `=== null`
// absence check is correct because Prisma reads JSONB `null` back as JavaScript
// `null`.
//
// NOTE: this spec file does NOT execute psql — the project has no live-DB
// harness today (per 5.1a-REVIEW.md WR-01). Option (a) "testcontainers" is a
// future Phase 4 / 5.1 follow-up TODO. The in-memory null round-trip spec
// further down in this file proves the in-process absence-check works against
// JavaScript `null`.

import { Test } from '@nestjs/testing';
import type { OptionContract, FixedIncome } from 'plaid';
import { EligibilityService } from './eligibility.service';
import { EligibilityEventsService } from './eligibility-events.service';
import { PrismaService } from '../prisma/prisma.service';
import * as classifierModule from '@23-street/risk-core/eligibility/strategy-classifier';
import { REASON_CODES } from '@23-street/risk-core';
import type { EligibilityReasonCode } from '@23-street/risk-core';

type HoldingRow = {
  id: string;
  userId: string;
  plaidAccountId: string;
  quantity: number;
  institutionValue: number | null;
  institutionPrice: number | null;
  costBasis: number | null;
  vestedQuantity: number | null;
  isoCurrencyCode: string | null;
  priceAsOf: Date | null;
  security: {
    plaidSecurityId: string;
    tickerSymbol: string | null;
    cusip: string | null;
    isin: string | null;
    name: string | null;
    type: string | null;
    subtype: string | null | undefined;
    isCashEquivalent: boolean | null;
    marketIdentifierCode: string | null;
    cfiCode: string | null;
    optionContract: unknown;
    fixedIncome: unknown;
    isoCurrencyCode: string | null;
    closePrice: number | null;
    closePriceAsOf: Date | null;
  };
};

const baseSec: HoldingRow['security'] = {
  plaidSecurityId: 'sec-aapl',
  tickerSymbol: 'AAPL',
  cusip: null,
  isin: null,
  name: 'Apple Inc.',
  type: 'equity',
  subtype: 'common stock',
  isCashEquivalent: false,
  marketIdentifierCode: 'XNAS',
  cfiCode: null,
  optionContract: null,
  fixedIncome: null,
  isoCurrencyCode: 'USD',
  closePrice: null,
  closePriceAsOf: null,
};

function makeHoldingRow(overrides: Partial<HoldingRow> = {}): HoldingRow {
  return {
    id: 'h1',
    userId: 'u1',
    plaidAccountId: 'acct-1',
    quantity: 50,
    institutionValue: 9_400,
    institutionPrice: 188,
    costBasis: null,
    vestedQuantity: null,
    isoCurrencyCode: 'USD',
    priceAsOf: null,
    ...overrides,
    security: { ...baseSec, ...(overrides.security ?? {}) },
  };
}

function makePrismaMock(holdings: HoldingRow[], priorRows: any[] = []): any {
  return {
    portfolioHolding: { findMany: jest.fn().mockResolvedValue(holdings) },
    eligibilityEvaluation: {
      create: jest.fn().mockResolvedValue({ id: 'eval-1' }),
      findFirst: jest.fn().mockImplementation((args: any) => {
        // Filter priorRows by `where` predicate (best-effort for the boundary specs).
        let candidates = priorRows.slice();
        if (args?.where?.outcome?.notIn) {
          candidates = candidates.filter((r) => !args.where.outcome.notIn.includes(r.outcome));
        }
        if (args?.where?.evaluatedAt?.gte) {
          const gte = args.where.evaluatedAt.gte.getTime();
          candidates = candidates.filter((r) => new Date(r.evaluatedAt).getTime() >= gte);
        }
        // Sort by evaluatedAt desc (the service always uses this ordering).
        candidates.sort(
          (a, b) => new Date(b.evaluatedAt).getTime() - new Date(a.evaluatedAt).getTime(),
        );
        return Promise.resolve(candidates[0] ?? null);
      }),
    },
  };
}

async function buildService(
  prismaMock: any,
  eventsMock?: Partial<EligibilityEventsService>,
): Promise<EligibilityService> {
  // Default mock: publish is a no-op resolved promise. Tests that care about
  // the publish call (transition specs below) pass a custom mock with a jest.fn().
  const events: Partial<EligibilityEventsService> = eventsMock ?? {
    publish: jest.fn().mockResolvedValue(undefined),
  };
  const moduleRef = await Test.createTestingModule({
    providers: [
      EligibilityService,
      { provide: PrismaService, useValue: prismaMock },
      { provide: EligibilityEventsService, useValue: events },
    ],
  }).compile();
  return moduleRef.get(EligibilityService);
}

describe('EligibilityService.evaluate — happy paths (Target A, WR-01, WR-02)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('empty user (0 holdings) → synthetic eligible, NO eligibility_evaluation row written', async () => {
    const prismaMock = makePrismaMock([]);
    const service = await buildService(prismaMock);

    const result = await service.evaluate('user-12345-deadbeef', 'on_demand');

    expect(result.outcome.outcome).toBe('eligible');
    if (result.outcome.outcome !== 'eligible') return; // narrowing
    expect(Array.from(result.outcome.filteredHoldingIds)).toEqual([]);
    expect(prismaMock.eligibilityEvaluation.create).not.toHaveBeenCalled();
  });

  it('F4-equivalent naked short call → hard_reject WHEN grace expired (prior row within 24h)', async () => {
    // The gate emits hard_reject (severity=hard_reject) on naked_short_call;
    // grace only triggers when reasons are ONLY lone_leg_no_cover. naked_short_call
    // is NOT lone_leg, so this case hits hard_reject directly, no grace.
    const optionRow = makeHoldingRow({
      id: 'h-call-1',
      quantity: -100,
      institutionValue: 250,
      security: {
        ...baseSec,
        plaidSecurityId: 'sec-aapl-c200',
        tickerSymbol: null,
        type: 'derivative',
        subtype: 'option',
        optionContract: {
          contract_type: 'call',
          expiration_date: '2026-12-19',
          strike_price: 200,
          underlying_security_ticker: 'AAPL',
        },
      },
    });
    const prismaMock = makePrismaMock([optionRow]);
    const service = await buildService(prismaMock);

    const result = await service.evaluate('user-naked-short', 'on_demand');

    expect(result.outcome.outcome).toBe('hard_reject');
    expect(result.outcome.reasonCodes.some((r) => r.code === REASON_CODES.naked_short_call)).toBe(true);
    expect(prismaMock.eligibilityEvaluation.create).toHaveBeenCalledTimes(1);
    const createArgs = prismaMock.eligibilityEvaluation.create.mock.calls[0][0];
    expect(createArgs.data.outcome).toBe('hard_reject');
  });

  it('F6 short iron condor → soft_demote with fallbackLimit=1500', async () => {
    const ic = (
      sid: string,
      ctype: 'put' | 'call',
      strike: number,
      qty: number,
    ): HoldingRow =>
      makeHoldingRow({
        id: `h-${sid}`,
        quantity: qty,
        institutionValue: 100,
        security: {
          ...baseSec,
          plaidSecurityId: sid,
          tickerSymbol: null,
          type: 'derivative',
          subtype: 'option',
          optionContract: {
            contract_type: ctype,
            expiration_date: '2026-12-19',
            strike_price: strike,
            underlying_security_ticker: 'AAPL',
          },
        },
      });
    // Short iron condor: short put-low + long put-mid-low + long call-mid-high + short call-high
    const holdings = [
      ic('sec-p180', 'put', 180, -100),
      ic('sec-p190', 'put', 190, 100),
      ic('sec-c210', 'call', 210, 100),
      ic('sec-c220', 'call', 220, -100),
    ];
    const prismaMock = makePrismaMock(holdings);
    const service = await buildService(prismaMock);

    const result = await service.evaluate('u-condor', 'on_demand');

    expect(result.outcome.outcome).toBe('soft_demote');
    if (result.outcome.outcome !== 'soft_demote') return;
    expect(result.outcome.fallbackLimit).toBe(1500);
    expect(result.outcome.engineInvoked).toBe(false);
  });

  // WR-02 variant: subtype === undefined (key omitted) — NOT explicit null.
  it('WR-02: subtype === undefined fixture variant — adapter tolerates omitted key without throwing', async () => {
    const ic = (
      sid: string,
      ctype: 'put' | 'call',
      strike: number,
      qty: number,
      subtypeOverride: string | null | undefined,
    ): HoldingRow =>
      makeHoldingRow({
        id: `h-${sid}`,
        quantity: qty,
        institutionValue: 100,
        security: {
          ...baseSec,
          plaidSecurityId: sid,
          tickerSymbol: null,
          type: 'derivative',
          subtype: subtypeOverride,
          optionContract: {
            contract_type: ctype,
            expiration_date: '2026-12-19',
            strike_price: strike,
            underlying_security_ticker: 'AAPL',
          },
        },
      });
    // One leg has subtype omitted (undefined), one has explicit null, two have populated value.
    const holdings = [
      ic('sec-p180', 'put', 180, -100, undefined),
      ic('sec-p190', 'put', 190, 100, null),
      ic('sec-c210', 'call', 210, 100, 'option'),
      ic('sec-c220', 'call', 220, -100, 'option'),
    ];
    const prismaMock = makePrismaMock(holdings);
    const service = await buildService(prismaMock);

    // Must NOT throw on undefined-key dereference.
    const result = await service.evaluate('u-condor-undef', 'on_demand');

    expect(result.outcome.outcome).toBe('soft_demote');
  });

  it('F2 equity + foreign-listed ADR → eligible with filteredHoldingIds containing the ADR DB holding-id', async () => {
    // T3-06 team-ratified 2026-05-15: depositary-receipt subtype is no longer
    // a class-level exclusion. BABA is modeled on MIC=XHKG (Hong Kong primary
    // listing) so the regression coverage for "non-US-listed ADRs drop"
    // survives the classifier relocate — the position drops via gate #3
    // (foreign_mic) instead of the now-unreachable gate #1 (adr). Mirrors
    // the test-fixtures.ts F2 retarget for the service-level path.
    const holdings = [
      makeHoldingRow({
        id: 'h-aapl',
        security: { ...baseSec, plaidSecurityId: 'sec-aapl', tickerSymbol: 'AAPL', subtype: 'common stock' },
      }),
      makeHoldingRow({
        id: 'h-baba',
        quantity: 30,
        institutionValue: 2_400,
        security: {
          ...baseSec,
          plaidSecurityId: 'sec-baba',
          tickerSymbol: 'BABA',
          subtype: 'depositary receipt',
          marketIdentifierCode: 'XHKG',
        },
      }),
    ];
    const prismaMock = makePrismaMock(holdings);
    const service = await buildService(prismaMock);

    const result = await service.evaluate('u-adr', 'on_demand');

    expect(result.outcome.outcome).toBe('eligible');
    if (result.outcome.outcome !== 'eligible') return;
    expect(Array.from(result.outcome.filteredHoldingIds)).toContain('h-baba');
    expect(prismaMock.eligibilityEvaluation.create).toHaveBeenCalledTimes(1);
    const createArgs = prismaMock.eligibilityEvaluation.create.mock.calls[0][0];
    expect(createArgs.data.engineInvoked).toBe(true);
  });
});

describe('EligibilityService.evaluate — D-08 classifier_error fail-closed', () => {
  afterEach(() => jest.restoreAllMocks());

  it('classifier throw → outcome=classifier_error with PII-redacted log payload (T-5.1-PII1) + WR-04 error in snapshot', async () => {
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([aapl]);
    const service = await buildService(prismaMock);
    const errorSpy = jest.spyOn((service as any).logger, 'error');

    jest
      .spyOn(classifierModule, 'classifyHoldings')
      .mockImplementationOnce(() => {
        throw new Error('boom-classifier');
      });

    const result = await service.evaluate('u1', 'on_demand');

    expect(result.outcome.outcome).toBe('classifier_error');
    if (result.outcome.outcome !== 'classifier_error') return;
    expect(result.outcome.errorMessage).toBe('boom-classifier');

    // Persisted row carries outcome='classifier_error'
    expect(prismaMock.eligibilityEvaluation.create).toHaveBeenCalledTimes(1);
    const createArgs = prismaMock.eligibilityEvaluation.create.mock.calls[0][0];
    expect(createArgs.data.outcome).toBe('classifier_error');
    // WR-04: persisted snapshot carries `error` field so operators reading
    // CloudWatch alarms can correlate via `classified_positions_snapshot->>'error'`.
    expect(createArgs.data.classifiedPositionsSnapshot).toEqual({ error: 'boom-classifier' });

    // PII redaction (T-5.1-PII1): the payload object must have EXACTLY 3 keys —
    // errMsg, holdingCount, securityCount — and nothing else.
    expect(errorSpy).toHaveBeenCalled();
    const payload = errorSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(['errMsg', 'holdingCount', 'securityCount']);
    expect(payload).not.toHaveProperty('holdings');
    expect(payload).not.toHaveProperty('securities');
    expect(payload).not.toHaveProperty('tickers');
  });
});

describe('EligibilityService.evaluate — WR-05 D-07 grace-lookup failure stays pending', () => {
  // Use fake timers so the service's `new Date()` matches the spec's reference.
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-05-13T12:00:00.000Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('WR-05: D-07 grace findFirst throws → outcome=pending_classification (fresh grace fail-safe), NOT classifier_error', async () => {
    // Inject a lone-leg-only classification so the gate would emit hard_reject
    // and the controller would normally consult the D-07 grace lookup.
    jest.spyOn(classifierModule, 'classifyHoldings').mockReturnValueOnce({
      positions: [
        {
          kind: 'unclassifiable',
          reason: 'lone_leg_no_cover',
          value: 100,
          holdingIds: ['acct-1:sec-aapl'],
          accountId: 'acct-1',
        },
      ],
      strategies: [],
    });

    const aapl = makeHoldingRow();
    // Custom mock: findMany works, eligibilityEvaluation.create works, but
    // findFirst (the grace lookup) throws. The prior-row read for transition
    // detection (also findFirst) gets the same throw, but that path is
    // already independently wrapped — outcome should still be pending.
    const prismaMock: any = {
      portfolioHolding: { findMany: jest.fn().mockResolvedValue([aapl]) },
      eligibilityEvaluation: {
        create: jest.fn().mockResolvedValue({ id: 'eval-grace-fail' }),
        findFirst: jest.fn().mockRejectedValue(new Error('prisma-grace-network-down')),
      },
    };
    const service = await buildService(prismaMock);

    const result = await service.evaluate('u-grace-throw', 'scheduled');

    // The lone-leg hard_reject must downgrade to pending_classification via
    // the fresh-grace fail-safe — NOT to classifier_error. The D-08 try/catch
    // is now narrow to ONLY classifier + gate, so Prisma faults on the grace
    // lookup are handled internally and the user keeps their 24h grace window.
    expect(result.outcome.outcome).toBe('pending_classification');
    // Persisted row also carries pending_classification (not classifier_error).
    const createArgs = prismaMock.eligibilityEvaluation.create.mock.calls[0][0];
    expect(createArgs.data.outcome).toBe('pending_classification');
  });
});

describe('EligibilityService.evaluate — D-04 transactional pass-through', () => {
  it('when tx is provided, eligibility_evaluation.create runs on tx (NOT this.prisma)', async () => {
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([]);
    const service = await buildService(prismaMock);

    const fakeTx: any = {
      portfolioHolding: { findMany: jest.fn().mockResolvedValue([aapl]) },
      eligibilityEvaluation: {
        create: jest.fn().mockResolvedValue({ id: 'tx-eval-1' }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    await service.evaluate('u-tx', 'scheduled', fakeTx);

    expect(fakeTx.eligibilityEvaluation.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.eligibilityEvaluation.create).not.toHaveBeenCalled();
    expect(prismaMock.portfolioHolding.findMany).not.toHaveBeenCalled();
    expect(fakeTx.portfolioHolding.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('EligibilityService.evaluate — D-07 24h boundary (Target F per PAUSED.md item #8)', () => {
  // Use fake timers so the service's `new Date()` matches the spec's reference
  // — otherwise the millisecond-precision boundary comparisons race.
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-05-13T12:00:00.000Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function injectLoneLegClassification(): void {
    jest.spyOn(classifierModule, 'classifyHoldings').mockReturnValueOnce({
      positions: [
        {
          kind: 'unclassifiable',
          reason: 'lone_leg_no_cover',
          value: 100,
          holdingIds: ['acct-1:sec-aapl'],
          accountId: 'acct-1',
        },
      ],
      strategies: [],
    });
  }

  // 23h59m59.999s elapsed: prior is INSIDE the 24h window (gte windowStart).
  // service.detectedAt - 24h = windowStart < prior.evaluatedAt → within window → grace EXPIRED.
  it('23h59m59.999s elapsed (prior INSIDE window) → grace EXPIRED → hard_reject', async () => {
    const detectedAt = new Date();
    const prior = {
      evaluatedAt: new Date(detectedAt.getTime() - 24 * 60 * 60 * 1000 + 1), // 1ms inside windowStart
      outcome: 'pending_classification',
      reasonCodes: [{ code: REASON_CODES.lone_leg_no_cover, severity: 'hard_reject' }],
    };
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([aapl], [prior]);
    const service = await buildService(prismaMock);
    injectLoneLegClassification();

    const result = await service.evaluate('u-grace', 'scheduled');

    expect(result.outcome.outcome).toBe('hard_reject');
  });

  // 24h exact: evaluatedAt === windowStart, gte true → grace EXPIRED.
  it('24h exact (24 * 60 * 60 * 1000 - 0 → evaluatedAt === windowStart, gte true) → hard_reject', async () => {
    const detectedAt = new Date();
    const prior = {
      evaluatedAt: new Date(detectedAt.getTime() - 24 * 60 * 60 * 1000), // exactly windowStart
      outcome: 'pending_classification',
      reasonCodes: [{ code: REASON_CODES.lone_leg_no_cover, severity: 'hard_reject' }],
    };
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([aapl], [prior]);
    const service = await buildService(prismaMock);
    injectLoneLegClassification();

    const result = await service.evaluate('u-grace', 'scheduled');

    expect(result.outcome.outcome).toBe('hard_reject');
  });

  // 24h + 1s: evaluatedAt < windowStart → outside window → fresh grace → pending_classification.
  it('24h + 1 second (24 * 60 * 60 * 1000 - 1000 outside window) → fresh grace → pending_classification', async () => {
    const detectedAt = new Date();
    const prior = {
      evaluatedAt: new Date(detectedAt.getTime() - 24 * 60 * 60 * 1000 - 1000),
      outcome: 'pending_classification',
      reasonCodes: [{ code: REASON_CODES.lone_leg_no_cover, severity: 'hard_reject' }],
    };
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([aapl], [prior]);
    const service = await buildService(prismaMock);
    injectLoneLegClassification();

    const result = await service.evaluate('u-grace', 'scheduled');

    expect(result.outcome.outcome).toBe('pending_classification');
  });
});

describe('EligibilityService.getLatest + getMostRecentConfirmed', () => {
  it('getLatest returns null for an unknown user', async () => {
    const prismaMock = makePrismaMock([]);
    const service = await buildService(prismaMock);

    const result = await service.getLatest('nobody');

    expect(result).toBeNull();
  });

  it('getLatest deserializes JSONB into EligibilityOutcome; re-derives filteredHoldingIds for eligible', async () => {
    const row = {
      outcome: 'eligible',
      reasonCodes: [
        {
          code: 'adr',
          tier: 'asset_class',
          section: 'A',
          severity: 'position_drop',
          position_ids: ['h-baba'],
          detected_at: new Date().toISOString(),
        },
      ] as EligibilityReasonCode[],
      engineInvoked: true,
      classifiedPositionsSnapshot: {},
    };
    const prismaMock = {
      portfolioHolding: { findMany: jest.fn() },
      eligibilityEvaluation: {
        create: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(row),
      },
    };
    const service = await buildService(prismaMock);

    const result = await service.getLatest('u1');

    expect(result?.outcome).toBe('eligible');
    if (result?.outcome === 'eligible') {
      expect(Array.from(result.filteredHoldingIds)).toEqual(['h-baba']);
    }
  });

  it('getLatest deserializes every EligibilityOutcome branch (soft_demote / hard_reject / pending / classifier_error / default)', async () => {
    const cases: Array<{ rowOutcome: string; expectedOutcome: string }> = [
      { rowOutcome: 'soft_demote', expectedOutcome: 'soft_demote' },
      { rowOutcome: 'hard_reject', expectedOutcome: 'hard_reject' },
      { rowOutcome: 'pending_classification', expectedOutcome: 'pending_classification' },
      { rowOutcome: 'classifier_error', expectedOutcome: 'classifier_error' },
      { rowOutcome: 'banana', expectedOutcome: 'classifier_error' }, // default branch
    ];
    for (const { rowOutcome, expectedOutcome } of cases) {
      const row = {
        outcome: rowOutcome,
        reasonCodes: [] as EligibilityReasonCode[],
        engineInvoked: false,
        classifiedPositionsSnapshot: {},
      };
      const prismaMock = {
        portfolioHolding: { findMany: jest.fn() },
        eligibilityEvaluation: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(row) },
      };
      const service = await buildService(prismaMock);
      const result = await service.getLatest('u1');
      expect(result?.outcome).toBe(expectedOutcome);
    }
  });

  it('WR-04: classifier_error row with snapshot.error populated → deserialized errorMessage carries that value (NOT the placeholder)', async () => {
    const row = {
      outcome: 'classifier_error',
      reasonCodes: [] as EligibilityReasonCode[],
      engineInvoked: false,
      // Mirrors what step 3's catch branch persists (`snapshot = { error: message }`).
      classifiedPositionsSnapshot: { error: 'boom-specific-cause' },
    };
    const prismaMock = {
      portfolioHolding: { findMany: jest.fn() },
      eligibilityEvaluation: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(row) },
    };
    const service = await buildService(prismaMock);

    const result = await service.getLatest('u-error-row');

    expect(result?.outcome).toBe('classifier_error');
    if (result?.outcome === 'classifier_error') {
      expect(result.errorMessage).toBe('boom-specific-cause');
    }
  });

  it('WR-04: legacy classifier_error row with empty snapshot → deserialized errorMessage falls back to the legacy placeholder', async () => {
    const row = {
      outcome: 'classifier_error',
      reasonCodes: [] as EligibilityReasonCode[],
      engineInvoked: false,
      classifiedPositionsSnapshot: {}, // pre-WR-04 row shape
    };
    const prismaMock = {
      portfolioHolding: { findMany: jest.fn() },
      eligibilityEvaluation: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(row) },
    };
    const service = await buildService(prismaMock);

    const result = await service.getLatest('u-legacy-error-row');

    expect(result?.outcome).toBe('classifier_error');
    if (result?.outcome === 'classifier_error') {
      expect(result.errorMessage).toBe('see persisted snapshot');
    }
  });

  it('getMostRecentConfirmed skips pending_classification + classifier_error rows', async () => {
    // The mock returns the row matching the WHERE filter — assertion is the
    // service passes the right filter, not that we mock the SQL itself.
    const hard = {
      outcome: 'hard_reject',
      reasonCodes: [] as EligibilityReasonCode[],
      engineInvoked: false,
      classifiedPositionsSnapshot: {},
    };
    const captured: any = {};
    const prismaMock = {
      portfolioHolding: { findMany: jest.fn() },
      eligibilityEvaluation: {
        create: jest.fn(),
        findFirst: jest.fn().mockImplementation((args: any) => {
          captured.where = args.where;
          return Promise.resolve(hard);
        }),
      },
    };
    const service = await buildService(prismaMock);

    const result = await service.getMostRecentConfirmed('u1');

    expect(result?.outcome).toBe('hard_reject');
    expect(captured.where.outcome.notIn).toEqual(['pending_classification', 'classifier_error']);
  });
});

describe('EligibilityService.evaluate — WR-01 in-memory null round-trip', () => {
  it('WR-01: security.optionContract === null (JS null from JSONB null) → PlaidSecurity.option_contract === null forwarded to classifier', async () => {
    let captured: any = null;
    jest.spyOn(classifierModule, 'classifyHoldings').mockImplementationOnce((h, s, a) => {
      captured = { holdings: h, securities: s, accounts: a };
      return { positions: [], strategies: [] };
    });

    // The security has optionContract === null (JavaScript null), as Prisma reads
    // back from a JSONB column written with Prisma.JsonNull.
    const equity = makeHoldingRow({
      security: { ...baseSec, optionContract: null, fixedIncome: null },
    });
    const prismaMock = makePrismaMock([equity]);
    const service = await buildService(prismaMock);

    await service.evaluate('u-null', 'on_demand');

    expect(captured).not.toBeNull();
    expect(captured.securities[0].option_contract).toBeNull();
    expect(captured.securities[0].fixed_income).toBeNull();
  });
});

describe('EligibilityService.evaluate — D-09 EligibilityOutcomeChanged emit wiring (WR-02/WR-03)', () => {
  afterEach(() => jest.restoreAllMocks());

  // WR-02/WR-03 contract: evaluate() captures (previousOutcome, currentOutcome)
  // and returns a `publishEvent` closure. The publisher fires ONLY when the
  // caller invokes that closure — which production callers do AFTER the
  // surrounding prisma.$transaction commits. evaluate() itself never blocks
  // on the EventBridge round-trip.

  it('publishEvent closure fires publish with previous=null when this is the very first evaluation', async () => {
    const aapl = makeHoldingRow(); // clean equity → outcome=eligible
    const prismaMock = makePrismaMock([aapl]);
    const publishSpy = jest.fn().mockResolvedValue(undefined);
    const service = await buildService(prismaMock, { publish: publishSpy });

    const result = await service.evaluate('u-first', 'on_demand');

    // evaluate() must NOT have invoked publish yet — only captured the closure.
    expect(publishSpy).not.toHaveBeenCalled();

    // Caller fires the closure after tx commit.
    await result.publishEvent();

    expect(publishSpy).toHaveBeenCalledTimes(1);
    const [calledUserId, previous, current] = publishSpy.mock.calls[0];
    expect(calledUserId).toBe('u-first');
    expect(previous).toBeNull();
    expect(current.outcome).toBe('eligible');
  });

  it('publishEvent closure fires publish with deserialized previous outcome when a prior row exists (transition case)', async () => {
    const aapl = makeHoldingRow();
    // Prior row records the user was previously hard_reject.
    const priorRow = {
      evaluatedAt: new Date('2026-05-12T12:00:00.000Z'),
      outcome: 'hard_reject',
      reasonCodes: [
        {
          code: REASON_CODES.naked_short_call,
          tier: 'L4',
          section: 'B',
          severity: 'hard_reject',
          position_ids: ['h-old'],
          detected_at: '2026-05-12T12:00:00.000Z',
        },
      ] as EligibilityReasonCode[],
      engineInvoked: false,
      classifiedPositionsSnapshot: {},
    };
    const prismaMock = makePrismaMock([aapl], [priorRow]);
    const publishSpy = jest.fn().mockResolvedValue(undefined);
    const service = await buildService(prismaMock, { publish: publishSpy });

    const result = await service.evaluate('u-recover', 'on_demand');
    await result.publishEvent();

    expect(publishSpy).toHaveBeenCalledTimes(1);
    const [, previous, current] = publishSpy.mock.calls[0];
    expect(previous).not.toBeNull();
    expect(previous.outcome).toBe('hard_reject');
    expect(current.outcome).toBe('eligible');
  });

  it('publish runs strictly AFTER the caller invokes publishEvent — never inside evaluate()', async () => {
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([aapl]);
    const order: string[] = [];
    prismaMock.eligibilityEvaluation.create = jest.fn().mockImplementation(() => {
      order.push('create');
      return Promise.resolve({ id: 'eval-1' });
    });
    const publishSpy = jest.fn().mockImplementation(() => {
      order.push('publish');
      return Promise.resolve(undefined);
    });
    const service = await buildService(prismaMock, { publish: publishSpy });

    const result = await service.evaluate('u-order', 'on_demand');

    // After evaluate returns, ONLY create has run — publish is deferred.
    expect(order).toEqual(['create']);

    await result.publishEvent();

    expect(order).toEqual(['create', 'publish']);
  });

  it('publishEvent for empty-portfolio fast-path is a no-op (no row written → no event)', async () => {
    const prismaMock = makePrismaMock([]);
    const publishSpy = jest.fn().mockResolvedValue(undefined);
    const service = await buildService(prismaMock, { publish: publishSpy });

    const result = await service.evaluate('u-empty', 'on_demand');
    await result.publishEvent();

    expect(prismaMock.eligibilityEvaluation.create).not.toHaveBeenCalled();
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('publish failure is the publisher\'s responsibility to swallow (D-09 best-effort) — evaluate() itself never invokes publish', async () => {
    const aapl = makeHoldingRow();
    const prismaMock = makePrismaMock([aapl]);
    const publishSpy = jest
      .fn()
      .mockRejectedValue(new Error('eventbridge-network-down'));
    const service = await buildService(prismaMock, { publish: publishSpy });

    // evaluate() resolves without ever touching the publisher.
    const result = await service.evaluate('u-suppress', 'on_demand');
    expect(publishSpy).not.toHaveBeenCalled();
    expect(result.outcome.outcome).toBe('eligible');

    // The real EligibilityEventsService.publish() swallows its own errors per
    // D-09 best-effort delivery. Mocked-to-reject publishers will propagate —
    // that's an invariant of THIS mock, not of the WR-02/WR-03 contract.
    await expect(result.publishEvent()).rejects.toThrow('eventbridge-network-down');
  });
});

describe('EligibilityService.evaluate — WR-04 Plaid SDK shape JSON-serializability', () => {
  it('WR-04: OptionContract literal is JSON.parse(JSON.stringify(...))-stable', () => {
    const opt: OptionContract = {
      contract_type: 'call',
      expiration_date: '2026-12-19',
      strike_price: 200,
      underlying_security_ticker: 'AAPL',
    };
    const roundTripped = JSON.parse(JSON.stringify(opt));
    expect(roundTripped).toEqual(opt);
  });

  it('WR-04: FixedIncome literal is JSON.parse(JSON.stringify(...))-stable', () => {
    const fi: FixedIncome = {
      yield_rate: { percentage: 4.25, type: 'coupon' as unknown as never },
      maturity_date: '2030-05-15',
      issue_date: '2025-05-15',
      face_value: 1000,
    } as FixedIncome;
    const roundTripped = JSON.parse(JSON.stringify(fi));
    expect(roundTripped).toEqual(fi);
  });
});
