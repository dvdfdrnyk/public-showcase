'use client';

/**
 * EstimatePicker — controlled point-or-range estimate picker (Phase 17 PC-03,
 * Plan 17-05; CONTEXT Area #4). Analog: ClassificationPicker.tsx.
 *
 * v2.1.1 surfaces the `manual` tier only (claude_assistant / claude_centric
 * are schema-only until v2.2.X AI auto-estimation). Two modes:
 *   - POINT → { value, unit }
 *   - RANGE → { low, high, unit }
 *
 * Unit allowlist (CONTEXT Area #4 / OQ-11): hours | days | weeks | months.
 * Explicitly NO minutes (too granular) and NO years (out of scope).
 *
 * Plan 20-01 (PC-05 Timeline / C-32) extensions, in place (shared by the
 * Phase 17 create/detail surfaces AND the timeline — NO parallel picker):
 *   - Range auto-fill: toggling point→range fills `high = low + 1` in the same
 *     unit, clamped to the unit ceiling. If `low === max`, produce
 *     `(max - 1)..max` (D-PP-20-04) so the range stays valid (`high > low`).
 *   - Per-unit realistic-range validation: hours 1-24, days 1-31, weeks 1-52,
 *     months 1-12. Out-of-range typed values are clamped on commit (never
 *     emitted out of range; T-20-02) and flagged with an inline hint.
 */

import { useState } from 'react';
import type { EstimateValue, EstimateUnit } from '@/lib/inbox/rollup';

const UNITS: EstimateUnit[] = ['hours', 'days', 'weeks', 'months'];

/**
 * C-32 per-unit realistic ranges [min, max]. Drives both the `<input>`
 * min/max attributes AND the commit-time clamp in `clampToUnit`.
 */
const UNIT_BOUNDS: Record<EstimateUnit, [number, number]> = {
  hours: [1, 24],
  days: [1, 31],
  weeks: [1, 52],
  months: [1, 12],
};

/**
 * The number inputs' `step`: half a unit (1.5 days is a real estimate; finer
 * is noise). The per-unit bounds above stay the inputs' min/max.
 */
const ESTIMATE_STEP = 0.5;

/** Clamp a numeric value into the given unit's [min, max] bounds (NaN → min). */
function clampToUnit(v: number, unit: EstimateUnit): number {
  const [min, max] = UNIT_BOUNDS[unit];
  if (!Number.isFinite(v)) return min;
  return Math.min(Math.max(v, min), max);
}

interface EstimatePickerProps {
  value: EstimateValue | null;
  onChange: (next: EstimateValue | null) => void;
}

function isRange(
  v: EstimateValue | null,
): v is { low: number; high: number; unit: EstimateUnit } {
  return v != null && 'low' in v;
}

export default function EstimatePicker({ value, onChange }: EstimatePickerProps) {
  const [mode, setMode] = useState<'point' | 'range'>(
    isRange(value) ? 'range' : 'point',
  );
  // v2.0.6: the accepted-range hint ("1-24h") shows only transiently right after
  // a point/range swap — NOT persistently whenever a value sits at a bound. Any
  // value/unit edit dismisses it. This keeps the row uncluttered in steady state.
  const [showRangeHint, setShowRangeHint] = useState(false);

  const unit: EstimateUnit = value?.unit ?? 'hours';
  const pointValue = value && 'value' in value ? value.value : 0;
  const low = isRange(value) ? value.low : 0;
  const high = isRange(value) ? value.high : 0;

  function emitPoint(nextValue: number, nextUnit: EstimateUnit) {
    onChange({ value: nextValue, unit: nextUnit });
  }
  function emitRange(
    nextLow: number,
    nextHigh: number,
    nextUnit: EstimateUnit,
  ) {
    onChange({ low: nextLow, high: nextHigh, unit: nextUnit });
  }

  /**
   * Build a valid auto-filled range from a base point/low (C-32 / D-PP-20-04):
   * `high = low + 1` clamped to the unit ceiling; if base is already at the
   * max, fall back to `(max - 1)..max` so `high > low` always holds.
   */
  function autoFillRange(base: number, nextUnit: EstimateUnit) {
    const [min, max] = UNIT_BOUNDS[nextUnit];
    const seed = base >= min ? base : min;
    if (seed >= max) {
      return { low: max - 1, high: max, unit: nextUnit };
    }
    return {
      low: clampToUnit(seed, nextUnit),
      high: clampToUnit(seed + 1, nextUnit),
      unit: nextUnit,
    };
  }

  /**
   * Range mode keeps low ≤ high. While a number is being typed it may pass the
   * other end for a moment (typing 12 goes through 1), so the order is settled
   * when the field is left: the end that was edited stays, the other follows
   * it. Every save is a click elsewhere, so the field is always left first.
   */
  function orderRange(edited: 'low' | 'high') {
    if (low <= high) return;
    if (edited === 'low') emitRange(low, low, unit);
    else emitRange(high, high, unit);
  }

  function switchMode(next: 'point' | 'range') {
    setMode(next);
    setShowRangeHint(true);
    if (next === 'point') {
      emitPoint(clampToUnit(pointValue, unit), unit);
    } else {
      const base = (mode === 'point' ? pointValue : low) || UNIT_BOUNDS[unit][0];
      const r = autoFillRange(base, unit);
      emitRange(r.low, r.high, r.unit);
    }
  }

  const [minBound, maxBound] = UNIT_BOUNDS[unit];
  const inputClass =
    'w-20 bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-2 py-1';

  // Accepted-range abbreviations for the transient post-swap hint (T-20-02:
  // emitted values are always clamped regardless; the hint is purely advisory).
  const unitAbbrev: Record<EstimateUnit, string> = {
    hours: 'h',
    days: 'd',
    weeks: 'w',
    months: 'mo',
  };

  return (
    <div className="flex flex-col gap-1">
      {/* v2.0.6: point/range switcher on the LEFT with the value inputs flex-
          following it on the same row (shared by the create modal + detail view). */}
      <div className="flex items-center gap-3 flex-wrap">
        <div
          className="flex gap-2 flex-shrink-0"
          role="group"
          aria-label="Estimate mode"
        >
          {(['point', 'range'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              className="text-xs uppercase tracking-widest pb-0.5"
              style={{
                color: mode === m ? '#EFECE7' : '#A39C8F',
                borderBottom:
                  mode === m ? '2px solid #EFECE7' : '2px solid transparent',
              }}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
        {mode === 'point' ? (
          <input
            type="number"
            min={minBound}
            max={maxBound}
            step={ESTIMATE_STEP}
            aria-label="Estimate value"
            className={inputClass}
            value={pointValue}
            onChange={(e) => {
              setShowRangeHint(false);
              emitPoint(clampToUnit(Number(e.target.value), unit), unit);
            }}
          />
        ) : (
          <>
            <input
              type="number"
              min={minBound}
              max={maxBound}
              step={ESTIMATE_STEP}
              aria-label="Estimate low"
              className={inputClass}
              value={low}
              onChange={(e) => {
                setShowRangeHint(false);
                emitRange(clampToUnit(Number(e.target.value), unit), high, unit);
              }}
              onBlur={() => orderRange('low')}
            />
            <span className="text-xs text-[#A39C8F]">to</span>
            <input
              type="number"
              min={minBound}
              max={maxBound}
              step={ESTIMATE_STEP}
              aria-label="Estimate high"
              className={inputClass}
              value={high}
              onChange={(e) => {
                setShowRangeHint(false);
                emitRange(low, clampToUnit(Number(e.target.value), unit), unit);
              }}
              onBlur={() => orderRange('high')}
            />
          </>
        )}
        <select
          aria-label="Estimate unit"
          className="bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-2 py-1"
          value={unit}
          onChange={(e) => {
            setShowRangeHint(false);
            const nextUnit = e.target.value as EstimateUnit;
            if (mode === 'point') {
              emitPoint(clampToUnit(pointValue, nextUnit), nextUnit);
            } else {
              // Re-clamp both bounds into the new unit's range. If clamping
              // collapses them (low >= high), apply the D-PP-20-04 rule.
              const nLow = clampToUnit(low, nextUnit);
              const nHigh = clampToUnit(high, nextUnit);
              if (nHigh > nLow) {
                emitRange(nLow, nHigh, nextUnit);
              } else {
                const r = autoFillRange(nLow, nextUnit);
                emitRange(r.low, r.high, r.unit);
              }
            }
          }}
        >
          <option value="hours">hours</option>
          <option value="days">days</option>
          <option value="weeks">weeks</option>
          <option value="months">months</option>
        </select>
        </div>

        {/* Accepted-range hint sits INLINE to the right (space already exists),
            and only right after a point/range swap (dismissed on any edit). */}
        {showRangeHint && (
          <span
            className="text-xs text-[#A39C8F] flex-shrink-0"
            role="note"
          >
            {minBound}-{maxBound}
            {unitAbbrev[unit]}
          </span>
        )}
      </div>
    </div>
  );
}

export { UNITS };
