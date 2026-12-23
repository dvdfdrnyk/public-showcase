import { describe, it, expect } from 'vitest';
import { creditDayDelta } from './CreditDashboard.jsx';
import { fmt$ } from '../../lib/utils/format.js';

// Feature 6b — the SBLOC Credit Dashboard annotates how much the credit limit
// moved during the current sim day (founder ask: "note how much credit limit
// moved for the sim day"). The delta is `smoothedCredit - clDayOpenCredit`,
// where clDayOpenCredit is the engine's day-open baseline (snapshot at each day
// boundary). Both fields ride the ~1Hz var_update SSE frame + the session
// snapshot, so the delta is reconnect/refetch-robust (no frontend-accumulated
// running diff). creditDayDelta isolates that arithmetic for testing without
// the broken-on-clean-checkout React render path.
describe('creditDayDelta — per-sim-day credit-limit movement', () => {
  it('returns the signed positive delta when the limit rose since day open', () => {
    expect(creditDayDelta(512_400, 500_000)).toBe(12_400);
  });

  it('returns the signed negative delta when the limit fell since day open', () => {
    expect(creditDayDelta(491_900, 500_000)).toBe(-8_100);
  });

  it('returns 0 when the limit has not moved since day open', () => {
    expect(creditDayDelta(500_000, 500_000)).toBe(0);
  });

  it('returns null when there is no headline credit yet (sim not started)', () => {
    expect(creditDayDelta(null, 500_000)).toBeNull();
    expect(creditDayDelta(undefined, 500_000)).toBeNull();
  });

  it('returns null before the first day-open baseline exists', () => {
    expect(creditDayDelta(500_000, null)).toBeNull();
    expect(creditDayDelta(500_000, undefined)).toBeNull();
  });

  it('returns null for non-finite inputs (NaN / Infinity guard)', () => {
    expect(creditDayDelta(NaN, 500_000)).toBeNull();
    expect(creditDayDelta(500_000, Infinity)).toBeNull();
  });

  it('formats the way the dashboard renders it: sign + $ + "today"', () => {
    // The component renders `fmt$(dayDelta, { sign: true }) + ' today'` with the
    // dashboard's existing money formatter (− glyph, not ASCII hyphen).
    expect(`${fmt$(creditDayDelta(512_400, 500_000), { sign: true })} today`)
      .toBe('+$12,400.00 today');
    expect(`${fmt$(creditDayDelta(491_900, 500_000), { sign: true })} today`)
      .toBe('−$8,100.00 today');
  });
});
