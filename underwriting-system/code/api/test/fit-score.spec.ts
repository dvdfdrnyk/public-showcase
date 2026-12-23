// fit-score.spec.ts — Stage-2 deterministic weighted-headroom fit-score unit spec
// (Plan 10-11, Task 2 — req 10 determinism + req 13 explainability; T-10-49/50).
// Runs in the FAST unit runner (no DB). fitScore is a pure function over a ScrubSnapshot
// + the structured criteria + the per-lender weight map.
//
// The acceptance bar (10-11 Task 2):
//   - returns an INTEGER 0-100 with a per-criterion `contributions` breakdown
//   - DETERMINISTIC: identical inputs -> identical score (call twice, assert equal)
//   - a wide-margin merchant scores higher than a barely-clearing one
//   - the contributions are consistent with the score (Σ headroom*weight / Σ weight)
//   - the documented default weights (D-13) apply when a weight is omitted
import { DEFAULT_FIT_WEIGHTS, fitScore } from '../src/matching/fit-score';
import type {
  FitContribution,
  FitWeights,
  LenderCriteria,
  ScrubSnapshot,
} from '../src/matching/types';

/** Narrow the contributions to the five WEIGHTED-headroom axes (drop the affinity bonus row). */
const axisRows = (
  contributions: Array<{ criterion: string }>,
): FitContribution[] =>
  contributions.filter((c) => c.criterion !== 'affinity') as FitContribution[];

const criteria: LenderCriteria = {
  minMonthlyRevenue: 75_000,
  minTimeInBusinessMonths: 12,
  ficoFloor: 600,
  restrictedIndustries: [],
  restrictedStates: [],
  maxExistingPositions: 3,
  positionAppetite: 1,
  maxNegativeDays: 10,
  nsfTolerance: 5,
  advanceSizeMin: 10_000,
  advanceSizeMax: 500_000,
  minAverageDailyBalance: 10_000,
  advanceMultiple: 1.0,
};

// A merchant that clears every threshold by a WIDE margin (lots of headroom).
const wideMargin: ScrubSnapshot = {
  monthlyRevenue: 300_000, // 4x the 75k floor
  timeInBusinessMonths: 120, // 10x the 12-month floor
  fico: 780, // well above the 600 floor
  naics: '541110',
  state: 'NY',
  averageDailyBalance: 80_000, // 8x the 10k floor
  negativeDays: 0,
  nsfCount: 0,
  requestedAdvance: 100_000,
};

// A merchant that BARELY clears every threshold (almost no headroom).
const barelyClearing: ScrubSnapshot = {
  monthlyRevenue: 76_000, // just over the 75k floor
  timeInBusinessMonths: 13, // just over the 12-month floor
  fico: 605, // just over the 600 floor
  naics: '541110',
  state: 'NY',
  averageDailyBalance: 10_500, // just over the 10k floor
  negativeDays: 9, // near the 10-day limit
  nsfCount: 4, // near the 5-NSF tolerance
  requestedAdvance: 100_000,
};

describe('fitScore — Stage-2 deterministic weighted-headroom score [Plan 10-11]', () => {
  it('returns an INTEGER in [0,100] with a per-criterion contributions breakdown', () => {
    const res = fitScore(wideMargin, criteria, DEFAULT_FIT_WEIGHTS);
    expect(Number.isInteger(res.score)).toBe(true);
    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(Array.isArray(res.contributions)).toBe(true);
    expect(res.contributions.length).toBeGreaterThan(0);
    // every AXIS contribution exposes the criterion, its [0,1] headroom, the weight, the product
    for (const c of axisRows(res.contributions)) {
      expect(typeof c.criterion).toBe('string');
      expect(c.headroom).toBeGreaterThanOrEqual(0);
      expect(c.headroom).toBeLessThanOrEqual(1);
      expect(c.weight).toBeGreaterThanOrEqual(0);
      expect(c.contribution).toBeCloseTo(c.headroom * c.weight, 9);
    }
  });

  it('is DETERMINISTIC: identical inputs -> identical score and contributions (req 10)', () => {
    const a = fitScore(barelyClearing, criteria, DEFAULT_FIT_WEIGHTS);
    const b = fitScore(barelyClearing, criteria, DEFAULT_FIT_WEIGHTS);
    expect(a.score).toBe(b.score);
    expect(JSON.stringify(a.contributions)).toBe(JSON.stringify(b.contributions));
  });

  it('a wide-margin merchant scores STRICTLY higher than a barely-clearing one', () => {
    const wide = fitScore(wideMargin, criteria, DEFAULT_FIT_WEIGHTS);
    const barely = fitScore(barelyClearing, criteria, DEFAULT_FIT_WEIGHTS);
    expect(wide.score).toBeGreaterThan(barely.score);
  });

  it('the base equals round(100 * Σ(headroom*weight) / Σ(weight)) over the axis contributions (none affinity)', () => {
    const res = fitScore(wideMargin, criteria, DEFAULT_FIT_WEIGHTS, undefined, 'none');
    const axes = axisRows(res.contributions);
    const sumWeighted = axes.reduce((s, c) => s + c.headroom * c.weight, 0);
    const sumWeights = axes.reduce((s, c) => s + c.weight, 0);
    const expected = Math.round((100 * sumWeighted) / sumWeights);
    expect(res.score).toBe(expected);
  });

  it('a maxed-out merchant (full headroom on every axis) scores 100', () => {
    const maxed: ScrubSnapshot = {
      ...wideMargin,
      monthlyRevenue: 10_000_000,
      timeInBusinessMonths: 1200,
      fico: 850,
      averageDailyBalance: 10_000_000,
      negativeDays: 0,
      nsfCount: 0,
    };
    const res = fitScore(maxed, criteria, DEFAULT_FIT_WEIGHTS);
    expect(res.score).toBe(100);
  });

  it('uses the documented DEFAULT weights when the weight map is omitted/partial (D-13)', () => {
    const full = fitScore(wideMargin, criteria, DEFAULT_FIT_WEIGHTS);
    const omitted = fitScore(wideMargin, criteria, {});
    expect(omitted.score).toBe(full.score);

    // a partial map overrides only the named knob; the rest fall back to defaults
    const partial: FitWeights = { revenue: 100 };
    const res = fitScore(wideMargin, criteria, partial);
    const axes = axisRows(res.contributions);
    const revWeight = axes.find((c) => c.criterion === 'revenue')!.weight;
    const ficoWeight = axes.find((c) => c.criterion === 'fico')!.weight;
    expect(revWeight).toBe(100);
    expect(ficoWeight).toBe(DEFAULT_FIT_WEIGHTS.fico);
  });

  it('weights the SAME headroom higher when its weight is higher (weight actually matters)', () => {
    // A merchant with strong revenue headroom but weak balance headroom.
    const lopsided: ScrubSnapshot = {
      ...barelyClearing,
      monthlyRevenue: 300_000, // strong revenue headroom
      averageDailyBalance: 10_200, // weak balance headroom
    };
    const revenueHeavy = fitScore(lopsided, criteria, {
      revenue: 100,
      timeInBusiness: 1,
      fico: 1,
      positions: 1,
      averageDailyBalance: 1,
    });
    const balanceHeavy = fitScore(lopsided, criteria, {
      revenue: 1,
      timeInBusiness: 1,
      fico: 1,
      positions: 1,
      averageDailyBalance: 100,
    });
    // weighting the strong axis heavily beats weighting the weak axis heavily
    expect(revenueHeavy.score).toBeGreaterThan(balanceHeavy.score);
  });

  it('the position-appetite criterion rewards a clean (zero-position) deal over a stacked one', () => {
    const clean = fitScore(wideMargin, criteria, DEFAULT_FIT_WEIGHTS, { existingPositions: 0 });
    const stacked = fitScore(wideMargin, criteria, DEFAULT_FIT_WEIGHTS, { existingPositions: 2 });
    expect(clean.score).toBeGreaterThanOrEqual(stacked.score);
    const cleanPos = axisRows(clean.contributions).find((c) => c.criterion === 'positions')!;
    const stackedPos = axisRows(stacked.contributions).find((c) => c.criterion === 'positions')!;
    expect(cleanPos.headroom).toBeGreaterThan(stackedPos.headroom);
  });
});

// ---------------------------------------------------------------------------------------------
// Affinity bonus (D-14 user-approved revision): the broker<->lender relationship is a
// POSITIVE-ONLY additive bonus on the fit score (none -> +0, preferred -> +5, strong -> +10
// via AFFINITY_MAX_BONUS_POINTS=10). It is applied as round(min(100, base + bonus)) so it NEVER
// lowers a score and is capped at 100; a separate affinity row is added to contributions.
// The worked-example base for `criteria` + `northgate` is 72 (see 10-FIT-SCORE-FORMULA.md).
describe('fitScore — affinity bonus [Plan 10-11, D-14]', () => {
  // The 10-FIT-SCORE-FORMULA.md worked example: base = 72 for this (criteria, merchant) pair
  // with 1 active position.
  const northgate: ScrubSnapshot = {
    monthlyRevenue: 120_000,
    timeInBusinessMonths: 36,
    fico: 700,
    naics: '541110',
    state: 'NY',
    averageDailyBalance: 38_400,
    negativeDays: 2,
    nsfCount: 1,
    requestedAdvance: 100_000,
  };
  const pos = { existingPositions: 1 };

  it('a `none` affinity leaves the 5-axis base unchanged (the worked example, 72)', () => {
    const none = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'none');
    expect(none.score).toBe(72);
  });

  it('a `strong` affinity adds the FULL bonus (72 -> 82)', () => {
    const base = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'none').score;
    const strong = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'strong').score;
    expect(base).toBe(72);
    expect(strong).toBe(82); // base + AFFINITY_MAX_BONUS_POINTS (10)
  });

  it('a `preferred` affinity adds HALF the bonus (72 -> 77)', () => {
    const preferred = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'preferred').score;
    expect(preferred).toBe(77); // base 72 + 5
  });

  it('the bonus NEVER lowers a score: strong >= preferred >= none for the same deal', () => {
    const none = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'none').score;
    const preferred = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'preferred').score;
    const strong = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'strong').score;
    expect(strong).toBeGreaterThanOrEqual(preferred);
    expect(preferred).toBeGreaterThanOrEqual(none);
  });

  it('a high base + strong affinity is CAPPED at 100 (never > 100)', () => {
    const maxed: ScrubSnapshot = {
      ...northgate,
      monthlyRevenue: 10_000_000,
      timeInBusinessMonths: 1200,
      fico: 850,
      averageDailyBalance: 10_000_000,
    };
    const res = fitScore(maxed, criteria, DEFAULT_FIT_WEIGHTS, { existingPositions: 0 }, 'strong');
    expect(res.score).toBe(100);
    expect(res.score).toBeLessThanOrEqual(100);
  });

  it('is DETERMINISTIC with affinity: identical inputs -> identical score (call twice)', () => {
    const a = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'strong');
    const b = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'strong');
    expect(a.score).toBe(b.score);
    expect(JSON.stringify(a.contributions)).toBe(JSON.stringify(b.contributions));
  });

  it('contributions include a distinct affinity row {criterion, tier, bonusPoints}', () => {
    const strong = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'strong');
    const affinityRow = strong.contributions.find((c) => c.criterion === 'affinity') as {
      criterion: 'affinity';
      tier: string;
      bonusPoints: number;
    };
    expect(affinityRow).toBeDefined();
    expect(affinityRow.tier).toBe('strong');
    expect(affinityRow.bonusPoints).toBe(10);
    // the five averaged axes are still present and unchanged in shape
    const axes = strong.contributions.filter((c) => c.criterion !== 'affinity');
    expect(axes.length).toBe(5);
  });

  it('defaults to `none` (no bonus) when affinity is omitted', () => {
    const omitted = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos);
    const none = fitScore(northgate, criteria, DEFAULT_FIT_WEIGHTS, pos, 'none');
    expect(omitted.score).toBe(none.score);
    expect(omitted.score).toBe(72);
  });
});
