import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import SectionLabel from "../../components/SectionLabel";

/* ─── SVG 1: Connect — Brokerage nodes flowing into phone ──────────────── */
function ConnectSVG() {
  const PATHS = [
    "M24,42 L100,100", // index 0 — TL (cp0)
    "M176,42 L100,100", // index 1 — TR (cp1)
    "M24,158 L100,100", // index 2 — BL (cp2)
    "M176,158 L100,100", // index 3 — BR (cp3)
  ];

  const PARTICLE_DUR = "1.25s"; // travel time from node to phone — tune this dial
  const CHAIN_INTERVAL = 0.75; // seconds between each node firing clockwise — tune this dial

  // SMIL syncbase chain — each particle fires CHAIN_INTERVAL after the previous (clockwise).
  // cp0 (TL) → cp1 (TR) → cp3 (BR) → cp2 (BL) → cp0 …
  // No repeatCount: the event chain drives repetition; no independent clocks to drift.
  const PARTICLE_BEGINS = [
    `0s; cp2.begin + ${CHAIN_INTERVAL}s`, // cp0 (TL): boot at t=0, then restart after BL fires
    `cp0.begin + ${CHAIN_INTERVAL}s`, // cp1 (TR): after TL
    `cp3.begin + ${CHAIN_INTERVAL}s`, // cp2 (BL): after BR
    `cp1.begin + ${CHAIN_INTERVAL}s`, // cp3 (BR): after TR
  ];

  return (
    <svg
      viewBox="0 0 200 200"
      className="w-full h-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Faint guide lines */}
      {PATHS.map((d, i) => (
        <path
          key={`guideline_${i + 1}`}
          d={d}
          stroke="#A39C8F"
          strokeWidth="0.6"
          fill="none"
          opacity="0.18"
          strokeDasharray="3 7"
        />
      ))}

      {/* Particles — event-chained; opacity companion keeps them invisible at rest */}
      {PATHS.map((path, i) => (
        <circle key={`circle_${i + 1}`} r="2.2" fill="#EFECE7" opacity="0">
          <animateMotion
            id={`cp${i}`}
            dur={PARTICLE_DUR}
            begin={PARTICLE_BEGINS[i]}
            path={path}
          />
          <animate
            attributeName="opacity"
            values="0.82;0.82;0"
            keyTimes="0;0.85;1"
            dur={PARTICLE_DUR}
            begin={`cp${i}.begin`}
          />
        </circle>
      ))}

      {/* Phone body */}
      <rect
        x="83"
        y="70"
        width="34"
        height="60"
        rx="5"
        fill="#181818"
        stroke="#EFECE7"
        strokeWidth="1.2"
      />
      {/* Notch */}
      <rect
        x="92"
        y="72.5"
        width="16"
        height="3"
        rx="1.5"
        fill="#EFECE7"
        opacity="0.4"
      />
      {/* Screen data bars */}
      <rect
        x="87"
        y="80"
        width="26"
        height="1.8"
        rx="0.5"
        fill="#EFECE7"
        opacity="0.5"
      />
      <rect
        x="87"
        y="85.5"
        width="18"
        height="1.8"
        rx="0.5"
        fill="#A39C8F"
        opacity="0.45"
      />
      <rect
        x="87"
        y="91"
        width="22"
        height="1.8"
        rx="0.5"
        fill="#A39C8F"
        opacity="0.38"
      />
      <rect
        x="87"
        y="96.5"
        width="14"
        height="1.8"
        rx="0.5"
        fill="#A39C8F"
        opacity="0.3"
      />
      {/* Home bar */}
      <rect
        x="93"
        y="125"
        width="14"
        height="2"
        rx="1"
        fill="#EFECE7"
        opacity="0.36"
      />

      {/* Node 0 — TL (24, 42) — Triangle pointing up; circumradius ≈ 11 */}
      <polygon
        points="24,31 33.5,47.5 14.5,47.5"
        fill="#181818"
        stroke="#A39C8F"
        strokeWidth="1.2"
      />
      <polygon points="24,31 33.5,47.5 14.5,47.5" fill="#EFECE7" opacity="0">
        <animate
          attributeName="opacity"
          values="0;0.45;0;0"
          keyTimes="0;0.12;0.25;1"
          dur="4.5s"
          begin="cp0.begin"
        />
      </polygon>

      {/* Node 1 — TR (176, 42) — Circle; r = 11 */}
      <circle
        cx="176"
        cy="42"
        r="11"
        fill="#181818"
        stroke="#A39C8F"
        strokeWidth="1.2"
      />
      <circle cx="176" cy="42" r="11" fill="#EFECE7" opacity="0">
        <animate
          attributeName="opacity"
          values="0;0.45;0;0"
          keyTimes="0;0.12;0.25;1"
          dur="4.5s"
          begin="cp1.begin"
        />
      </circle>

      {/* Node 2 — BL (24, 158) — Square; 22×22 centered */}
      <rect
        x="13"
        y="147"
        width="22"
        height="22"
        rx="1.5"
        fill="#181818"
        stroke="#A39C8F"
        strokeWidth="1.2"
      />
      <rect
        x="13"
        y="147"
        width="22"
        height="22"
        rx="1.5"
        fill="#EFECE7"
        opacity="0"
      >
        <animate
          attributeName="opacity"
          values="0;0.45;0;0"
          keyTimes="0;0.12;0.25;1"
          dur="4.5s"
          begin="cp2.begin"
        />
      </rect>

      {/* Node 3 — BR (176, 158) — Rhombus; half-diagonals = 11 */}
      <polygon
        points="176,147 187,158 176,169 165,158"
        fill="#181818"
        stroke="#A39C8F"
        strokeWidth="1.2"
      />
      <polygon
        points="176,147 187,158 176,169 165,158"
        fill="#EFECE7"
        opacity="0"
      >
        <animate
          attributeName="opacity"
          values="0;0.45;0;0"
          keyTimes="0;0.12;0.25;1"
          dur="4.5s"
          begin="cp3.begin"
        />
      </polygon>
    </svg>
  );
}

/* ─── SVG 2: Calculate — Monte Carlo simulation fan ────────────────────── */
function MonteCarloSVG() {
  const PATHS = [
    "M10,100 L20,94 L30,89 L40,96 L50,86 L60,80 L70,87 L80,81 L90,87 L100,77 L110,68 L120,76 L130,62 L140,55 L150,62 L160,48 L170,40 L180,36 L190,32",
    "M10,100 L20,95 L30,102 L40,96 L50,89 L60,96 L70,90 L80,84 L90,91 L100,83 L110,77 L120,84 L130,76 L140,70 L150,77 L160,69 L170,63 L180,57 L190,52",
    "M10,100 L20,97 L30,103 L40,98 L50,93 L60,100 L70,95 L80,102 L90,96 L100,90 L110,97 L120,91 L130,86 L140,92 L150,86 L160,80 L170,80 L180,76 L190,72",
    "M10,100 L20,104 L30,99 L40,106 L50,101 L60,95 L70,102 L80,108 L90,103 L100,98 L110,105 L120,99 L130,96 L140,103 L150,97 L160,93 L170,90 L180,87 L190,85",
    "M10,100 L20,104 L30,98 L40,105 L50,100 L60,107 L70,101 L80,96 L90,103 L100,97 L110,104 L120,98 L130,105 L140,99 L150,96 L160,103 L170,97 L180,104 L190,100",
    "M10,100 L20,103 L30,98 L40,105 L50,100 L60,106 L70,101 L80,97 L90,104 L100,99 L110,106 L120,101 L130,103 L140,108 L150,103 L160,99 L170,106 L180,103 L190,107",
    "M10,100 L20,104 L30,99 L40,106 L50,102 L60,109 L70,104 L80,111 L90,106 L100,103 L110,110 L120,105 L130,108 L140,114 L150,108 L160,105 L170,111 L180,108 L190,113",
  ];

  const LINE_STYLES: React.CSSProperties[] = [
    {
      animation: "mcDraw 4s ease-in-out infinite 0s",
      animationPlayState: "paused",
    },
    {
      animation: "mcDraw 4s ease-in-out infinite 0.06s",
      animationPlayState: "paused",
    },
    {
      animation: "mcMean 4s ease-in-out infinite 0.04s",
      animationPlayState: "paused",
    },
    {
      animation: "mcDraw 4s ease-in-out infinite 0.12s",
      animationPlayState: "paused",
    },
    {
      animation: "mcDraw 4s ease-in-out infinite 0.06s",
      animationPlayState: "paused",
    },
    {
      animation: "mcDraw 4s ease-in-out infinite 0.12s",
      animationPlayState: "paused",
    },
    {
      animation: "mcDraw 4s ease-in-out infinite 0.18s",
      animationPlayState: "paused",
    },
  ];

  return (
    <svg
      viewBox="0 0 200 200"
      className="w-full h-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      <style>{`
        @keyframes mcDraw {
          0%   { stroke-dashoffset: 1; opacity: 0; }
          8%   { opacity: 0.6; }
          50%  { stroke-dashoffset: 0; opacity: 0.6; }
          72%  { stroke-dashoffset: 0; opacity: 0.6; }
          100% { stroke-dashoffset: 0; opacity: 0; }
        }
        @keyframes mcMean {
          0%   { stroke-dashoffset: 1; opacity: 0; }
          8%   { opacity: 0.92; }
          50%  { stroke-dashoffset: 0; opacity: 0.92; }
          72%  { stroke-dashoffset: 0; opacity: 0.92; }
          100% { stroke-dashoffset: 0; opacity: 0; }
        }
      `}</style>

      {/* Axes */}
      <line
        x1="8"
        y1="18"
        x2="8"
        y2="182"
        stroke="#A39C8F"
        strokeWidth="0.5"
        opacity="0.28"
      />
      <line
        x1="8"
        y1="182"
        x2="192"
        y2="182"
        stroke="#A39C8F"
        strokeWidth="0.5"
        opacity="0.28"
      />
      {/* Mean reference dashes */}
      <line
        x1="8"
        y1="100"
        x2="192"
        y2="100"
        stroke="#A39C8F"
        strokeWidth="0.4"
        opacity="0.13"
        strokeDasharray="3 6"
      />
      {/* Y ticks */}
      {[40, 70, 100, 130, 160].map((y) => (
        <line
          key={y}
          x1="5"
          y1={y}
          x2="10"
          y2={y}
          stroke="#A39C8F"
          strokeWidth="0.5"
          opacity="0.3"
        />
      ))}
      {/* X ticks */}
      {[60, 120, 180].map((x) => (
        <line
          key={x}
          x1={x}
          y1="180"
          x2={x}
          y2="186"
          stroke="#A39C8F"
          strokeWidth="0.5"
          opacity="0.3"
        />
      ))}
      {/* Origin dot */}
      <circle cx="10" cy="100" r="2.2" fill="#A39C8F" opacity="0.55" />
      {/* End-range bracket */}
      <line
        x1="190"
        y1="34"
        x2="190"
        y2="165"
        stroke="#A39C8F"
        strokeWidth="0.5"
        opacity="0.22"
      />

      {/* Simulation lines */}
      {PATHS.map((d, i) => (
        <path
          key={`simulation_line_${i + 1}`}
          d={d}
          fill="none"
          stroke={i === 2 ? "#EFECE7" : "#A39C8F"}
          strokeWidth={i === 2 ? "1.5" : "0.9"}
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset="1"
          style={LINE_STYLES[i]}
        />
      ))}
    </svg>
  );
}

/* ─── SVG 3: Spend — Contactless tap ───────────────────────────────────── */
/*
 * Animation timeline (8.0s total):
 *
 *  0.000 – 0.200  Entry   Card slides R from left edge (tx=-85, card x=2..74)
 *                          → rest (tx=0, card x=87..159). ease-out.
 *                          Opacity 0→1 in first 25% of entry (0–0.050).
 *  0.200 – 0.775  At rest  NFC rings propagate (0.250–0.525), then approval:
 *                          screen lines hide → glow brightens → checkmark
 *                          appears → all fade; screen lines return (0.725).
 *  0.775 – 0.950  Exit    Card slides L back to left edge (tx=-85). ease-in.
 *                          Opacity 1→0 in last 25% of exit (0.906–0.950).
 *  0.950 – 1.000  Idle    Card invisible at left edge before loop.
 *
 * Card geometry: body rect x=87 w=72. At tx=-85: left edge x=2 (inside viewBox).
 * Card never crosses viewBox boundaries [0,200] in either direction.
 */
function CardSwipeSVG() {
  return (
    <svg
      viewBox="0 0 200 200"
      className="w-full h-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Terminal body */}
      <rect
        x="76"
        y="77"
        width="48"
        height="88"
        rx="5"
        fill="#181818"
        stroke="#A39C8F"
        strokeWidth="1"
        opacity="0.82"
      />

      {/* Screen background */}
      <rect
        x="82"
        y="86"
        width="36"
        height="28"
        rx="2.5"
        fill="#080808"
        stroke="#A39C8F"
        strokeWidth="0.5"
        opacity="0.6"
      />

      {/* Screen glow — brightens on approval (0.488→0.550), fades (0.663→0.725) */}
      <rect
        x="82"
        y="86"
        width="36"
        height="28"
        rx="2.5"
        fill="#EFECE7"
        opacity="0.08"
      >
        <animate
          attributeName="opacity"
          values="0.08;0.08;0.08;0.44;0.44;0.08;0.08"
          keyTimes="0;0.200;0.488;0.550;0.663;0.725;1"
          dur="6.0s"
          repeatCount="indefinite"
        />
      </rect>

      {/* Idle screen lines — hide before approval, return after */}
      <g opacity="0.35">
        <animate
          attributeName="opacity"
          values="0.35;0.35;0.35;0;0;0.35;0.35"
          keyTimes="0;0.200;0.450;0.488;0.663;0.725;1"
          dur="6.0s"
          repeatCount="indefinite"
        />
        <rect x="87" y="92" width="24" height="2" rx="0.8" fill="#A39C8F" />
        <rect x="87" y="97" width="18" height="2" rx="0.8" fill="#A39C8F" />
        <rect x="87" y="102" width="20" height="2" rx="0.8" fill="#A39C8F" />
      </g>

      {/* Approval checkmark — appears with glow, fades before card exits */}
      <g opacity="0">
        <animate
          attributeName="opacity"
          values="0;0;0;1;1;0;0"
          keyTimes="0;0.200;0.488;0.550;0.663;0.725;1"
          dur="6.0s"
          repeatCount="indefinite"
        />
        <circle
          cx="100"
          cy="100"
          r="9"
          fill="none"
          stroke="#EFECE7"
          strokeWidth="1.3"
        />
        <path
          d="M95,100 L99,104 L106,94"
          fill="none"
          stroke="#EFECE7"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Keypad — 3×3 */}
      {[0, 1, 2].flatMap((col) =>
        [0, 1, 2].map((row) => (
          <circle
            key={`kp-${col}-${row}`}
            cx={87 + col * 13}
            cy={124 + row * 11}
            r="2.5"
            fill="#A39C8F"
            opacity="0.28"
          />
        )),
      )}

      {/* NFC rings — emit from terminal reader at (100.5, 78); three rings staggered
       *  by 0.4s each. Each ring slowly expands (r 2→26) while fading out over ~1.2s,
       *  then snaps back. Active window: 0.250–0.525 (2.0s–4.2s absolute). */}
      {(
        [
          "0;0.250;0.263;0.413;0.425;1",
          "0;0.300;0.313;0.463;0.475;1",
          "0;0.350;0.363;0.513;0.525;1",
        ] as const
      ).map((kt, i) => (
        <circle
          key={`nfc-${i + 1}`}
          cx="100.5"
          cy="78"
          r="2"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="0.8"
          opacity="0"
        >
          <animate
            attributeName="r"
            values="2;2;2;26;2;2"
            keyTimes={kt}
            dur="6.0s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values="0;0;0.7;0;0;0"
            keyTimes={kt}
            dur="6.0s"
            repeatCount="indefinite"
          />
        </circle>
      ))}

      {/* Payment card — enters from left edge, taps terminal, exits to left edge.
       *  tx=-85 places card left edge at x=2 (just inside viewBox). Never clips. */}
      <g opacity="0">
        {/* Fade in: opacity 0→1 over first 25% of entry (0–0.050).
         *  Fade out: opacity 1→0 over last 25% of exit (0.906–0.950). */}
        <animate
          attributeName="opacity"
          values="0;1;1;1;0;0"
          keyTimes="0;0.050;0.775;0.906;0.950;1.000"
          dur="6.0s"
          repeatCount="indefinite"
        />
        {/* Travel: left edge at x=2 (tx=-85) → rest (tx=0) → left edge at x=2 */}
        <animateTransform
          attributeName="transform"
          type="translate"
          values="-85,0; 0,0; 0,0; -85,0; -85,0"
          keyTimes="0; 0.200; 0.775; 0.950; 1.000"
          dur="6.0s"
          repeatCount="indefinite"
          calcMode="spline"
          keySplines="0.4 0 0.2 1; 0 0 1 1; 0.6 0 0.8 1; 0 0 1 1"
        />
        {/* Card body — chip center aligns with SVG x=100; bottom at y=90 (~15% screen overlap) */}
        {/* fill consumes --card-surface (illustration-only physical-card surface token) */}
        <rect
          x="87"
          y="54"
          width="72"
          height="36"
          rx="4"
          fill="var(--card-surface)"
          stroke="#EFECE7"
          strokeWidth="1.1"
        />
        {/* STANDARD wordmark */}
        <text
          x="94"
          y="63"
          fill="#EFECE7"
          fontSize="5.5"
          fontFamily="Inter, sans-serif"
          fontWeight="500"
          opacity="0.82"
          letterSpacing="0.12em"
        >
          STANDARD
        </text>
        {/* 23 STREET sub-label */}
        <text
          x="94"
          y="69"
          fill="#EFECE7"
          fontSize="3.6"
          fontFamily="Inter, sans-serif"
          fontWeight="400"
          opacity="0.65"
          letterSpacing="0.12em"
        >
          23 STREET
        </text>
        {/* Name line */}
        <rect
          x="94"
          y="84"
          width="30"
          height="2.5"
          rx="0.8"
          fill="#A39C8F"
          opacity="0.3"
        />
      </g>
    </svg>
  );
}

/* ─── Steps data ─────────────────────────────────────────────────────────── */
const STEPS = [
  {
    title: "Connect.",
    sentences: [
      "Link your brokerage accounts via Plaid. ",
      "We support most major platforms. ",
      "Wherever your portfolio lives, that's your credit foundation. ",
    ],
    svg: <ConnectSVG />,
  },
  {
    title: "Calculate.",
    sentences: [
      "Our proprietary underwriting engine evaluates your portfolio continuously. ",
      "Quantitative tail-risk analysis across volatility, concentration, correlation, and drawdown exposure. ",
      "Sub-100ms decisioning. ",
    ],
    svg: <MonteCarloSVG />,
  },
  {
    title: "Spend.",
    sentences: [
      "Swipe at every major merchant, worldwide. ",
      "Your positions stay intact. No liquidation. No capital gains event. ",
      "One seamless transaction. ",
    ],
    svg: <CardSwipeSVG />,
  },
];

/* ─── Digit strip: three copies of 0–9 for smooth bidirectional rolling ─── */
const STRIP_DIGITS = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
];

// Scroll buffer before step 0 — keeps the snap anchor away from the trigger start
// so onLeaveBack never fires from a snap overshoot on the first slide
const PROTOCOL_ENTER_BUFFER = 0.3;
// Scroll buffer after step 2 — keeps the snap anchor away from the trigger end
// so onLeave never fires from a snap overshoot on the last slide
const PROTOCOL_EXIT_BUFFER = 0.5;
// Total virtual screens: ENTER + (N-1)×0.8 between steps + EXIT  (2.4 for 3 steps)
const PROTOCOL_TOTAL_SCREENS =
  PROTOCOL_ENTER_BUFFER + (STEPS.length - 1) * 0.8 + PROTOCOL_EXIT_BUFFER;
// Normalised progress [0,1] for each step — well inside trigger boundaries
//   step 0 ≈ 0.125,  step 1 ≈ 0.458,  step 2 ≈ 0.792
const STEP_PROGRESS = STEPS.map(
  (_, i) => (PROTOCOL_ENTER_BUFFER + i * 0.8) / PROTOCOL_TOTAL_SCREENS,
);
// Midpoint boundaries between steps — used to compute per-step progress bar fill
const STEP_BOUNDARIES = [
  0,
  (STEP_PROGRESS[0] + STEP_PROGRESS[1]) / 2,
  (STEP_PROGRESS[1] + STEP_PROGRESS[2]) / 2,
  1,
];
// Snap targets at 75% through each step's territory — progress bar shows the
// same fill level on every card when the snap settles
const SNAP_PROGRESS = STEP_BOUNDARIES.slice(0, 3).map(
  (start, i) => start + 0.75 * (STEP_BOUNDARIES[i + 1] - start),
);
// Thresholds for counter color fade as user begins scrolling
const COUNTER_FADE_START = 0.05;
const COUNTER_FADE_END = 0.22;

export default function Protocol() {
  const panelRef = useRef<HTMLDivElement>(null);
  const onesStripRef = useRef<HTMLDivElement | null>(null);
  const titleRefs = useRef<(HTMLElement | null)[]>([null, null, null]);
  const descRefs = useRef<(HTMLElement | null)[]>([null, null, null]);
  const svgRefs = useRef<(HTMLDivElement | null)[]>([null, null, null]);
  const currentStep = useRef(0);
  const activeAnim = useRef<gsap.core.Timeline | null>(null);
  const accentLineRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const stepCounterRef = useRef<HTMLDivElement | null>(null);
  const charH = useRef(0);

  useEffect(() => {
    // Measure digit height after layout — fallback to 12px (0.75rem @ 16px base)
    const digitEl = onesStripRef.current?.children[0] as
      | HTMLElement
      | undefined;
    const h = digitEl ? digitEl.getBoundingClientRect().height || 12 : 12;
    charH.current = h;

    // Place strip at "1" (middle copy, index 11)
    if (onesStripRef.current)
      gsap.set(onesStripRef.current, { y: -(10 + 1) * h });

    // Pause SMIL animations (Connect + CardSwipe) until section enters view
    [0, 2].forEach((i) => {
      (
        svgRefs.current[i]?.querySelector("svg") as SVGSVGElement | null
      )?.pauseAnimations();
    });

    // ── Scroll-driven color fades + progress bar ─────────────────────────
    const counterInterp = gsap.utils.interpolate("#A39C8F", "#EFECE7");

    function applyScrollState(progress: number) {
      const clamp = (v: number) => Math.min(1, Math.max(0, v));

      const counterT = clamp(
        (progress - COUNTER_FADE_START) /
          (COUNTER_FADE_END - COUNTER_FADE_START),
      );
      if (stepCounterRef.current)
        gsap.set(stepCounterRef.current, { color: counterInterp(counterT) });

      const idx = currentStep.current;
      const stepStart = STEP_BOUNDARIES[idx];
      const stepEnd = STEP_BOUNDARIES[idx + 1];
      const frac =
        stepEnd > stepStart
          ? clamp((progress - stepStart) / (stepEnd - stepStart))
          : 0;
      if (progressFillRef.current)
        gsap.set(progressFillRef.current, { scaleY: frac });
    }

    // ── Content swap animation ────────────────────────────────────────────
    function animateToStep(toIdx: number) {
      const fromIdx = currentStep.current;
      if (toIdx === fromIdx) return;
      if (activeAnim.current) {
        activeAnim.current.kill();
        activeAnim.current = null;
        // Reset wrappers + clear any mid-animation char/line/scale state
        STEPS.forEach((_, idx) => {
          gsap.set(
            [
              titleRefs.current[idx],
              descRefs.current[idx],
              svgRefs.current[idx],
            ].filter(Boolean) as Element[],
            { opacity: 0 },
          );
          if (titleRefs.current[idx])
            gsap.set(titleRefs.current[idx].querySelectorAll("[data-char]"), {
              clearProps: "all",
            });
          if (descRefs.current[idx])
            gsap.set(descRefs.current[idx].querySelectorAll("[data-line]"), {
              clearProps: "all",
            });
          if (svgRefs.current[idx])
            gsap.set(svgRefs.current[idx], { clearProps: "transform" });
        });
      }

      // Re-measure digit height — may have changed since mount if a resize/zoom
      // occurred before this transition fired. Always use the live value so the
      // tween targets the correct y position regardless of ResizeObserver timing.
      const remeasuredEl = onesStripRef.current?.children[0] as
        | HTMLElement
        | undefined;
      const remeasuredH = remeasuredEl?.getBoundingClientRect().height;
      if (remeasuredH) charH.current = remeasuredH;

      const toDigit = toIdx + 1;
      const tl = gsap.timeline({
        onComplete: () => {
          activeAnim.current = null;
        },
      });
      activeAnim.current = tl;

      // Pause the outgoing step's SVG immediately — it fades out in 0.25s anyway
      stopStepAnim(fromIdx);

      // ── Out: fade current slide + accent line ──────────────────────────
      const outEls = [
        titleRefs.current[fromIdx],
        descRefs.current[fromIdx],
        svgRefs.current[fromIdx],
      ].filter(Boolean) as Element[];
      tl.to(outEls, { opacity: 0, duration: 0.25, ease: "power2.in" }, 0);

      // ── Roll digit ─────────────────────────────────────────────────────
      if (onesStripRef.current)
        tl.to(
          onesStripRef.current,
          {
            y: -(10 + toDigit) * charH.current,
            duration: 0.5,
            ease: "power3.inOut",
          },
          0.05,
        );

      // ── In: staggered entrance ─────────────────────────────────────────
      const T = 0.3;

      // A: title — characters stagger up
      const titleEl = titleRefs.current[toIdx];
      if (titleEl) {
        const chars = titleEl.querySelectorAll("[data-char]");
        tl.set(titleEl, { opacity: 1 }, T);
        tl.set(chars, { opacity: 0, y: 14 }, T);
        tl.to(
          chars,
          {
            opacity: 1,
            y: 0,
            duration: 0.45,
            stagger: 0.028,
            ease: "power3.out",
          },
          T + 0.04,
        );
      }

      // D: SVG scale + fade in
      const svgEl = svgRefs.current[toIdx];
      if (svgEl) {
        tl.set(
          svgEl,
          { opacity: 0, scale: 0.9, transformOrigin: "center center" },
          T,
        );
        // Start the incoming step's animation from frame 0 as the transition begins.
        // Covers SMIL (setCurrentTime + unpause) and CSS (remove → reflow → restore).
        tl.call(() => startStepAnim(toIdx), [], T);
        tl.to(
          svgEl,
          { opacity: 1, scale: 1, duration: 0.55, ease: "power2.out" },
          T + 0.06,
        );
      }

      // B: description sentences stagger up (after title lands)
      const descEl = descRefs.current[toIdx];
      if (descEl) {
        const lines = descEl.querySelectorAll("[data-line]");
        tl.set(descEl, { opacity: 1 }, T);
        tl.set(lines, { opacity: 0 }, T);
        tl.to(
          lines,
          {
            opacity: 1,
            duration: 0.4,
            stagger: 0.13,
            ease: "power2.out",
          },
          T + 0.22,
        );
      }

      currentStep.current = toIdx;
    }

    // ── GSAP pin + scroll-driven step detection ──────────────────────────
    // pin:true uses JS-driven fixed positioning — unaffected by overflow:hidden on ancestors

    // Start a single step's SVG animation from frame 0.
    // SMIL: setCurrentTime(0) + unpauseAnimations.
    // CSS (MonteCarlo): remove → reflow → restore forces the animation back to
    // its first frame before unpausing, so it never resumes mid-cycle.
    function startStepAnim(idx: number) {
      if (idx === 0 || idx === 2) {
        const svg = svgRefs.current[idx]?.querySelector(
          "svg",
        ) as SVGSVGElement | null;
        if (svg) {
          svg.setCurrentTime(0);
          svg.unpauseAnimations();
        }
      } else if (idx === 1) {
        svgRefs.current[1]?.querySelectorAll("path").forEach((p) => {
          const el = p as SVGPathElement;
          const anim = el.style.animation;
          el.style.animation = "none";
          void el.getBoundingClientRect(); // force reflow to reset animation state
          el.style.animation = anim;
          el.style.animationPlayState = "running";
        });
      }
    }

    // Pause a single step's SVG animation.
    function stopStepAnim(idx: number) {
      if (idx === 0 || idx === 2) {
        (
          svgRefs.current[idx]?.querySelector("svg") as SVGSVGElement | null
        )?.pauseAnimations();
      } else if (idx === 1) {
        svgRefs.current[1]?.querySelectorAll("path").forEach((p) => {
          (p as SVGPathElement).style.animationPlayState = "paused";
        });
      }
    }

    function pauseAnimations() {
      stopStepAnim(0);
      stopStepAnim(1);
      stopStepAnim(2);
    }

    function resumeAnimations() {
      // Only start the current step's SVG — the others stay paused at frame 0
      // until the user scrolls to them. animateToStep() handles starting each
      // incoming step's animation when it becomes active.
      startStepAnim(currentStep.current);
    }

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: panelRef.current,
        start: "top top",
        // Extra scroll distance = (N-1) screens; GSAP adds its own spacer below
        end: () =>
          `+=${PROTOCOL_TOTAL_SCREENS * (panelRef.current?.offsetHeight || window.innerHeight)}`,
        pin: true,
        pinSpacing: true,
        invalidateOnRefresh: true,
        onEnter() {
          resumeAnimations();
        },
        onLeave() {
          pauseAnimations();
        },
        onLeaveBack() {
          pauseAnimations();
        },
        onEnterBack() {
          resumeAnimations();
        },
        onUpdate(self) {
          // Round progress to nearest step (0 → 0.5 → 1.0 for 3 steps)
          const step = STEP_PROGRESS.reduce(
            (bestIdx, p, i) =>
              Math.abs(p - self.progress) <
              Math.abs(STEP_PROGRESS[bestIdx] - self.progress)
                ? i
                : bestIdx,
            0,
          );
          animateToStep(step);
          applyScrollState(self.progress);
        },
        onRefresh(self) {
          // ScrollTrigger.refresh() fires mid-refresh onUpdate(progress=0) calls that
          // drive animateToStep(0), corrupting currentStep and the strip position.
          // onRefresh fires AFTER all of those — it is the authoritative final correction.
          // Re-measure charH (font-size may have changed at a breakpoint), determine the
          // correct step from the restored scroll progress, and snap the strip directly.
          const el = onesStripRef.current?.children[0] as
            | HTMLElement
            | undefined;
          const h = el?.getBoundingClientRect().height || 12;
          charH.current = h;
          const step = STEP_PROGRESS.reduce(
            (bestIdx, p, i) =>
              Math.abs(p - self.progress) <
              Math.abs(STEP_PROGRESS[bestIdx] - self.progress)
                ? i
                : bestIdx,
            0,
          );
          currentStep.current = step;
          if (onesStripRef.current) {
            gsap.killTweensOf(onesStripRef.current);
            gsap.set(onesStripRef.current, { y: -(10 + step + 1) * h });
          }
          applyScrollState(self.progress);
        },
        // Snap: settles on the current visual step after the user stops scrolling.
        // Target is chosen by which step's zone (STEP_BOUNDARIES) the current
        // scroll progress falls into — NOT by nearest SNAP_PROGRESS. This keeps
        // the snap aligned with the visually-displayed card so crossing into the
        // next step's territory (even barely) always commits forward, never
        // yanks the user back across a boundary they just scrolled past.
        snap: {
          snapTo: (value: number) => {
            for (let i = 0; i < STEPS.length - 1; i++) {
              if (value < STEP_BOUNDARIES[i + 1]) return SNAP_PROGRESS[i];
            }
            return SNAP_PROGRESS[STEPS.length - 1];
          },
          duration: { min: 0.4, max: 0.8 },
          delay: 0.5,
          ease: "power1.inOut",
        },
      });
    });

    return () => {
      ctx.revert();
    };
  }, []);

  const labelStyle: React.CSSProperties = {
    fontFamily: "Inter, sans-serif",
    lineHeight: 1,
    textTransform: "uppercase",
    letterSpacing: "0.28em",
    userSelect: "none",
  };

  return (
    <div>
      {/* ── Pinned panel — GSAP pins this element via JS (bypasses overflow:hidden) */}
      <div
        ref={panelRef}
        className="h-[100svh] w-full flex flex-col justify-start pt-16 md:justify-center md:pt-0"
      >
        {/* ── Main content ─────────────────────────────────────────────── */}
        <div className="w-full max-w-6xl mx-auto px-8 md:px-16 grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-16 items-center">
          {/* ── Left: section label + step counter + title + description ─ */}
          <div>
            <SectionLabel text="How It Works" />
            {/* "STEP 0X" label with rolling ones digit */}
            <div
              ref={stepCounterRef}
              className="flex items-center mb-4 md:mb-8 text-[1rem] md:text-[1.5rem]"
              style={{ gap: 0, color: "#A39C8F" }}
            >
              <span style={labelStyle}>Step&nbsp;0</span>
              {/* Rolling digit clip window */}
              <div style={{ overflow: "hidden", height: "1em", lineHeight: 1 }}>
                <div
                  ref={onesStripRef}
                  style={{ display: "flex", flexDirection: "column" }}
                >
                  {STRIP_DIGITS.map((d, si) => (
                    <span key={`strip_digit_${si + 1}`} style={labelStyle}>
                      {d}
                    </span>
                  ))}
                </div>
              </div>
              <span style={labelStyle}>&nbsp;/&nbsp;03</span>
            </div>

            {/* Vertical progress bar — fills as user scrolls through each step */}
            <div
              ref={accentLineRef}
              className="relative w-px h-16 md:h-20 mb-3 overflow-hidden"
              style={{ backgroundColor: "rgba(163,156,143,0.18)" }}
            >
              <div
                ref={progressFillRef}
                className="absolute inset-0 w-full origin-top"
                style={{
                  backgroundColor: "rgba(239,236,231,0.55)",
                  transform: "scaleY(0)",
                }}
              />
            </div>

            {/* Title — all three stacked, only one visible via opacity */}
            <div className="grid z-10 mb-4 md:mb-8">
              {STEPS.map((step, i) => (
                <h3
                  key={i}
                  ref={(el) => {
                    titleRefs.current[i] = el;
                  }}
                  className="[grid-area:1/1] font-playfair italic text-ivory font-normal leading-[0.92] whitespace-nowrap"
                  style={{
                    fontSize: "clamp(60px, 8vw, 96px)",
                    opacity: i === 0 ? 1 : 0,
                  }}
                >
                  {step.title.split("").map((char, ci) => (
                    <span
                      key={ci}
                      data-char=""
                      style={{ display: "inline-block" }}
                    >
                      {char}
                    </span>
                  ))}
                </h3>
              ))}
            </div>

            {/* Description — all three stacked, only one visible via opacity */}
            <div className="grid">
              {STEPS.map((step, i) => (
                <p
                  key={`stacked_step_${i + 1}`}
                  ref={(el) => {
                    descRefs.current[i] = el;
                  }}
                  className="[grid-area:1/1] font-inter text-stone text-sm md:text-lg leading-relaxed w-full text-justify"
                  style={{ opacity: i === 0 ? 1 : 0 }}
                >
                  {step.sentences.map((sentence, si) => (
                    <span
                      key={`sentence_${si + 1}`}
                      data-line=""
                      style={{ display: "inline" }}
                    >
                      {sentence}
                    </span>
                  ))}
                </p>
              ))}
            </div>
          </div>

          {/* ── Right: SVG — all three stacked, only one visible via opacity */}
          <div className="flex items-start md:items-center justify-start md:justify-center px-4 md:px-0">
            <div className="grid w-full aspect-square md:w-[30rem] md:h-[30rem] md:aspect-auto">
              {STEPS.map((step, i) => (
                <div
                  key={`right_step_${i + 1}`}
                  ref={(el) => {
                    svgRefs.current[i] = el;
                  }}
                  className="[grid-area:1/1]"
                  style={{ opacity: i === 0 ? 1 : 0 }}
                >
                  {step.svg}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
