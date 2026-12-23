import { normalizeReturns } from './normalize-returns';

describe('normalizeReturns', () => {
  it('passes a plain numeric array through', () => {
    expect(normalizeReturns([0.01, -0.02, 0.03])).toEqual([0.01, -0.02, 0.03]);
  });

  it('coerces the Float64Array-serialized object form, preserving numeric-key order', () => {
    // JSON.stringify(Float64Array.from([a,b,c])) → {"0":a,"1":b,"2":c}
    const obj = { '2': 0.03, '0': 0.01, '1': -0.02 } as unknown;
    expect(normalizeReturns(obj)).toEqual([0.01, -0.02, 0.03]);
  });

  it('drops non-finite + non-numeric tokens', () => {
    expect(normalizeReturns([0.01, 'x', NaN, Infinity, -0.02] as unknown[])).toEqual([0.01, -0.02]);
  });

  it('returns null for fewer than 2 usable observations (pearson/histVaR floor)', () => {
    expect(normalizeReturns([0.01])).toBeNull();
    expect(normalizeReturns([])).toBeNull();
  });

  it('returns null for null / undefined / scalar input', () => {
    expect(normalizeReturns(null)).toBeNull();
    expect(normalizeReturns(undefined)).toBeNull();
    expect(normalizeReturns(42 as unknown)).toBeNull();
  });
});
