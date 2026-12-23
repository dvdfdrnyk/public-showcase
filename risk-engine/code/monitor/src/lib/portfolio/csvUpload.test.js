import { describe, it, expect } from 'vitest';
import { parseReturnsCsv, MIN_RETURNS } from './csvUpload.js';

// Build a payload with N synthetic returns. Useful when we just want enough
// values to pass the MIN_RETURNS gate.
function returnsLine(n, separator = '\n') {
  return Array.from({ length: n }, (_, i) => (i % 2 ? '0.01' : '-0.01')).join(separator);
}

describe('parseReturnsCsv — accepts', () => {
  it('a single-column newline-separated payload', () => {
    const text = returnsLine(50, '\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    expect(r.returns).toBeInstanceOf(Float64Array);
    expect(r.returns).toHaveLength(50);
  });

  it('a comma-separated single-row payload', () => {
    const text = returnsLine(50, ',');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    expect(r.returns).toHaveLength(50);
  });

  it('CR/LF line endings (Windows)', () => {
    const text = returnsLine(40, '\r\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    expect(r.returns).toHaveLength(40);
  });

  it('mixed comma + newline separators', () => {
    const text = `0.01,-0.02,0.03\n0.04,-0.05\n${returnsLine(40, '\n')}`;
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    // 5 explicit + 40 from the line below = 45.
    expect(r.returns).toHaveLength(45);
    expect(r.returns[0]).toBeCloseTo(0.01, 12);
    expect(r.returns[1]).toBeCloseTo(-0.02, 12);
  });

  it('rounds the parsed values exactly to their string form', () => {
    const vals = Array.from({ length: MIN_RETURNS }, (_, i) => (i / 1000).toFixed(6));
    const r = parseReturnsCsv(vals.join('\n'));
    expect(r.ok).toBe(true);
    for (let i = 0; i < r.returns.length; i++) {
      expect(r.returns[i]).toBeCloseTo(parseFloat(vals[i]), 12);
    }
  });
});

describe('parseReturnsCsv — drops', () => {
  it('blank lines without disturbing the count', () => {
    const lines = ['0.01', '', '0.02', '\n', '0.03'];
    // Pad with enough valid values to clear MIN_RETURNS.
    const text = [...lines, returnsLine(30, '\n')].join('\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    // 3 explicit + 30 padding = 33.
    expect(r.returns).toHaveLength(33);
  });

  it('header rows / non-numeric tokens silently', () => {
    const text = `Date,LogReturn\n${returnsLine(40, '\n')}`;
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    // 2 header tokens dropped → 40 valid values.
    expect(r.returns).toHaveLength(40);
  });

  it('Infinity and -Infinity (otherwise downstream VaR would NaN)', () => {
    const text = ['Infinity', '-Infinity', returnsLine(30, '\n')].join('\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    expect(r.returns).toHaveLength(30);
    for (let i = 0; i < r.returns.length; i++) {
      expect(Number.isFinite(r.returns[i])).toBe(true);
    }
  });
});

describe('parseReturnsCsv — rejects', () => {
  it('null / undefined / non-string input', () => {
    expect(parseReturnsCsv(null).ok).toBe(false);
    expect(parseReturnsCsv(undefined).ok).toBe(false);
    expect(parseReturnsCsv(42).ok).toBe(false);
  });

  it('an empty string', () => {
    expect(parseReturnsCsv('')).toEqual({ ok: false, error: 'EMPTY', count: 0 });
  });

  it('a purely-non-numeric payload', () => {
    expect(parseReturnsCsv('hello,world\nfoo bar').error).toBe('EMPTY');
  });

  it('a payload with fewer than MIN_RETURNS valid values', () => {
    const text = returnsLine(MIN_RETURNS - 1, '\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('TOO_FEW_VALUES');
    expect(r.count).toBe(MIN_RETURNS - 1);
  });

  it('exactly MIN_RETURNS - 1 values even when padded with non-numerics', () => {
    const text = ['Date,Return,Note', returnsLine(MIN_RETURNS - 1, '\n')].join('\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('TOO_FEW_VALUES');
    expect(r.count).toBe(MIN_RETURNS - 1);
  });

  it('accepts exactly MIN_RETURNS values (boundary)', () => {
    const text = returnsLine(MIN_RETURNS, '\n');
    const r = parseReturnsCsv(text);
    expect(r.ok).toBe(true);
    expect(r.returns).toHaveLength(MIN_RETURNS);
  });
});
