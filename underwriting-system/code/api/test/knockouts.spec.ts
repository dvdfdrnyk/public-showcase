// knockouts.spec.ts — Stage 1 binary-knockout unit spec (Plan 10-11, Task 1 — req 10,
// T-10-49/50). Runs in the FAST unit runner (jest.config.js; no DB). evaluateKnockouts is
// a pure function over a ScrubSnapshot + detected positions + the structured criteria
// (the LenderCriteriaDto shape from 10-10), so it is exercised directly with plain inputs.
//
// The acceptance bar (10-11 Task 1): each failed hard criterion produces a PLAIN-ENGLISH
// reason STRING (not a code), and the disqualification strings match the design-prompt
// screen-6 examples verbatim ("Monthly revenue below $75k minimum", "Restricted industry:
// Full-service restaurants", "Max positions exceeded: 2 existing"). A merchant clearing all
// hard criteria survives to Stage 2 (passed=true, reasons=[]).
//
// Alongside the pass/fail reasons, evaluateKnockouts emits `details`: the full per-axis
// actual-vs-required breakdown (a CriterionDetail per EVALUATED criterion, passing AND failing)
// for the lender-qualification-demo. The final describe block covers that structured output.
import { evaluateKnockouts } from '../src/matching/knockouts';
import type { LenderCriteria, ScrubSnapshot } from '../src/matching/types';

// A roomy criteria box a healthy merchant clears on every axis. Each test tightens ONE
// axis so the assertion isolates the single knockout it is proving.
const baseCriteria: LenderCriteria = {
  minMonthlyRevenue: 50_000,
  minTimeInBusinessMonths: 6,
  ficoFloor: 580,
  restrictedIndustries: [],
  restrictedStates: [],
  maxExistingPositions: 3,
  positionAppetite: 1,
  maxNegativeDays: 10,
  nsfTolerance: 5,
  advanceSizeMin: 10_000,
  advanceSizeMax: 500_000,
  minAverageDailyBalance: 5_000,
  advanceMultiple: 1.0,
};

// A healthy merchant that clears the base box with wide headroom on every axis.
const healthyScrub: ScrubSnapshot = {
  monthlyRevenue: 120_000,
  timeInBusinessMonths: 36,
  fico: 700,
  naics: '541110', // legal services — not in any restricted list below
  state: 'NY',
  averageDailyBalance: 40_000,
  negativeDays: 1,
  nsfCount: 0,
  requestedAdvance: 80_000,
};

describe('evaluateKnockouts — Stage 1 binary knockouts [Plan 10-11]', () => {
  it('a merchant clearing every hard criterion survives to Stage 2 (passed, no reasons)', () => {
    const res = evaluateKnockouts(healthyScrub, [], baseCriteria);
    expect(res.passed).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('below the minimum monthly revenue -> disqualified with the design-prompt string', () => {
    const criteria = { ...baseCriteria, minMonthlyRevenue: 75_000 };
    const scrub = { ...healthyScrub, monthlyRevenue: 60_000 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.passed).toBe(false);
    const r = res.reasons.find((x) => x.criterion === 'minMonthlyRevenue');
    expect(r).toBeDefined();
    // Verbatim screen-6 example: "Monthly revenue below $75k minimum".
    expect(r!.reason).toBe('Monthly revenue below $75k minimum');
  });

  it('a restricted NAICS industry -> disqualified with the industry reason', () => {
    // 722511 = full-service restaurants; the reason reads the merchant's plain industry name.
    const criteria = { ...baseCriteria, restrictedIndustries: ['722511'] };
    const scrub = { ...healthyScrub, naics: '722511' };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.passed).toBe(false);
    const r = res.reasons.find((x) => x.criterion === 'restrictedIndustries');
    expect(r).toBeDefined();
    // The reason names the merchant's industry: "Restricted industry: Full-service restaurants".
    expect(r!.reason).toBe('Restricted industry: Full-service restaurants');
  });

  it('a restricted NAICS prefix (sector-level) still knocks out (membership by prefix)', () => {
    // The lender restricts the whole 722 sector (food service & drinking places); a
    // 6-digit merchant NAICS under it is knocked out.
    const criteria = { ...baseCriteria, restrictedIndustries: ['722'] };
    const scrub = { ...healthyScrub, naics: '722511' };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.passed).toBe(false);
    expect(res.reasons.some((x) => x.criterion === 'restrictedIndustries')).toBe(true);
  });

  it('a restricted state -> disqualified with the state reason', () => {
    const criteria = { ...baseCriteria, restrictedStates: ['CA'] };
    const scrub = { ...healthyScrub, state: 'CA' };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.passed).toBe(false);
    const r = res.reasons.find((x) => x.criterion === 'restrictedStates');
    expect(r).toBeDefined();
    expect(r!.reason).toBe('Restricted state: CA');
  });

  it('more existing positions than the lender tolerates -> the positions reason (counts positions, not amounts)', () => {
    const criteria = { ...baseCriteria, maxExistingPositions: 1 };
    // Two detected positions (D-15: counted by detected position, never by amount).
    const positions = [
      { funderGuess: 'Synthetic Funder A', cadence: 'daily' as const },
      { funderGuess: 'Synthetic Funder B', cadence: 'weekly' as const },
    ];
    const res = evaluateKnockouts(healthyScrub, positions, criteria);
    expect(res.passed).toBe(false);
    const r = res.reasons.find((x) => x.criterion === 'maxExistingPositions');
    expect(r).toBeDefined();
    // Verbatim screen-6 example: "Max positions exceeded: 2 existing".
    expect(r!.reason).toBe('Max positions exceeded: 2 existing');
  });

  it('dismissed positions are not counted toward the max-positions knockout', () => {
    const criteria = { ...baseCriteria, maxExistingPositions: 1 };
    const positions = [
      { funderGuess: 'Synthetic Funder A', cadence: 'daily' as const },
      { funderGuess: 'Synthetic Funder B', cadence: 'weekly' as const, status: 'dismissed' as const },
    ];
    const res = evaluateKnockouts(healthyScrub, positions, criteria);
    // Only one ACTIVE (detected/confirmed) position remains -> clears maxExistingPositions=1.
    expect(res.reasons.some((x) => x.criterion === 'maxExistingPositions')).toBe(false);
  });

  it('below the FICO floor -> disqualified with the FICO reason', () => {
    const criteria = { ...baseCriteria, ficoFloor: 650 };
    const scrub = { ...healthyScrub, fico: 600 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'ficoFloor')?.reason).toBe(
      'FICO below 650 floor',
    );
  });

  it('a ficoFloor of 0 means no FICO requirement (no knockout even with no/low FICO)', () => {
    const criteria = { ...baseCriteria, ficoFloor: 0 };
    const scrub = { ...healthyScrub, fico: 0 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.some((x) => x.criterion === 'ficoFloor')).toBe(false);
  });

  it('below the minimum time-in-business -> disqualified with the time reason', () => {
    const criteria = { ...baseCriteria, minTimeInBusinessMonths: 12 };
    const scrub = { ...healthyScrub, timeInBusinessMonths: 4 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'minTimeInBusinessMonths')?.reason).toBe(
      'Time in business below 12 months minimum',
    );
  });

  it('more negative days than tolerated -> disqualified with the negative-days reason', () => {
    const criteria = { ...baseCriteria, maxNegativeDays: 3 };
    const scrub = { ...healthyScrub, negativeDays: 9 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'maxNegativeDays')?.reason).toBe(
      'Negative days exceed limit: 9 (max 3)',
    );
  });

  it('more NSF events than tolerated -> disqualified with the NSF reason', () => {
    const criteria = { ...baseCriteria, nsfTolerance: 1 };
    const scrub = { ...healthyScrub, nsfCount: 4 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'nsfTolerance')?.reason).toBe(
      'NSF count exceeds tolerance: 4 (max 1)',
    );
  });

  it('below the minimum average daily balance -> disqualified with the ADB reason', () => {
    const criteria = { ...baseCriteria, minAverageDailyBalance: 20_000 };
    const scrub = { ...healthyScrub, averageDailyBalance: 8_000 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'minAverageDailyBalance')?.reason).toBe(
      'Average daily balance below $20k minimum',
    );
  });

  it('a requested advance below the lender range -> disqualified with the advance-size reason', () => {
    const criteria = { ...baseCriteria, advanceSizeMin: 50_000, advanceSizeMax: 200_000 };
    const scrub = { ...healthyScrub, requestedAdvance: 20_000 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'advanceSize')?.reason).toBe(
      'Requested advance outside range $50k to $200k',
    );
  });

  it('a requested advance above the lender range -> disqualified with the advance-size reason', () => {
    const criteria = { ...baseCriteria, advanceSizeMin: 50_000, advanceSizeMax: 200_000 };
    const scrub = { ...healthyScrub, requestedAdvance: 400_000 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.find((x) => x.criterion === 'advanceSize')?.reason).toBe(
      'Requested advance outside range $50k to $200k',
    );
  });

  it('an absent requested advance does NOT knock out on advance-size (range is informational then)', () => {
    const criteria = { ...baseCriteria, advanceSizeMin: 50_000, advanceSizeMax: 200_000 };
    const scrub = { ...healthyScrub, requestedAdvance: undefined };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.reasons.some((x) => x.criterion === 'advanceSize')).toBe(false);
  });

  it('collects EVERY failed criterion (multiple knockouts on one merchant), each a plain string', () => {
    const criteria = {
      ...baseCriteria,
      minMonthlyRevenue: 200_000,
      restrictedStates: ['NY'],
      maxNegativeDays: 0,
    };
    const scrub = { ...healthyScrub, monthlyRevenue: 60_000, state: 'NY', negativeDays: 5 };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(res.passed).toBe(false);
    const criteriaHit = res.reasons.map((r) => r.criterion).sort();
    expect(criteriaHit).toEqual(
      ['maxNegativeDays', 'minMonthlyRevenue', 'restrictedStates'].sort(),
    );
    // every reason is a non-empty plain-English string, never a bare code
    for (const r of res.reasons) {
      expect(typeof r.reason).toBe('string');
      expect(r.reason.length).toBeGreaterThan(0);
      expect(r.reason).not.toMatch(/^[A-Z_]+$/); // not an UPPER_SNAKE code
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Per-axis criteria details (lender-qualification-demo): evaluateKnockouts emits a CriterionDetail
// per EVALUATED axis — passing AND failing — carrying the merchant's ACTUAL value beside the
// lender's REQUIRED threshold, so "qualifies for A/B, not C — and here's WHY" is legible per axis.
describe('evaluateKnockouts — per-axis criteria details [lender-qualification-demo]', () => {
  /** Find one criterion detail by its readable label. */
  const detail = (
    res: ReturnType<typeof evaluateKnockouts>,
    criterion: string,
  ) => res.details.find((d) => d.criterion === criterion);

  it('a healthy merchant produces a passing detail for every evaluated axis', () => {
    const res = evaluateKnockouts(healthyScrub, [], baseCriteria);
    // Nine always-evaluated axes + advance-size (requestedAdvance present) = 10 details.
    expect(res.details).toHaveLength(10);
    expect(res.details.every((d) => d.pass)).toBe(true);
    // each detail carries a non-empty label + required + actual string and a boolean pass
    for (const d of res.details) {
      expect(typeof d.criterion).toBe('string');
      expect(d.criterion.length).toBeGreaterThan(0);
      expect(typeof d.required).toBe('string');
      expect(d.required.length).toBeGreaterThan(0);
      expect(typeof d.actual).toBe('string');
      expect(d.actual.length).toBeGreaterThan(0);
      expect(typeof d.pass).toBe('boolean');
    }
  });

  it('formats money / FICO / count / state details in the demo display style', () => {
    const criteria = {
      ...baseCriteria,
      minMonthlyRevenue: 10_000,
      ficoFloor: 700,
      maxExistingPositions: 3,
      minAverageDailyBalance: 10_000,
    };
    const scrub = {
      ...healthyScrub,
      monthlyRevenue: 16_200,
      fico: 690,
      averageDailyBalance: 23_400,
    };
    const res = evaluateKnockouts(scrub, [], criteria);

    // money: "$10,000 min" / "$16,200"
    expect(detail(res, 'Min monthly revenue')).toMatchObject({
      required: '$10,000 min',
      actual: '$16,200',
      pass: true,
    });
    // FICO: "700 min" / "690", failing (690 < 700)
    expect(detail(res, 'FICO floor')).toMatchObject({
      required: '700 min',
      actual: '690',
      pass: false,
    });
    // count: "3 max" / "0"
    expect(detail(res, 'Max existing positions')).toMatchObject({
      required: '3 max',
      actual: '0',
      pass: true,
    });
    // ADB money: "$10,000 min" / "$23,400"
    expect(detail(res, 'Min ADB')).toMatchObject({
      required: '$10,000 min',
      actual: '$23,400',
      pass: true,
    });
  });

  it('the FICO detail reads "No requirement" when the floor is 0', () => {
    const res = evaluateKnockouts(healthyScrub, [], { ...baseCriteria, ficoFloor: 0 });
    expect(detail(res, 'FICO floor')).toMatchObject({ required: 'No requirement', pass: true });
  });

  it('the restricted-state detail reads "NY, NJ excluded" / "NY" and fails for a NY merchant', () => {
    const criteria = { ...baseCriteria, restrictedStates: ['NY', 'NJ'] };
    const scrub = { ...healthyScrub, state: 'NY' };
    const res = evaluateKnockouts(scrub, [], criteria);
    expect(detail(res, 'Restricted state')).toMatchObject({
      required: 'NY, NJ excluded',
      actual: 'NY',
      pass: false,
    });
  });

  it('the restricted-industry detail names the code, e.g. "Full-service restaurants (722511)"', () => {
    const criteria = { ...baseCriteria, restrictedIndustries: ['722'] };
    const scrub = { ...healthyScrub, naics: '722511' };
    const res = evaluateKnockouts(scrub, [], criteria);
    const d = detail(res, 'Restricted industry')!;
    expect(d.required).toBe('Restaurants (722) excluded');
    expect(d.actual).toBe('Full-service restaurants (722511)');
    expect(d.pass).toBe(false);
  });

  it('an unknown NAICS falls back to "Industry <code>" (no synthetic mock)', () => {
    const scrub = { ...healthyScrub, naics: '999999' };
    const res = evaluateKnockouts(scrub, [], baseCriteria);
    // No restriction here -> passes, but the actual still resolves the fallback name + the code.
    expect(detail(res, 'Restricted industry')!.actual).toBe('Industry 999999 (999999)');
  });

  it('omits the advance-size detail when the merchant has not requested an advance', () => {
    const scrub = { ...healthyScrub, requestedAdvance: undefined };
    const res = evaluateKnockouts(scrub, [], baseCriteria);
    expect(detail(res, 'Advance size')).toBeUndefined();
    expect(res.details).toHaveLength(9);
  });

  it('is deterministic: identical inputs -> identical details (structural equality)', () => {
    const a = evaluateKnockouts(healthyScrub, [], baseCriteria);
    const b = evaluateKnockouts(healthyScrub, [], baseCriteria);
    expect(JSON.stringify(a.details)).toBe(JSON.stringify(b.details));
  });
});
