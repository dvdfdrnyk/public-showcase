'use client';

import { useState, useEffect } from 'react';

type ActivityDay = { date: string; intensity: number };
type CellData = ActivityDay | null;
type ProjectState = 'new' | 'active' | 'dormant';

interface HeartbeatGraphProps {
  activity: ActivityDay[];
  projectState: ProjectState;
  lastActiveLabel?: string | null;
  activityScore7d?: number; // kept for backward compat, score is now computed from window
  initialWindow?: '7d' | '90d' | '1y';
}

// Intensity color scale — hardcoded hex, NOT Tailwind classes (Tailwind v4 purge-safe).
// Gray→white ramp keyed to the dark palette: level 0 is a barely-there dark cell
// (kept visually distinct from level 1), stepping up through warm mid-grays to the
// primary near-white (#EFECE7) at max intensity.
const INTENSITY_COLORS = ['#1C1C1C', '#3D3A36', '#6B665E', '#A39C8F', '#EFECE7'];

// Human-readable activity level per intensity bucket (0–4). Surfaced in the
// per-cell tooltip alongside the date. True per-day counts (threads / replies /
// commits) are not available client-side — the ActivityLog fields exist in the
// DB but the activity series is projected down to { date, intensity } before it
// reaches this component (see report / getActivitySeries).
const INTENSITY_LABELS = ['No activity', 'Light', 'Moderate', 'Active', 'Very active'];

// All 7 day labels Sun–Sat
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// Build week columns aligned to actual day-of-week (row 0 = Sunday)
function buildWeekColumns(activity: ActivityDay[]): CellData[][] {
  if (activity.length === 0) return [];

  // Offset so row 0 is always Sunday
  const firstDate = new Date(activity[0].date + 'T00:00:00');
  const startOffset = firstDate.getDay(); // 0=Sunday … 6=Saturday

  const padded: CellData[] = [...Array(startOffset).fill(null), ...activity];

  const cols: CellData[][] = [];
  for (let i = 0; i < padded.length; i += 7) {
    const col = padded.slice(i, i + 7);
    while (col.length < 7) col.push(null);
    cols.push(col);
  }
  return cols;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatCellDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const year = String(d.getFullYear()).slice(2);
  return `${days[d.getDay()]}, ${d.getMonth() + 1}/${d.getDate()}/${year}`;
}

// Tooltip label: date + activity-level word derived from the cell's intensity.
// e.g. "Mon, 7/1/26 — Very active". Richer per-day counts would require widening
// the activity series (see report); this is the best label from data in hand.
function formatCellLabel(day: ActivityDay): string {
  const level = INTENSITY_LABELS[day.intensity] ?? INTENSITY_LABELS[0];
  return `${formatCellDate(day.date)} — ${level}`;
}

const CELL_SIZE = 12;
const CELL_GAP = 4;

export default function HeartbeatGraph({
  activity,
  projectState,
  lastActiveLabel,
  initialWindow = '7d',
}: HeartbeatGraphProps) {
  const [window, setWindow] = useState<'7d' | '90d' | '1y'>(initialWindow);
  const [isMobile, setIsMobile] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [hoveredCell, setHoveredCell] = useState<{ label: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(globalThis.innerWidth < 640);
    check();
    globalThis.addEventListener('resize', check);
    return () => globalThis.removeEventListener('resize', check);
  }, []);

  const windowDays = isMobile ? 30 : window === '7d' ? 7 : window === '90d' ? 91 : 365;
  const sliced = activity.slice(-windowDays);
  const isYoung = sliced.length < 7; // project has fewer than 7 days of history
  const weekColumns = isYoung ? [] : buildWeekColumns(sliced);

  const svgWidth = isYoung
    ? sliced.length * CELL_SIZE + Math.max(0, sliced.length - 1) * CELL_GAP
    : weekColumns.length * CELL_SIZE + Math.max(0, weekColumns.length - 1) * CELL_GAP;
  const svgHeight = isYoung ? CELL_SIZE : 7 * CELL_SIZE + 6 * CELL_GAP;

  const firstDate = sliced.length > 0 ? sliced[0].date : null;
  const lastDate = sliced.length > 0 ? sliced[sliced.length - 1].date : null;
  const dateRangeLabel =
    firstDate && lastDate ? `${formatDate(firstDate)} – ${formatDate(lastDate)}` : '';

  // Score computed from visible window data (avg intensity, 1 decimal)
  const windowScore =
    sliced.length > 0
      ? +(sliced.reduce((sum, d) => sum + d.intensity, 0) / sliced.length).toFixed(1)
      : 0;

  const pills: Array<'7d' | '90d' | '1y'> = ['7d', '90d', '1y'];

  return (
    <div
      className="flex flex-col gap-2"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setHoveredCell(null); }}
    >
      {/* Header row: ACTIVITY · New badge · date range · score on hover | window pills */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <span className="text-xs font-semibold text-[#EFECE7] uppercase tracking-widest flex-shrink-0">
            Activity
          </span>
          {projectState === 'new' && (
            <span className="text-xs uppercase tracking-widest font-semibold bg-[#1886B9] text-[#EFECE7] btn-trim btn-pad-0.5 whitespace-nowrap flex-shrink-0">
              New
            </span>
          )}
          {dateRangeLabel && (
            <span className="text-xs text-[#A39C8F] uppercase tracking-widest truncate">
              {dateRangeLabel}
            </span>
          )}
          {hovered && (
            <span className="text-xs text-[#A39C8F] flex-shrink-0 whitespace-nowrap">
              · {windowScore}
            </span>
          )}
        </div>
        {/* Window toggle pills — hidden on mobile (forced 30d) */}
        {!isMobile && (
          <div className="flex gap-1 flex-shrink-0">
            {pills.map((pill) => {
              const isActive = window === pill;
              return (
                <button
                  key={pill}
                  onClick={() => setWindow(pill)}
                  className={
                    isActive
                      ? 'text-xs uppercase tracking-widest text-[#121212] bg-[#EFECE7] border border-[#EFECE7] btn-trim btn-pad-1 transition-colors'
                      : 'text-xs uppercase tracking-widest text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-1 transition-colors'
                  }
                >
                  {pill}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Grid area */}
      <div className="flex gap-2.5">
        {/* Day-of-week labels (Sun–Sat) — hidden for young projects */}
        {!isYoung && (
          <div className="flex flex-col gap-1">
            {DAY_LABELS.map((label, i) => (
              <span
                key={i}
                className="text-xs text-[#A39C8F]"
                style={{
                  width: 8,
                  height: CELL_SIZE,
                  lineHeight: `${CELL_SIZE}px`,
                  display: 'block',
                  textAlign: 'right',
                }}
              >
                {label}
              </span>
            ))}
          </div>
        )}

        {/* Heatmap SVG */}
        <div className="relative">
          {hoveredCell && (
            <div
              className="absolute z-10 whitespace-nowrap text-xs text-[#EFECE7] bg-[#232323] border border-[#383838] px-2 py-1 pointer-events-none"
              style={{
                left: hoveredCell.x,
                top: hoveredCell.y,
                transform: 'translate(-50%, calc(-100% - 4px))',
              }}
            >
              {hoveredCell.label}
            </div>
          )}
          {isYoung ? (
            <svg aria-hidden="true" width={svgWidth} height={svgHeight}>
              {sliced.map((day, idx) => (
                <rect
                  key={idx}
                  x={idx * (CELL_SIZE + CELL_GAP)}
                  y={0}
                  width={CELL_SIZE}
                  height={CELL_SIZE}
                  fill={INTENSITY_COLORS[day.intensity ?? 0]}
                  onMouseEnter={() => setHoveredCell({
                    label: formatCellLabel(day),
                    x: idx * (CELL_SIZE + CELL_GAP) + CELL_SIZE / 2,
                    y: 0,
                  })}
                  onMouseLeave={() => setHoveredCell(null)}
                />
              ))}
            </svg>
          ) : (
            <svg aria-hidden="true" width={svgWidth} height={svgHeight}>
              {weekColumns.map((week, colIdx) => (
                <g key={colIdx} transform={`translate(${colIdx * (CELL_SIZE + CELL_GAP)}, 0)`}>
                  {week.map((day, rowIdx) =>
                    day ? (
                      <rect
                        key={rowIdx}
                        x={0}
                        y={rowIdx * (CELL_SIZE + CELL_GAP)}
                        width={CELL_SIZE}
                        height={CELL_SIZE}
                        fill={INTENSITY_COLORS[day.intensity ?? 0]}
                        onMouseEnter={() => setHoveredCell({
                          label: formatCellLabel(day),
                          x: colIdx * (CELL_SIZE + CELL_GAP) + CELL_SIZE / 2,
                          y: rowIdx * (CELL_SIZE + CELL_GAP),
                        })}
                        onMouseLeave={() => setHoveredCell(null)}
                      />
                    ) : (
                      <rect
                        key={rowIdx}
                        x={0}
                        y={rowIdx * (CELL_SIZE + CELL_GAP)}
                        width={CELL_SIZE}
                        height={CELL_SIZE}
                        fill="transparent"
                      />
                    )
                  )}
                </g>
              ))}
            </svg>
          )}
        </div>
      </div>

      {/* State messages */}
      {projectState === 'dormant' && lastActiveLabel && (
        <p className="text-xs text-[#A39C8F]">{lastActiveLabel}</p>
      )}
      {projectState === 'new' && (
        <p className="text-xs text-[#A39C8F]">No activity recorded yet</p>
      )}
    </div>
  );
}
