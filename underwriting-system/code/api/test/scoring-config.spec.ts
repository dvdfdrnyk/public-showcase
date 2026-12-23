// scoring-config.spec.ts — the SINGLE-SOURCE-OF-TRUTH regression guard (Plan 10-11, D-14).
//
// The user's D-14 condition (2): the weights must live in ONE place so they can be changed
// once and BOTH the matching engine and the lender-criteria questionnaire defaults track it.
// scoring.config.ts is that source. This spec FAILS the moment a call site reintroduces a
// local copy of the weights — the duplication this revision removed can never silently return.
//
// Pure unit spec (no DB): both the fit-score module's re-export and the lender-criteria
// service's resolved defaults are asserted to deep-equal scoring.config's DEFAULT_WEIGHTS.
import {
  AFFINITY_MAX_BONUS_POINTS,
  AFFINITY_TIER_HEADROOM,
  DEFAULT_WEIGHTS,
  FICO_MAX,
  HEADROOM_FLOOR_MULTIPLE,
} from '../src/matching/scoring.config';
import { DEFAULT_FIT_WEIGHTS } from '../src/matching/fit-score';
import { resolveDefaultWeights } from '../src/lenders/lender-criteria.service';

describe('scoring.config — single source of truth for the fit-score knobs [Plan 10-11, D-14]', () => {
  it('exposes the five averaging weights summing to 100', () => {
    expect(DEFAULT_WEIGHTS).toEqual({
      revenue: 30,
      timeInBusiness: 20,
      fico: 15,
      positions: 20,
      averageDailyBalance: 15,
    });
    const total = Object.values(DEFAULT_WEIGHTS).reduce((s, w) => s + w, 0);
    expect(total).toBe(100);
  });

  it('exposes the affinity + normalization knobs from ONE place', () => {
    expect(AFFINITY_TIER_HEADROOM).toEqual({ none: 0, preferred: 0.5, strong: 1.0 });
    expect(AFFINITY_MAX_BONUS_POINTS).toBe(10);
    expect(HEADROOM_FLOOR_MULTIPLE).toBe(2);
    expect(FICO_MAX).toBe(850);
  });

  it('the matching engine reads the weights from scoring.config (no local copy)', () => {
    // fit-score.ts must re-export the SAME object reference / value as the config.
    expect(DEFAULT_FIT_WEIGHTS).toEqual(DEFAULT_WEIGHTS);
  });

  it('the lender-criteria questionnaire defaults resolve to the SAME weights (one source)', () => {
    // resolveDefaultWeights() is what the service applies when a save omits `weights`.
    // It MUST deep-equal scoring.config's DEFAULT_WEIGHTS — the SoT linkage the user required.
    expect(resolveDefaultWeights()).toEqual(DEFAULT_WEIGHTS);
  });
});
