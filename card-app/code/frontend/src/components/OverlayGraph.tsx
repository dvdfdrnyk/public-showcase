import { useState, useRef } from "react";
import { LineChart, Line, YAxis, XAxis, ReferenceArea, ResponsiveContainer } from "recharts";
import { TIMEFRAMES, type TimeFrame } from "@/lib/mockData";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { usePortfolioData } from "@/lib/usePortfolioData";
import { usePortfolioChart } from "@/lib/usePortfolioChart";
import { useSimStream } from "@/lib/SimStreamContext";
import ScrollNumber from "@/components/ScrollNumber";

// Chart Stage 2 (S2-5): the projected (simulated-future) region tint. Teal is a
// deliberate functional signal (future vs. real history) per the Stage-2 brief,
// distinct from the brand palette's no-blue-accent rule. Low opacity keeps it
// subtle on the dark theme; tune in the visual sweep.
const PROJECTED_FILL = "hsl(174 65% 45%)";
const PROJECTED_FILL_OPACITY = 0.07;

// Hero delta label per timeframe — replaces the prior hard-coded "Today".
const TIMEFRAME_LABELS: Record<TimeFrame, string> = {
  "1D": "Today",
  "1W": "Past Week",
  "1M": "Past Month",
  "3M": "Past 3 Months",
  "1Y": "Past Year",
  ALL: "All Time",
};

// Stage-2 sliding-window spans (calendar days) measured back from the latest
// point. While a sim runs the latest point is the current simulated day, so each
// timeframe shows the most-recent window and slides forward as the sim advances
// (old history scrolls off the left). 1D collapses to a single day — the daily
// data source has no intraday granularity to show.
const WINDOW_DAYS: Record<TimeFrame, number> = {
  "1D": 1,
  "1W": 7,
  "1M": 30,
  "3M": 90,
  "1Y": 365,
  ALL: Infinity,
};

interface OverlayGraphProps {
  className?: string;
  showHero?: boolean;
  hideCreditInfo?: boolean;
  // Optional controlled mode — pass both to lift state to the parent so
  // sibling surfaces (e.g. the Positions list) can react to the same pill.
  // Omit both to keep the chart self-contained (Dashboard does this).
  timeframe?: TimeFrame;
  onTimeframeChange?: (tf: TimeFrame) => void;
  // Override the chart plot height. Default fits the Invest page;
  // Dashboard passes a smaller value to keep Pay/Lock/Transfer in the
  // first 100vh on landing.
  chartHeightClass?: string;
}

// Fixed layout constants matching the Recharts config below.
// PLOT_LEFT = margin.left only (no visible Y-axis); used to map pointer X → data index.
// DATE_ZONE = top 28px reserved exclusively for the date label — chart lines never enter it.
const PLOT_LEFT = 4;
const CHART_MARGIN_RIGHT = 4;
const CHART_MARGIN_TOP = 28; // pushes Recharts plot region below the date zone
const DATE_LABEL_Y = 14;     // vertical center of the 28px reserved zone

export function OverlayGraph({
  className = "",
  showHero = false,
  hideCreditInfo = false,
  timeframe: controlledTimeframe,
  onTimeframeChange,
  chartHeightClass = "h-[180px]",
}: OverlayGraphProps) {
  const [internalTimeframe, setInternalTimeframe] = useState<TimeFrame>("1M");
  const timeframe = controlledTimeframe ?? internalTimeframe;
  const setTimeframe = onTimeframeChange ?? setInternalTimeframe;
  const [crosshair, setCrosshair] = useState<{ index: number; x: number } | null>(null);
  const [crosshairVisible, setCrosshairVisible] = useState(false);

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerWidthRef = useRef<number>(0);

  // Chart series: when the cardholder is really connected and the server has a
  // real reconstructed curve, use it; otherwise fall back to the mock CSV series
  // (the unconnected clean-slate also flows through the mock path → zeroed).
  const { linkedIds, isConnected } = useLinkedAccounts();
  const { chartData: mockChartData } = usePortfolioData(linkedIds);
  const { chartData: realChartData, hasRealChart } = usePortfolioChart();
  const sim = useSimStream();
  const realFrame =
    isConnected && hasRealChart ? realChartData?.[timeframe] : undefined;
  const baseData = realFrame && realFrame.length > 0 ? realFrame : mockChartData[timeframe];

  // Chart Stage 2 (S2-5, revised): while the account is in simulated-time, append
  // the forward verdict frames to the FULL timeline and then window the whole
  // thing to the active timeframe's most-recent span — so the view slides forward
  // as the sim fast-forwards (old history scrolls off the left) instead of the
  // window growing unbounded. "1W shows the last 7 days," now anchored at the
  // sim's current day rather than real-today.
  let projectedFromIndex: number | null = null;
  let is1DIntraday = false;
  let data = baseData;
  const fullHistory = isConnected && hasRealChart ? realChartData?.ALL ?? [] : [];

  if (sim.active && timeframe === "1D" && sim.intraday && sim.intraday.length >= 2) {
    // Chart Stage 3 (S3-5b): on 1D during a sim, render the sub-day INTRADAY
    // points windowed to the last 24h — the simulated present (teal), with
    // intra-day time labels. Replaces the degenerate 1-2 daily-point render the
    // daily forward gave on the 1D axis.
    const DAY_MS = 86_400_000;
    const pts = sim.intraday;
    const anchorMs = new Date(pts[pts.length - 1].ts).getTime();
    const win = pts.filter((p) => new Date(p.ts).getTime() >= anchorMs - DAY_MS);
    const src = win.length >= 2 ? win : pts.slice(-Math.min(pts.length, 30));
    data = src.map((p, i) => ({
      index: i,
      portfolio: p.equityMV,
      credit: p.creditLimit,
      utilization: 0,
      date: p.ts,
    }));
    projectedFromIndex = 0; // the whole 1D window is the simulated present
    is1DIntraday = true;
  } else if (sim.active && sim.forward.length > 0 && fullHistory.length > 0) {
    const projected = sim.forward.map((f) => ({
      index: 0, // reassigned after windowing
      portfolio: f.equityMV,
      credit: f.creditLimit,
      utilization: 0,
      // Stamp at the SAME 13:30Z (market-open) instant the real bars use, so a
      // date-only simDate ("2026-06-05") isn't reinterpreted as UTC-midnight and
      // shifted back a calendar day in a west-of-UTC timezone.
      date: new Date(`${f.simDate}T13:30:00.000Z`).toISOString(),
      projected: true,
    }));
    const history = fullHistory.map((p) => ({ ...p, projected: false }));
    const combined = [...history, ...projected];

    // Slide to the most-recent WINDOW_DAYS[tf] calendar days of the combined
    // series, anchored at its latest point (the current simulated day).
    const span = WINDOW_DAYS[timeframe];
    const anchorMs = new Date(combined[combined.length - 1].date).getTime();
    const windowed =
      span === Infinity
        ? combined
        : combined.filter(
            (p) => new Date(p.date).getTime() >= anchorMs - span * 86_400_000,
          );

    data = windowed.map((p, i) => ({ ...p, index: i }));
    const firstProjected = data.findIndex(
      (p) => (p as { projected?: boolean }).projected,
    );
    projectedFromIndex = firstProjected >= 0 ? firstProjected : null;
  }

  const formatCurrency = (value: number, showSign = false) => {
    const formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(Math.abs(value));
    if (showSign && value > 0) return `+${formatted}`;
    return formatted;
  };

  // Parallel date strings for each data point, used by the crosshair label.
  // Each chart point carries an ISO `date` (CSV trading-day for ≥1W, synthesised
  // intra-day timestamps for 1D). Format directly off that — never derive from
  // `now`, which would mis-align trading days against calendar days.
  const getDates = (): string[] => {
    // The 1D view normally labels by intra-day time. When a simulated-future
    // segment is appended as DAILY points (1W+ windowing fallback on 1D) the
    // hour:minute formatter would collapse every daily point onto the same clock
    // time, so label by date. But the S3-5b intraday 1D path has genuine sub-day
    // points → keep the intra-day time labels there.
    const useIntradayLabels =
      timeframe === "1D" && (projectedFromIndex == null || is1DIntraday);
    const fmt = useIntradayLabels
      ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" })
      : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
    return data.map((point) => fmt.format(new Date(point.date)));
  };

  const dates = getDates();

  // Per-axis domains hand-tuned to keep portfolio in the upper band of the
  // plot and credit in the lower band (with a small middle gap), while
  // preserving each line's intra-band variance. A single shared axis
  // collapses both lines to flat strokes because credit ≈ 0.55 × portfolio
  // turns the chart into a 45% wide range that swamps the day-over-day
  // wiggle (~1% of value). Independent per-axis domains let each line use
  // ~40% of the plot height for its own variance.
  const computeBandedDomain = (
    dataMin: number,
    dataMax: number,
    topFrac: number,    // 0–1: screen-Y of dataMax (0 = top of plot)
    bottomFrac: number, // 0–1: screen-Y of dataMin (1 = bottom of plot)
  ): [number, number] => {
    // screen-Y(V) = (axisMax − V) ÷ (axisMax − axisMin)
    // Solve for axisMin/axisMax that place dataMax at topFrac and
    // dataMin at bottomFrac. If the range collapses (single point),
    // synthesise a small symmetric pad so the line still renders.
    const span = Math.max(dataMax - dataMin, Math.abs(dataMax) * 0.001 || 1);
    const bandSize = Math.max(bottomFrac - topFrac, 0.0001);
    const totalSpan = span / bandSize;
    const axisMax = dataMax + topFrac * totalSpan;
    return [axisMax - totalSpan, axisMax];
  };

  let portfolioDomain: [number, number] | undefined;
  let creditDomain: [number, number] | undefined;
  if (!hideCreditInfo && data.length > 0) {
    let pMin = Infinity, pMax = -Infinity, cMin = Infinity, cMax = -Infinity;
    for (const point of data) {
      if (point.portfolio < pMin) pMin = point.portfolio;
      if (point.portfolio > pMax) pMax = point.portfolio;
      if (point.credit < cMin) cMin = point.credit;
      if (point.credit > cMax) cMax = point.credit;
    }
    // Portfolio in top 5%–45% of plot, credit in bottom 55%–95%.
    // 10% gap in the middle keeps the two lines visibly distinct.
    portfolioDomain = computeBandedDomain(pMin, pMax, 0.05, 0.45);
    creditDomain = computeBandedDomain(cMin, cMax, 0.55, 0.95);
  }

  // Hero displayed value + delta both track the active timeframe.
  // While the crosshair is on the chart, they follow the scrubbed point;
  // otherwise they reflect the window's latest point. Delta is always
  // measured against the first point of the visible window — so 1M shows
  // "month-to-date" change, ALL shows full-period return, etc.
  const baselineValue = data[0].portfolio;
  const safeIndex = crosshair
    ? Math.min(crosshair.index, data.length - 1)
    : data.length - 1;
  const displayValue = data[safeIndex].portfolio;
  const change = displayValue - baselineValue;
  // Guard the unconnected clean-slate case: an empty portfolio yields an
  // all-zero series, so baseline 0 would make this NaN ("NaN%"). Show 0.00%.
  const changePct = baselineValue === 0 ? 0 : (change / baselineValue) * 100;
  // Three-way directional state. Flat is the visible state when scrubbing
  // sits exactly on the window's first point (change === 0 against itself).
  const direction: "up" | "down" | "flat" =
    change > 0 ? "up" : change < 0 ? "down" : "flat";
  const deltaColorClass =
    direction === "up"
      ? "text-positive"
      : direction === "down"
      ? "text-error"
      : "text-stone";

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setCrosshairVisible(true);
    const clientX = e.clientX; // capture before RAF
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const container = chartContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      containerWidthRef.current = rect.width;
      const plotWidth = rect.width - PLOT_LEFT - CHART_MARGIN_RIGHT;
      const plotX = clientX - rect.left - PLOT_LEFT;
      const rawIndex = (plotX / plotWidth) * (data.length - 1);
      const index = Math.max(0, Math.min(data.length - 1, Math.round(rawIndex)));
      const snappedX = PLOT_LEFT + (index / Math.max(data.length - 1, 1)) * plotWidth;
      setCrosshair({ index, x: snappedX });
    });
  };

  const handlePointerLeave = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setCrosshairVisible(false);
    leaveTimerRef.current = setTimeout(() => {
      setCrosshair(null);
      leaveTimerRef.current = null;
    }, 200);
  };

  // Clamp label center-point so text never clips at chart edges.
  const LABEL_HALF_W = 28;
  const clampedLabelX = crosshair
    ? Math.max(
        LABEL_HALF_W,
        Math.min((containerWidthRef.current || 300) - LABEL_HALF_W, crosshair.x)
      )
    : 0;

  return (
    <div className={`standard-card py-2 ${className}`}>
      {/* Hero Section
          Total Portfolio Value uses .numeric-title (large, attention-tier).
          The delta line uses .numeric-supporting at the OUTER wrapper so
          every child — $ glyph, ScrollNumber digits, % parens, "Past
          Month" prose — inherits the same numeric font for cohesion. */}
      {showHero && (
        <div className="mb-4">
          <p className="standard-label mb-1">Total Portfolio Value</p>
          <div className="numeric-title flex items-baseline tracking-tight text-4xl">
            <span>$</span>
            <ScrollNumber value={displayValue} decimals={2} sizeClassName="text-4xl" />
          </div>
          <div className={`numeric-supporting flex items-baseline gap-1.5 mt-1 text-sm ${deltaColorClass}`}>
            <svg width="8" height="7" viewBox="0 0 8 7" fill="currentColor" aria-hidden className="self-center">
              {direction === "up" && <polygon points="4,0 8,7 0,7" />}
              {direction === "down" && <polygon points="0,0 8,0 4,7" />}
              {direction === "flat" && <circle cx="4" cy="3.5" r="2" />}
            </svg>
            <div className="flex items-baseline">
              <span>$</span>
              <ScrollNumber value={Math.abs(change)} decimals={2} sizeClassName="text-sm" />
            </div>
            <span>
              ({Math.abs(changePct).toFixed(2)}%) {TIMEFRAME_LABELS[timeframe]}
            </span>
          </div>
        </div>
      )}

      {/* Chart — pointer events drive the crosshair */}
      <div
        ref={chartContainerRef}
        className={`${chartHeightClass} -mx-2 relative`}
        style={{ touchAction: "none" }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: CHART_MARGIN_TOP, right: CHART_MARGIN_RIGHT, bottom: 0, left: 4 }}
          >
            {/* Hidden numeric X-axis on the point index — reserves no space, but
                lets the Stage-2 ReferenceArea position the projected region by
                index. Integer indices keep the same even spacing as the prior
                default category axis (no visual change for the non-sim case). */}
            <XAxis dataKey="index" type="number" domain={["dataMin", "dataMax"]} hide />
            {/* Stage-2: teal-tinted future region over the projected segment. */}
            {projectedFromIndex != null && (
              <ReferenceArea
                yAxisId="portfolio"
                x1={projectedFromIndex}
                x2={data.length - 1}
                fill={PROJECTED_FILL}
                fillOpacity={PROJECTED_FILL_OPACITY}
                stroke="none"
              />
            )}
            {/* Dual hidden Y-axes with hand-tuned domains. Portfolio's
                axis pins its data range to the upper band of the plot;
                credit's axis pins its data range to the lower band. Result:
                portfolio always sits visibly above credit, AND each line
                gets enough vertical room to show its own day-over-day
                variance instead of compressing to a flat stroke. See
                `computeBandedDomain` above for the math. */}
            <YAxis
              yAxisId="portfolio"
              hide
              domain={portfolioDomain ?? ["auto", "auto"]}
            />
            {!hideCreditInfo && (
              <YAxis
                yAxisId="credit"
                hide
                orientation="right"
                domain={creditDomain ?? ["auto", "auto"]}
              />
            )}
            <Line
              yAxisId="portfolio"
              type="monotone"
              dataKey="portfolio"
              stroke="hsl(var(--foreground))"
              strokeWidth={1.5}
              dot={false}
              activeDot={false}
            />
            {!hideCreditInfo && (
              <Line
                yAxisId="credit"
                type="monotone"
                dataKey="credit"
                stroke="hsl(var(--silver))"
                strokeWidth={1.5}
                strokeDasharray="6 3"
                strokeOpacity={0.6}
                dot={false}
                activeDot={false}
              />
            )}
          </LineChart>
        </ResponsiveContainer>

        {/* Crosshair — fades in on enter, fades out 200ms after leave */}
        {crosshair && (
          <div
            style={{
              opacity: crosshairVisible ? 1 : 0,
              transition: "opacity 200ms ease-out",
              pointerEvents: "none",
            }}
          >
            {/* Date label — sits at vertical center of the 28px reserved zone */}
            <div
              style={{
                position: "absolute",
                top: DATE_LABEL_Y,
                left: clampedLabelX,
                transform: "translate(-50%, -50%)",
                fontFamily: "var(--font-ui)",
                fontSize: "11px",
                fontWeight: 500,
                color: "hsl(var(--stone))",
                letterSpacing: "0.04em",
                whiteSpace: "nowrap",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {dates[crosshair.index]}
            </div>
            {/* 1px vertical line — starts at y=28, below the reserved date zone */}
            <div
              style={{
                position: "absolute",
                left: crosshair.x,
                top: CHART_MARGIN_TOP,
                height: `calc(100% - ${CHART_MARGIN_TOP}px)`,
                width: 1,
                background: "hsl(var(--stone) / 0.5)",
              }}
            />
          </div>
        )}
      </div>

      {/* Timeframe toggles — dims to 60% while crosshair is active */}
      <div
        className="flex items-center justify-center gap-1"
        style={{ opacity: crosshairVisible ? 0.6 : 1, transition: "opacity 200ms ease-out" }}
      >
        {TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            onClick={() => setTimeframe(tf)}
            className={`px-3 py-0.5 text-xs font-medium transition-colors duration-200 ${
              timeframe === tf
                ? "text-foreground underline underline-offset-4 decoration-1"
                : "text-stone hover:text-foreground"
            }`}
          >
            {tf}
          </button>
        ))}
      </div>

      {/* Credit Note — non-hero mode only */}
      {!showHero && (
        <p className="text-[10px] text-stone text-center mt-3">
          Credit limits update as portfolio values change.
        </p>
      )}
    </div>
  );
}
