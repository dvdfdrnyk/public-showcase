/**
 * The sim's tick cadence comes from a request body (`params.speed`). Only the
 * cadence table's own entries count; inherited keys fall back to 1 s instead
 * of handing setInterval a non-number delay (which fires every 1 ms).
 */
import { speedToMs, varCadence } from './engine';

describe('speedToMs', () => {
  it('maps the supported speeds', () => {
    expect(speedToMs(1)).toBe(1000);
    expect(speedToMs(10)).toBe(100);
    expect(speedToMs(100)).toBe(10);
  });

  it('falls back to 1000 ms for anything else, inherited keys included', () => {
    for (const s of [0, 3, -1, 1e9, NaN, 'constructor', '__proto__', 'toString'] as unknown[]) {
      expect(speedToMs(s as number)).toBe(1000);
      expect(varCadence(s as number)).toBe(1);
    }
  });
});
