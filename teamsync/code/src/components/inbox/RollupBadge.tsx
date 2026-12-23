'use client';

/**
 * RollupBadge — AUTO-SUMMED vs MANUALLY PINNED visual chip (Phase 17 PC-03,
 * Plan 17-05; CONTEXT Area #5 + D-PP-05).
 *
 * state='auto'   → "AUTO-SUMMED" (muted #A39C8F): parent estimate is the live
 *                  sum of children.
 * state='manual' → "MANUALLY PINNED" (accent #5B9BD5): user pinned the parent
 *                  to override the sum.
 *
 * D-PP-05 pin-break: when the child set changes while the parent is manually
 * pinned, the rollup may be stale. We do NOT silently recompute (less
 * surprising; respects user intent). Instead, when `staleWarning && manual`,
 * a non-blocking alert renders with a "Reset to auto-sum" action.
 */

interface RollupBadgeProps {
  state: 'auto' | 'manual';
  onResetToAuto?: () => void;
  staleWarning?: boolean;
}

export default function RollupBadge({
  state,
  onResetToAuto,
  staleWarning,
}: RollupBadgeProps) {
  return (
    <div>
      {/* The pill rule (v2.0.10 row 7): a block box so its text is trimmed, on
          a 12px line, so it keeps the 18px it had as an inline span (its 10px
          font's own height, about 12px, plus py-0.5 and the border). */}
      <span
        className="inline-block text-[10px]/[12px] uppercase tracking-widest btn-trim btn-pad-0.5 border"
        style={{
          color: state === 'auto' ? '#A39C8F' : '#5B9BD5',
          borderColor: state === 'auto' ? '#2E2E2E' : '#5B9BD5',
        }}
      >
        {state === 'auto' ? 'AUTO-SUMMED' : 'MANUALLY PINNED'}
      </span>
      {staleWarning && state === 'manual' && (
        <div
          role="alert"
          className="mt-1.5 text-xs text-[#A39C8F] flex items-center gap-2"
        >
          <span>Sub-issues changed — rollup may be stale.</span>
          <button
            type="button"
            onClick={onResetToAuto}
            className="text-xs uppercase tracking-widest underline text-[#EFECE7]"
          >
            Reset to auto-sum
          </button>
        </div>
      )}
    </div>
  );
}
