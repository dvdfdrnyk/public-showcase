import { computeSensTableRows } from './sensitivity';
import { mvCeiling, utilMultiplier } from '@23-street/risk-core/compute/credit';

describe('computeSensTableRows', () => {
  it('returns seven label-only placeholder rows when equityMV is null', () => {
    const rows = computeSensTableRows({
      equityMV: null,
      cash: 10_000,
      haircut10d: 0.12,
      blendedLTV: 0.5,
    });

    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.label)).toEqual([
      '−30%',
      '−20%',
      '−10%',
      'Current',
      '+10%',
      '+20%',
      '+30%',
    ]);
    for (const r of rows) {
      expect(r.scenEqMV).toBeNull();
      expect(r.credLim).toBeNull();
      expect(r.unadjLTV).toBeNull();
      expect(r.adjLTV).toBeNull();
      expect(r.isTierChange).toBe(false);
    }
    expect(rows[3].isCurrent).toBe(true);
    expect(rows.filter((r) => r.isCurrent)).toHaveLength(1);
  });

  it('returns placeholder rows when haircut10d is null even if equityMV present', () => {
    const rows = computeSensTableRows({
      equityMV: 500_000,
      cash: 0,
      haircut10d: null,
      blendedLTV: 0.5,
    });

    expect(rows).toHaveLength(7);
    for (const r of rows) expect(r.scenEqMV).toBeNull();
  });

  it('flags the multiplier=1.00 row as the current baseline', () => {
    const rows = computeSensTableRows({
      equityMV: 300_000,
      cash: 0,
      haircut10d: 0.1,
      blendedLTV: 0.5,
    });

    const currentRows = rows.filter((r) => r.isCurrent);
    expect(currentRows).toHaveLength(1);
    expect(rows[3].isCurrent).toBe(true);
    expect(rows[3].label).toBe('Current');
    expect(rows[3].scenEqMV).toBe(300_000); // mult=1.0
  });

  it('first row has prevLTV=null and isTierChange=false (no prior row to compare)', () => {
    const rows = computeSensTableRows({
      equityMV: 1_000_000,
      cash: 0,
      haircut10d: 0.1,
      blendedLTV: 0.5,
    });

    expect(rows[0].prevLTV).toBeNull();
    expect(rows[0].isTierChange).toBe(false);
  });

  it('detects tier changes at LTV-ladder boundaries (100k crossing)', () => {
    // equityMV=110_000 with no cash → scenarios:
    //   0.7 × 110k = 77k    → ltvFromMV(77k)  = 0.40
    //   0.8 × 110k = 88k    → ltvFromMV(88k)  = 0.40
    //   0.9 × 110k = 99k    → ltvFromMV(99k)  = 0.40
    //   1.0 × 110k = 110k   → ltvFromMV(110k) = 0.45  ← tier change
    //   1.1 × 110k = 121k   → ltvFromMV(121k) = 0.45
    //   1.2 × 110k = 132k   → ltvFromMV(132k) = 0.45
    //   1.3 × 110k = 143k   → ltvFromMV(143k) = 0.45
    const rows = computeSensTableRows({
      equityMV: 110_000,
      cash: 0,
      haircut10d: 0.1,
      blendedLTV: 0.5,
    });

    expect(rows[0].unadjLTV).toBe(0.4);
    expect(rows[1].unadjLTV).toBe(0.4);
    expect(rows[2].unadjLTV).toBe(0.4);
    expect(rows[3].unadjLTV).toBe(0.45); // 110k crosses the 100k tier boundary
    expect(rows[4].unadjLTV).toBe(0.45);

    expect(rows[1].isTierChange).toBe(false); // 0.40 → 0.40
    expect(rows[2].isTierChange).toBe(false); // 0.40 → 0.40
    expect(rows[3].isTierChange).toBe(true); // 0.40 → 0.45 boundary
    expect(rows[4].isTierChange).toBe(false); // 0.45 → 0.45
    expect(rows[3].prevLTV).toBe(0.4); // carries prior row's value
  });

  it('matches computeBlendedCredit pipeline exactly at multiplier=1.00', () => {
    // Replicate computeBlendedCredit semantics by hand at the current row:
    //   effColl = scenEqMV·(1 − haircut) + cash
    //   adjLTV  = min(blendedLTV, mvCeiling(scenTotalMV)) × utilMultiplier(prevDayUtil)
    //   credLim = effColl × adjLTV
    const equityMV = 250_000;
    const cash = 50_000;
    const haircut = 0.12;
    const blendedLTV = 0.42;
    const prevDayUtil = 0.55; // utilMultiplier(0.55) = 0.95

    const rows = computeSensTableRows({
      equityMV,
      cash,
      haircut10d: haircut,
      blendedLTV,
      prevDayUtil,
    });

    const current = rows[3];
    const scenTotalMV = equityMV + cash; // 300k
    const expectedCeiling = mvCeiling(scenTotalMV); // 0.40 at 300k
    const expectedEffLTV = Math.min(blendedLTV, expectedCeiling); // 0.40
    const expectedAdjLTV = expectedEffLTV * utilMultiplier(prevDayUtil); // 0.40 × 0.95 = 0.38
    const expectedEffColl = equityMV * (1 - haircut) + cash; // 250k·0.88 + 50k = 270k
    const expectedCredLim = expectedEffColl * expectedAdjLTV;

    expect(current.adjLTV).toBeCloseTo(expectedAdjLTV, 12);
    expect(current.effColl).toBeCloseTo(expectedEffColl, 6);
    expect(current.credLim).toBeCloseTo(expectedCredLim, 6);
    expect(current.varHcut).toBeCloseTo(equityMV * haircut, 6); // 30k
  });

  it('falls back to mvCeiling when blendedLTV is null', () => {
    const equityMV = 500_000;
    const cash = 0;
    const haircut = 0.1;

    const rows = computeSensTableRows({
      equityMV,
      cash,
      haircut10d: haircut,
      blendedLTV: null,
    });

    const current = rows[3];
    // blendedLTV null → effLTV falls back to mvCeiling(500k) = 0.45
    // prevDayUtil undefined → utilMultiplier(0) = 1.0
    expect(current.adjLTV).toBeCloseTo(mvCeiling(equityMV + cash), 12);
  });

  it('credLim drops monotonically as equity falls (sanity)', () => {
    const rows = computeSensTableRows({
      equityMV: 1_000_000,
      cash: 0,
      haircut10d: 0.1,
      blendedLTV: 0.5,
    });

    // Stepping right-to-left (current → −30%), credLim should not increase.
    // (Equality is allowed when the row sits inside the same tier; strict
    // decrease across the −10%/−20%/−30% rows where MV stays in a single
    // tier is fine because effColl falls linearly.)
    for (let i = 3; i > 0; i--) {
      expect(rows[i - 1].credLim).toBeLessThanOrEqual(rows[i].credLim!);
    }
  });

  it('row 0 (−30%) and row 3 (Current) credLim ratio reflects equity drop', () => {
    // 7.5M stays inside the 5M–10M tier across ±30% (5.25M ≤ MV < 9.75M),
    // so ltvFromMV + mvCeiling are constant and adjLTV stays fixed. With
    // adjLTV constant, credLim scales linearly with effColl, which scales
    // linearly with scenEqMV.
    const equityMV = 7_500_000;
    const cash = 0;
    const haircut = 0.1;
    const blendedLTV = 0.6; // equals mvCeiling at this MV → effLTV = 0.6

    const rows = computeSensTableRows({
      equityMV,
      cash,
      haircut10d: haircut,
      blendedLTV,
    });

    for (const r of rows) expect(r.unadjLTV).toBe(0.7);
    expect(rows.filter((r) => r.isTierChange)).toHaveLength(0);

    const ratio = rows[0].credLim! / rows[3].credLim!;
    expect(ratio).toBeCloseTo(0.7, 6);
  });
});
