'use client';

import { useState } from 'react';

// Active sparkline stroke — inline const, NOT Tailwind class (Tailwind v4 purge-safe)
const ACTIVE_STROKE = '#6366f1';
const DORMANT_STROKE = '#3a3a3a';

interface SparklineProps {
  data: number[];          // intensity values 0–4
  empty?: boolean;         // if true, render dashed gray placeholder regardless of data
  activityScore?: number;  // shown on hover as "Score: X.X"
}

export default function Sparkline({ data, empty = false, activityScore }: SparklineProps) {
  const [hovered, setHovered] = useState(false);
  const W = 80;
  const H = 24;
  const isDormant = empty || data.length === 0 || data.every((v) => v === 0);

  return (
    <div
      className="relative"
      style={{ width: W, height: H }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {isDormant ? (
        <svg width={W} height={H} aria-hidden="true">
          <line
            x1={0}
            y1={H / 2}
            x2={W}
            y2={H / 2}
            stroke={DORMANT_STROKE}
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        </svg>
      ) : (
        <svg width={W} height={H} aria-hidden="true">
          <polyline
            points={data
              .map((v, i) => {
                const x = data.length === 1 ? W / 2 : (i / (data.length - 1)) * W;
                const y = H - (v / 4) * (H - 2) - 1;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ')}
            fill="none"
            stroke={ACTIVE_STROKE}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {hovered && activityScore !== undefined && (
        <div
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 whitespace-nowrap text-xs text-[#EFECE7] bg-[#232323] border border-[#383838] px-2 py-1 pointer-events-none z-10"
        >
          Score: {activityScore.toFixed(1)}
        </div>
      )}
    </div>
  );
}
