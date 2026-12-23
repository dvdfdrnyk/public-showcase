import React from "react";

/**
 * Brand tokens accepted as segment colors.
 * Resolved to CSS variables at render time — no hex literals at call sites.
 *
 * Adding a token here is the only place to extend the bar's palette;
 * keep this list in sync with tailwind.config.ts brand tokens.
 */
const BRAND_TOKENS = [
  "midnight",
  "charcoal",
  "ash",
  "smoke",
  "ivory",
  "silver",
  "stone",
  "error",
  "positive",
  "card-surface",
] as const;
export type BrandToken = (typeof BRAND_TOKENS)[number];

function resolveTokenColor(token: BrandToken): string {
  // smoke/silver/stone are HSL-space CSS vars (hsl(var(--token)));
  // others are direct hex CSS vars (var(--token)).
  // See standard-card/src/index.css.
  if (token === "smoke" || token === "silver" || token === "stone") {
    return `hsl(var(--${token}))`;
  }
  return `var(--${token})`;
}

interface Segment {
  /** Cumulative percentage threshold (0–100) where this zone ends */
  upTo: number;
  /** Brand token name. Resolved to a CSS variable at render time. */
  color: BrandToken;
  /** Brightness/opacity multiplier (0–1). Defaults to 1. */
  opacity?: number;
}

interface CreditUtilizationBarProps {
  /** Current credit balance as a dollar amount */
  used: number;
  /** Total credit limit as a dollar amount */
  limit: number;
  /** Trailing word(s) after the percentage. Renders as "{percent}% {label}". Defaults to "Utilization" */
  label?: string;
  /**
   * Ordered array of segments defining the colored zones.
   *
   * Default (Phase 4-A D2 + 2026-04-29 dev-server adjust):
   * two-segment grayscale, both bumped one level up the brand brightness
   * ladder. 0–80% in Silver (very light) for the healthy zone, 80–100%
   * in Stone (medium-light) for the saturated zone. Brand-strict — no
   * Error/Positive sanctioned-accent usage; no off-palette warning.
   *
   * Earlier iteration used Stone / Smoke; Smoke read too dark on Midnight,
   * so both shades shifted up one level (Stone→Silver, Smoke→Stone).
   */
  segments?: Segment[];
  /** Opacity for the unfilled background portion of each segment. Defaults to 0.25 */
  backgroundOpacity?: number;
}

const DEFAULT_SEGMENTS: Segment[] = [
  { upTo: 80, color: "ivory", opacity: 0.65 },
  { upTo: 100, color: "stone", opacity: 1 },
];

function colorForUtilization(utilization: number, segments: Segment[]): BrandToken {
  for (const seg of segments) {
    if (utilization <= seg.upTo) return seg.color;
  }
  return segments[segments.length - 1].color;
}

export default function CreditUtilizationBar({
  used,
  limit,
  label = "Utilization",
  segments = DEFAULT_SEGMENTS,
  backgroundOpacity = 0.25,
}: Readonly<CreditUtilizationBarProps>) {
  // A zero line (nothing linked, no verdict) reads 0%, not NaN%.
  const utilization = limit > 0 ? Math.min(100, Math.max(0, (used / limit) * 100)) : 0;
  const chevronColor = resolveTokenColor(colorForUtilization(utilization, segments));

  return (
    <div>
      {/* Inline label: "{percent}% {label}" — supporting-tier numeric. */}
      <div
        className="numeric-supporting"
        style={{
          fontSize: 14,
          fontWeight: 500,
          color: "var(--ivory)",
          marginBottom: 10,
          textAlign: "right",
        }}
      >
        {utilization.toFixed(1)}% {label}
      </div>

      {/* Bar track */}
      <div
        style={{
          display: "flex",
          height: 10,
          borderRadius: 9999,
          gap: 2,
          overflow: "visible",
        }}
      >
        {segments.map((seg, i) => {
          const prev = i === 0 ? 0 : segments[i - 1].upTo;
          const segWidth = seg.upTo - prev;
          const filledInSeg = Math.min(utilization, seg.upTo) - prev;
          const filledPct = (Math.max(0, filledInSeg) / segWidth) * 100;

          const isFirst = i === 0;
          const isLast = i === segments.length - 1;
          const borderRadius = `${isFirst ? "9999px" : "0"} ${isLast ? "9999px" : "0"} ${isLast ? "9999px" : "0"} ${isFirst ? "9999px" : "0"}`;

          const segColor = resolveTokenColor(seg.color);

          return (
            <div
              key={`segment_${i + 1}`}
              style={{
                width: `${segWidth}%`,
                height: "100%",
                position: "relative",
                overflow: "hidden",
                borderRadius,
              }}
            >
              {/* Background — backgroundOpacity × segment.opacity so the unfilled
                  portion dims proportionally with the segment's overall brightness. */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: segColor,
                  opacity: backgroundOpacity * (seg.opacity ?? 1),
                }}
              />
              {/* Fill — controlled solely by the segment's opacity dial. */}
              {filledPct > 0 && (
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: `${filledPct}%`,
                    height: "100%",
                    background: segColor,
                    opacity: seg.opacity ?? 1,
                    transition: "width 0.35s ease",
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Chevron */}
      <div style={{ position: "relative", height: 14, marginTop: 4 }}>
        <div
          style={{
            position: "absolute",
            left: `${utilization}%`,
            transform: "translateX(-50%)",
            transition: "left 0.35s ease",
          }}
        >
          <svg width="12" height="8" viewBox="0 0 12 8">
            <polygon points="6,0 12,8 0,8" fill={chevronColor} />
          </svg>
        </div>
      </div>
    </div>
  );
}
