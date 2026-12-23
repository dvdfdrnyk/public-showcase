import { describe, it, expect } from 'vitest';
import { sumChildren, UNIT_TO_HOURS, type EstimateValue } from './rollup';

/**
 * Unit tests for Phase 17 PC-03 sub-issue rollup arithmetic.
 *
 * Plan 17-02 Wave 2 task 1. Covers the canonical range-arithmetic contract
 * referenced from 17-CONTEXT.md Area #5 (sub-issue rollup) — parent estimate
 * is computed as `low_sum + high_sum` across children, with point estimates
 * treated as zero-width ranges. UNIT_TO_HOURS normalizes mixed-unit inputs
 * into hours (canonical unit; matches the OQ-11/C-37 unit constraint of
 * hours | days | weeks | months only).
 *
 * Pure module — no Mongo, no Octokit, no I/O. Vitest-only.
 */

describe('rollup.sumChildren', () => {
  it('Test 1: returns null on empty array', () => {
    expect(sumChildren([])).toBeNull();
  });

  it('Test 2: sums two point estimates of identical unit to a point estimate', () => {
    const result = sumChildren([
      { value: 4, unit: 'hours' },
      { value: 2, unit: 'hours' },
    ]);
    expect(result).toEqual({ value: 6, unit: 'hours' });
  });

  it('Test 3: sums one range + one point into a range', () => {
    const result = sumChildren([
      { low: 2, high: 6, unit: 'hours' },
      { value: 4, unit: 'hours' },
    ]);
    expect(result).toEqual({ low: 6, high: 10, unit: 'hours' });
  });

  it('Test 4: normalizes mixed units via UNIT_TO_HOURS (days=8, hours=1)', () => {
    const result = sumChildren([
      { value: 1, unit: 'days' }, // = 8 hours
      { value: 4, unit: 'hours' }, // = 4 hours
    ]);
    expect(result).toEqual({ value: 12, unit: 'hours' });
  });

  it('Test 5: returns point form when low === high after summation', () => {
    const result = sumChildren([
      { value: 2, unit: 'hours' },
      { value: 2, unit: 'hours' },
    ]);
    expect(result).toEqual({ value: 4, unit: 'hours' });
  });

  it('Test 6: all-point inputs collapse to point form (cannot produce non-degenerate range)', () => {
    // Constructively: any list composed entirely of point estimates has
    // low === high at every stage, so the final result must be point form.
    const inputs: EstimateValue[] = [
      { value: 1, unit: 'hours' },
      { value: 2, unit: 'hours' },
      { value: 3, unit: 'hours' },
    ];
    const result = sumChildren(inputs);
    expect(result).toEqual({ value: 6, unit: 'hours' });
    // Type guard: result must NOT have low/high fields when all inputs are points.
    expect(result && 'low' in result ? result.low : undefined).toBeUndefined();
    expect(result && 'high' in result ? result.high : undefined).toBeUndefined();
  });
});

describe('rollup.UNIT_TO_HOURS', () => {
  it('exposes the canonical hour-conversion table (hours=1, days=8, weeks=40, months=160)', () => {
    expect(UNIT_TO_HOURS.hours).toBe(1);
    expect(UNIT_TO_HOURS.days).toBe(8);
    expect(UNIT_TO_HOURS.weeks).toBe(40);
    expect(UNIT_TO_HOURS.months).toBe(160);
  });
});
