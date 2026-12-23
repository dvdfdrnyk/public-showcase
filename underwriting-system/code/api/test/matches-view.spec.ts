// matches-view.spec.ts — the FE view-model mapping unit spec (lender-qualification-demo). Runs in
// the FAST unit runner (no DB): toMatchesView is a pure, deterministic mapping from the engine
// MatchRunView to the FE MatchesView.
//
// The acceptance bar: the per-axis actual-vs-required breakdown (criteriaDetails) is mapped onto
// BOTH qualified[].perCriterion AND disqualified[].perCriterion, so "qualifies for A/B, not C — and
// here's WHY" is legible per axis; the one-line headroomSummary + perLenderCapacity + locked
// handling are preserved; a null run yields a valid empty view.
import { toMatchesView } from '../src/matching/matches-view';
import type { MatchResultView, MatchRunView } from '../src/matching/matching.service';
import type { CriterionDetail } from '../src/matching/types';

const qualifiedDetails: CriterionDetail[] = [
  { criterion: 'Min monthly revenue', required: '$10,000 min', actual: '$16,200', pass: true },
  { criterion: 'FICO floor', required: '600 min', actual: '690', pass: true },
  { criterion: 'Restricted state', required: 'CA, VT excluded', actual: 'NY', pass: true },
];

const disqualifiedDetails: CriterionDetail[] = [
  { criterion: 'FICO floor', required: '700 min', actual: '690', pass: false },
  { criterion: 'Min monthly revenue', required: '$6,000 min', actual: '$16,200', pass: true },
];

/** A fit-score contributions array (drives deriveHeadroomSummary for a qualified row). */
const contributions = [
  { criterion: 'revenue', headroom: 1, weight: 30, contribution: 30 },
  { criterion: 'fico', headroom: 1, weight: 15, contribution: 15 },
  { criterion: 'affinity', tier: 'none', bonusPoints: 0 },
];

function qualifiedResult(overrides: Partial<MatchResultView> = {}): MatchResultView {
  return {
    lenderId: 'l1',
    lenderName: 'Fallowmere Capital Partners',
    criteriaVersionId: 'cv1',
    qualified: true,
    fitScore: 92,
    perCriterion: contributions,
    criteriaDetails: qualifiedDetails,
    knockoutReason: null,
    knockoutReasons: [],
    locked: false,
    unlockDate: null,
    perLenderCapacity: {
      supportableAdvance: 72000,
      revenueHeadroom: 0.5,
      balanceHeadroom: 0.5,
      inputs: {},
    },
    ...overrides,
  };
}

function disqualifiedResult(overrides: Partial<MatchResultView> = {}): MatchResultView {
  return {
    lenderId: 'l2',
    lenderName: 'Larkmoor Capital Funding',
    criteriaVersionId: 'cv2',
    qualified: false,
    fitScore: null,
    perCriterion: [],
    criteriaDetails: disqualifiedDetails,
    knockoutReason: 'FICO below 700 floor',
    knockoutReasons: [{ criterion: 'ficoFloor', reason: 'FICO below 700 floor' }],
    locked: false,
    unlockDate: null,
    perLenderCapacity: null,
    ...overrides,
  };
}

function run(results: MatchResultView[]): MatchRunView {
  return { matchRunId: 'mr1', dealId: 'd01', results };
}

describe('toMatchesView — engine run -> FE MatchesView [lender-qualification-demo]', () => {
  it('a null run yields a valid empty view (FE never crashes on a missing run)', () => {
    expect(toMatchesView('d01', null)).toEqual({ dealId: 'd01', qualified: [], disqualified: [] });
  });

  it('maps the per-axis criteria details onto a QUALIFIED row perCriterion (required/actual/pass)', () => {
    const view = toMatchesView('d01', run([qualifiedResult()]));
    expect(view.qualified).toHaveLength(1);
    expect(view.qualified[0].perCriterion).toEqual(qualifiedDetails);
    // headroomSummary is derived from the fit contributions (both axes fully cleared here)
    expect(typeof view.qualified[0].headroomSummary).toBe('string');
    expect(view.qualified[0].headroomSummary.length).toBeGreaterThan(0);
    // per-lender capacity is carried through as the FE shape
    expect(view.qualified[0].perLenderCapacity).toMatchObject({
      supportableAdvance: 72000,
      clearsFloors: true,
    });
  });

  it('maps the per-axis criteria details onto a DISQUALIFIED row perCriterion (WHY it failed)', () => {
    const view = toMatchesView('d01', run([disqualifiedResult()]));
    expect(view.disqualified).toHaveLength(1);
    expect(view.disqualified[0].reason).toBe('FICO below 700 floor');
    expect(view.disqualified[0].perCriterion).toEqual(disqualifiedDetails);
    // the failing axis is visible with pass:false
    const failing = view.disqualified[0].perCriterion!.filter((c) => !c.pass);
    expect(failing).toHaveLength(1);
    expect(failing[0].criterion).toBe('FICO floor');
  });

  it('omits `locked` on an unlocked row and includes it (with reason + unlockDate) when locked', () => {
    const unlocked = toMatchesView('d01', run([qualifiedResult()]));
    expect(unlocked.qualified[0].locked).toBeUndefined();

    const locked = toMatchesView(
      'd01',
      run([qualifiedResult({ locked: true, unlockDate: '2026-06-21T00:00:00.000Z' })]),
    );
    expect(locked.qualified[0].locked).toBeDefined();
    expect(locked.qualified[0].locked!.unlockDate).toBe('2026-06-21T00:00:00.000Z');
    expect(locked.qualified[0].locked!.reason).toContain('2026-06-21');
  });

  it('narrows the details to exactly {criterion, required, actual, pass} (no engine leakage)', () => {
    const view = toMatchesView('d01', run([disqualifiedResult()]));
    for (const c of view.disqualified[0].perCriterion!) {
      expect(Object.keys(c).sort()).toEqual(['actual', 'criterion', 'pass', 'required']);
    }
  });
});
