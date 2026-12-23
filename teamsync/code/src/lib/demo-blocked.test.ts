/**
 * The demo copy's size cap (04-models C15): a write is refused when the copy
 * is full, or when its own declared size would carry the copy past the cap,
 * so one large save can't overshoot it. Deletes always pass.
 */
import { describe, it, expect } from 'vitest';
import { DEMO_COPY_SIZE_CAP_BYTES, demoCapReached, demoCopyWouldOverfill } from './demo-blocked';

const CAP = DEMO_COPY_SIZE_CAP_BYTES;

describe('demoCopyWouldOverfill', () => {
  it('lets a write that lands exactly on the cap through, and refuses one byte more', () => {
    expect(demoCopyWouldOverfill('PATCH', CAP - 1_000, 1_000)).toBe(false);
    expect(demoCopyWouldOverfill('PATCH', CAP - 1_000, 1_001)).toBe(true);
  });

  it('refuses any write once the copy is full, whatever its size', () => {
    expect(demoCopyWouldOverfill('POST', CAP, 0)).toBe(true);
    expect(demoCopyWouldOverfill('PUT', CAP + 10, 0)).toBe(true);
  });

  it('refuses a large save into a copy well under the cap (the overshoot C15 found)', () => {
    expect(demoCopyWouldOverfill('PATCH', 2 * 1024 * 1024, 3_500_000)).toBe(true);
    expect(demoCopyWouldOverfill('PATCH', 2 * 1024 * 1024, 2_000)).toBe(false);
  });

  it('always lets a delete through, to make room', () => {
    expect(demoCopyWouldOverfill('DELETE', CAP + 10, 4_000_000)).toBe(false);
    expect(demoCopyWouldOverfill('delete', CAP, 0)).toBe(false);
  });

  it('treats a missing or nonsensical declared size as none', () => {
    expect(demoCopyWouldOverfill('POST', CAP - 1, Number.NaN)).toBe(false);
    expect(demoCopyWouldOverfill('POST', CAP - 1, -5)).toBe(false);
    expect(demoCopyWouldOverfill('POST', CAP - 1)).toBe(false);
  });
});

describe('demoCapReached (size)', () => {
  it("answers 'size' for a write whose declared size would cross the cap, before counting the day's saves", async () => {
    // The size check needs no database: it answers before the daily count.
    expect(await demoCapReached('abcd1234', 'POST', CAP - 100, new Date(), 101)).toBe('size');
    expect(await demoCapReached('abcd1234', 'POST', CAP, new Date())).toBe('size');
  });
});
