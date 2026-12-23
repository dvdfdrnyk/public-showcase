import { describe, it, expect } from 'vitest';
import { isDemoRefusal } from './demo';

/** A demo refusal (blocked, or over a cap) is told by the demo toast alone (text pass Q11). */
describe('isDemoRefusal', () => {
  const res = (status: number, headers: Record<string, string> = {}) => ({ status, headers: new Headers(headers) });

  it('a blocked write, the daily save cap and the size cap', () => {
    expect(isDemoRefusal(res(403, { 'x-demo-blocked': 'repoFiles' }))).toBe(true);
    expect(isDemoRefusal(res(429, { 'x-demo-limit': 'daily' }))).toBe(true);
    expect(isDemoRefusal(res(429, { 'x-demo-limit': 'size' }))).toBe(true);
  });

  it('not an ordinary refusal, a rate limit, or an unknown action', () => {
    expect(isDemoRefusal(res(403))).toBe(false);
    expect(isDemoRefusal(res(429))).toBe(false);
    expect(isDemoRefusal(res(403, { 'x-demo-blocked': 'nonsense' }))).toBe(false);
    expect(isDemoRefusal(res(500))).toBe(false);
    expect(isDemoRefusal({ status: 403 } as never)).toBe(false);
  });
});
