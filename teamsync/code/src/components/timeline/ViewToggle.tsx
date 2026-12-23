'use client';

/**
 * ViewToggle — segmented LIST / GANTT / CALENDAR control for the PC-05 Timeline
 * (Phase 20, Plan 20-02; C-35 / OQ-12 / TIMELINE-04).
 *
 * v2.1.4 ships the LIST view only. GANTT + CALENDAR render as disabled
 * placeholders labeled "v2.2.2" so the future views drop in without rewriting
 * the timeline chrome. The `value`/`onChange` types intentionally only permit
 * 'list' in v2.1.4 — widening them is part of the v2.2.2 extension below.
 *
 * v2.2.2 EXTENSION POINT: Enable a future view = remove the `disabled` attr on
 * its segment + widen the value union (`'list' | 'gantt' | 'calendar'`) + add a
 * matching render branch in TimelineView. No chrome rewrite required.
 *
 * Styling mirrors TabBar.tsx: active = #EFECE7 fg + 2px #EFECE7 underline;
 * inactive/disabled = #A39C8F fg + transparent underline (PATTERNS S10).
 */

interface ViewToggleProps {
  value: 'list';
  onChange: (v: 'list') => void;
}

/** Future views, disabled in v2.1.4 (TIMELINE-04 pre-positioning). */
const FUTURE_VIEWS = ['GANTT', 'CALENDAR'] as const;

export default function ViewToggle({ value, onChange }: ViewToggleProps) {
  const listActive = value === 'list';

  return (
    <div
      className="flex items-end gap-4"
      role="tablist"
      aria-label="Timeline view"
    >
      <button
        type="button"
        role="tab"
        aria-selected={listActive}
        onClick={() => onChange('list')}
        className="text-xs uppercase tracking-widest pb-2"
        style={{
          color: listActive ? '#EFECE7' : '#A39C8F',
          borderBottom: listActive
            ? '2px solid #EFECE7'
            : '2px solid transparent',
        }}
      >
        LIST
      </button>

      {FUTURE_VIEWS.map((label) => (
        <button
          key={label}
          type="button"
          role="tab"
          aria-selected={false}
          disabled
          title="Coming in v2.2.2"
          className="text-xs uppercase tracking-widest pb-2 cursor-not-allowed flex items-center gap-1"
          style={{ color: '#A39C8F', borderBottom: '2px solid transparent' }}
        >
          {label}
          <span
            className="text-[9px]/[12px] tracking-normal btn-trim btn-pad-0.5 border"
            style={{ color: '#5A5A5A', borderColor: '#2E2E2E' }}
          >
            v2.2.2
          </span>
        </button>
      ))}
    </div>
  );
}
