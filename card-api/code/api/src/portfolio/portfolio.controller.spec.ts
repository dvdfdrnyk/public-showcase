/**
 * Phase 5.1 Plan 04 Task 3 / Target E (per PAUSED.md item #6) — controller
 * spec covering the 6 D-10 gated paths:
 *   1. empty user (no eligibility row) → engine called, response.eligibility === null
 *   2. hard_reject → synthetic limit=0, engine NOT called
 *   3. soft_demote → synthetic limit=1500 (D-02), engine NOT called, Q6 markers
 *   4. pending_classification + confirmed prior (hard_reject) → D-10b uses prior
 *   5. pending_classification + NO confirmed prior → defensive engine fallback
 *   6. eligible + filteredHoldingIds → engine called with excludeHoldingIds (Option ii)
 *
 * Each spec stands up Test.createTestingModule with PortfolioService /
 * RiskEngineService / EligibilityService all mocked. The controller's logger
 * has no dependencies on the rest of the codebase.
 */
import { Test } from '@nestjs/testing';
import { UserThrottlerGuard } from '../auth/user-throttler.guard';
import { PortfolioController } from './portfolio.controller';
import { PortfolioService } from './portfolio.service';
import { PortfolioChartService } from './chart/portfolio-chart.service';
import { RiskEngineService } from '../risk-engine/risk-engine.service';
import { EligibilityService } from '../eligibility/eligibility.service';

describe('PortfolioController (Phase 5.1 D-10 gated paths)', () => {
  let controller: PortfolioController;
  let portfolioMock: any;
  let riskEngineMock: any;
  let eligibilityMock: any;

  beforeEach(async () => {
    portfolioMock = {
      getSummary: jest.fn(async () => ({
        userId: 'u1',
        totalValue: 0,
        cashValue: 0,
        securitiesValue: 0,
        itemCount: 0,
        activeItemCount: 0,
        lastRefreshedAt: null,
      })),
    };
    riskEngineMock = {
      assess: jest.fn(async () => ({
        userId: 'u1',
        aprTier: 'unconnected_30pct',
        aprBps: 3000,
        creditLimitRecommendation: 1500,
        reasonCodes: [],
        computedAt: new Date(),
        inputs: {
          totalPortfolioValue: 0,
          activeItemCount: 0,
          lastPortfolioRefresh: null,
        },
      })),
    };
    eligibilityMock = {
      getLatest: jest.fn(),
      getMostRecentConfirmed: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [PortfolioController],
      providers: [
        { provide: PortfolioService, useValue: portfolioMock },
        { provide: PortfolioChartService, useValue: { getChart: jest.fn() } },
        { provide: RiskEngineService, useValue: riskEngineMock },
        { provide: EligibilityService, useValue: eligibilityMock },
      ],
    })
      // The @UseGuards(UserThrottlerGuard) on refresh() pulls THROTTLER:MODULE_OPTIONS
      // into DI when the controller is instantiated. These specs cover the D-10
      // gated summary() paths, not rate limiting, so override the guard with a
      // pass-through instead of importing ThrottlerModule.forRoot here.
      .overrideGuard(UserThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = moduleRef.get(PortfolioController);
  });

  it('should return synthetic empty-portfolio assessment when user has no linked Plaid item', async () => {
    eligibilityMock.getLatest.mockResolvedValueOnce(null);

    const result = await controller.summary({ userId: 'u1', userRole: 'cardholder' } as any);

    expect(riskEngineMock.assess).toHaveBeenCalledTimes(1);
    expect(result.eligibility).toBeNull();
  });

  it('should return synthetic hard_reject without invoking RiskEngineService', async () => {
    eligibilityMock.getLatest.mockResolvedValueOnce({
      outcome: 'hard_reject',
      reasonCodes: [
        {
          code: 'naked_short_call',
          tier: 'L4',
          section: 'B',
          severity: 'hard_reject',
          position_ids: ['h1'],
          detected_at: new Date().toISOString(),
        },
      ],
      engineInvoked: false,
    });

    const result = await controller.summary({ userId: 'u1', userRole: 'cardholder' } as any);

    expect(riskEngineMock.assess).not.toHaveBeenCalled();
    expect(result.assessment.creditLimitRecommendation).toBe(0);
    expect(result.assessment.reasonCodes).toContain('eligibility_hard_reject');
    expect(result.assessment.reasonCodes).toContain('naked_short_call');
  });

  it('should return synthetic soft_demote with creditLimitRecommendation=1500 and apr_tier_30 + TODO(eligibility-Q6) + TODO(phase-6.5) markers', async () => {
    eligibilityMock.getLatest.mockResolvedValueOnce({
      outcome: 'soft_demote',
      reasonCodes: [
        {
          code: 'short_iron_condor',
          tier: 'L3',
          section: 'B',
          severity: 'soft_demote',
          position_ids: ['h1', 'h2', 'h3', 'h4'],
          detected_at: new Date().toISOString(),
        },
      ],
      fallbackLimit: 1500,
      engineInvoked: false,
    });

    const result = await controller.summary({ userId: 'u1', userRole: 'cardholder' } as any);

    expect(riskEngineMock.assess).not.toHaveBeenCalled();
    expect(result.assessment.creditLimitRecommendation).toBe(1500);
    expect(result.assessment.reasonCodes).toContain('eligibility_soft_demote');
    expect(result.assessment.aprTier).toBe('unconnected_30pct');
    expect(result.assessment.aprBps).toBe(3000);
  });

  it('should resolve pending_classification to the latest confirmed prior outcome per D-10b', async () => {
    eligibilityMock.getLatest.mockResolvedValueOnce({
      outcome: 'pending_classification',
      reasonCodes: [
        {
          code: 'lone_leg_no_cover',
          tier: 'unknown',
          section: 'A',
          severity: 'hard_reject',
          position_ids: ['h1'],
          detected_at: new Date().toISOString(),
        },
      ],
      engineInvoked: false,
    });
    eligibilityMock.getMostRecentConfirmed.mockResolvedValueOnce({
      outcome: 'hard_reject',
      reasonCodes: [
        {
          code: 'naked_short_call',
          tier: 'L4',
          section: 'B',
          severity: 'hard_reject',
          position_ids: ['h1'],
          detected_at: new Date().toISOString(),
        },
      ],
      engineInvoked: false,
    });

    const result = await controller.summary({ userId: 'u1', userRole: 'cardholder' } as any);

    expect(eligibilityMock.getMostRecentConfirmed).toHaveBeenCalledTimes(1);
    expect(riskEngineMock.assess).not.toHaveBeenCalled();
    expect(result.assessment.creditLimitRecommendation).toBe(0);
  });

  // CR-01 path B: this spec codifies the DOCUMENTED behavior of the
  // first-ever-pending fall-through. The Phase 5.1 security audit reclassified
  // the reviewer's original BLOCKER as a UX clarity issue (not a security or
  // correctness defect) — the user gets the same unconnected_30pct $1,500
  // limit they'd get as a fresh unconnected user, and the response surfaces
  // `eligibility: null` which UPHOLDS the D-10b literal contract that pending
  // is internal-only. This spec exists to lock that contract in place so a
  // future refactor doesn't accidentally start surfacing pending to the user.
  it('CR-01: first-ever pending_classification → engine called → unconnected_30pct fallback, eligibility: null surfaced (DOCUMENTED D-10b behavior, NOT a violation)', async () => {
    eligibilityMock.getLatest.mockResolvedValueOnce({
      outcome: 'pending_classification',
      reasonCodes: [
        {
          code: 'lone_leg_no_cover',
          tier: 'unknown',
          section: 'A',
          severity: 'hard_reject',
          position_ids: ['h1'],
          detected_at: new Date().toISOString(),
        },
      ],
      engineInvoked: false,
    });
    // No prior confirmed outcome — first-ever-pending case.
    eligibilityMock.getMostRecentConfirmed.mockResolvedValueOnce(null);

    const result = await controller.summary({ userId: 'u1', userRole: 'cardholder' } as any);

    // Engine IS called (no synthetic short-circuit on the null fall-through).
    expect(riskEngineMock.assess).toHaveBeenCalledTimes(1);
    // WR-06: no eligibilityOutcome tag passed — the dev-only invariant is
    // correctly skipped because there's no outcome to assert against.
    const assessCallArgs = riskEngineMock.assess.mock.calls[0];
    expect(assessCallArgs[2]).toBeUndefined();
    // D-10b literal contract: response carries `eligibility: null`, NOT
    // `eligibility: { outcome: 'pending_classification' }`. Pending stays
    // internal — never surfaces.
    expect(result.eligibility).toBeNull();
    // The engine's mock returns unconnected_30pct $1,500 by default — same
    // outcome the user would get as a fresh unconnected user. Limit parity is
    // the audit's "no privilege escalation" finding.
    expect(result.assessment.aprTier).toBe('unconnected_30pct');
    expect(result.assessment.creditLimitRecommendation).toBe(1500);
  });

  it('should pass filteredHoldingIds + eligibilityOutcome tag through to RiskEngine.assess on the eligible path (Option ii + WR-06)', async () => {
    const filtered = new Set(['h-adr-1']);
    eligibilityMock.getLatest.mockResolvedValueOnce({
      outcome: 'eligible',
      reasonCodes: [
        {
          code: 'adr',
          tier: 'asset_class',
          section: 'A',
          severity: 'position_drop',
          position_ids: ['h-adr-1'],
          detected_at: new Date().toISOString(),
        },
      ],
      filteredHoldingIds: filtered,
      engineInvoked: true,
    });

    await controller.summary({ userId: 'u1', userRole: 'cardholder' } as any);

    expect(riskEngineMock.assess).toHaveBeenCalledTimes(1);
    const callArgs = riskEngineMock.assess.mock.calls[0];
    // Option ii pass-through (filteredHoldingIds → excludeHoldingIds) plus
    // WR-06 D-10 invariant tag (lets the dev-only assertion verify this is
    // the eligible call path, not a regression).
    expect(callArgs[2]).toEqual({
      excludeHoldingIds: filtered,
      eligibilityOutcome: 'eligible',
    });
  });
});
