import { buildSimVerdict } from './sim-verdict';

const STARTED = new Date('2026-06-04T12:00:00Z');

// Spread-merge so explicit `null` overrides (e.g. mv: null) are honored —
// `??` defaults would silently swallow them (see risk-input.adapter.spec.ts).
function snap(over: {
  day?: number;
  _lastCreditRaw?: number | null;
  smoothedCredit?: number | null;
  mv?: number | null;
  equityMV?: number | null;
  adjustedLTV?: number | null;
}) {
  const sim = { day: 2, _lastCreditRaw: 18_000, smoothedCredit: 17_500 };
  const cache = { mv: 36_500, equityMV: 35_500, adjustedLTV: 0.32 };
  if ('day' in over) sim.day = over.day!;
  if ('_lastCreditRaw' in over) sim._lastCreditRaw = over._lastCreditRaw as any;
  if ('smoothedCredit' in over) sim.smoothedCredit = over.smoothedCredit as any;
  if ('mv' in over) cache.mv = over.mv as any;
  if ('equityMV' in over) cache.equityMV = over.equityMV as any;
  if ('adjustedLTV' in over) cache.adjustedLTV = over.adjustedLTV as any;
  return { sim, cache };
}

describe('buildSimVerdict', () => {
  it('maps a populated snapshot to the production verdict shape', () => {
    const f = buildSimVerdict(snap({}), STARTED)!;
    expect(f).toEqual({
      day: 2,
      simDate: '2026-06-05', // STARTED + (day-1)=1 day
      mv: 36_500,
      equityMV: 35_500,
      creditLimit: 18_000,
      smoothedCreditLimit: 17_500,
      ltv: 0.32,
      aprTier: 'connected_12pct',
      aprBps: 1200,
    });
  });

  it('projects simDate forward by (day-1) calendar days', () => {
    expect(buildSimVerdict(snap({ day: 1 }), STARTED)!.simDate).toBe('2026-06-04');
    expect(buildSimVerdict(snap({ day: 8 }), STARTED)!.simDate).toBe('2026-06-11');
  });

  it('floors credit at 1000 with no upper cap', () => {
    expect(buildSimVerdict(snap({ _lastCreditRaw: 300_000, smoothedCredit: 280_000 }), STARTED)!)
      .toMatchObject({ creditLimit: 300_000, smoothedCreditLimit: 280_000 });
    expect(buildSimVerdict(snap({ _lastCreditRaw: 200, smoothedCredit: 200 }), STARTED)!)
      .toMatchObject({ creditLimit: 1_000, smoothedCreditLimit: 1_000 });
  });

  it('falls back to raw credit for the smoothed line when smoothedCredit is null', () => {
    expect(buildSimVerdict(snap({ smoothedCredit: null, _lastCreditRaw: 12_345 }), STARTED)!)
      .toMatchObject({ creditLimit: 12_345, smoothedCreditLimit: 12_345 });
  });

  it('returns null before a credit pass has run (raw credit missing)', () => {
    expect(buildSimVerdict(snap({ _lastCreditRaw: null }), STARTED)).toBeNull();
  });

  it('returns null when mv is missing', () => {
    expect(buildSimVerdict(snap({ mv: null }), STARTED)).toBeNull();
  });

  it('carries a null LTV through (credit ran but adjustedLTV not yet cached)', () => {
    expect(buildSimVerdict(snap({ adjustedLTV: null }), STARTED)!.ltv).toBeNull();
  });

  it('returns null for a malformed snapshot', () => {
    expect(buildSimVerdict({}, STARTED)).toBeNull();
    expect(buildSimVerdict(null, STARTED)).toBeNull();
  });
});
