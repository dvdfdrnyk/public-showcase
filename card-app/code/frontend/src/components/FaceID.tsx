// Apple Face ID logo. Source: Wikimedia Commons (File:Face_ID_logo.svg).
// Rendered as a standalone mark, not a registry icon — there is no sanctioned
// "fresh" alternative for Apple's biometric glyph; we use Apple's own.
// `currentColor` makes the parent's text-* class drive the fill and stroke.
//
// `phase` drives a four-stage auth-success animation:
//   0 — idle Face ID logo (default; matches Apple's static mark)
//   1 — outer corners fade; circle ring strokes in from 12 o'clock
//   2 — inner face (eyes / nose / mouth) fades out
//   3 — checkmark draws left-to-right ('\' leg first, '/' leg after)
// SignIn.tsx steps `phase` 0 → 1 → 2 → 3 with timers and then fades the
// page at its own phase 4 to hand off to /dashboard.
import { motion } from "framer-motion";

type FaceIDPhase = 0 | 1 | 2 | 3;

interface FaceIDProps {
  size?: number;
  className?: string;
  phase?: FaceIDPhase;
}

const CORNER_PATH =
  "M4.11428571,21.9428571 L4.11428571,13.0285714 C4.11428571,7.99327149 7.99327149,4.11428571 13.0285714,4.11428571 L21.9428571,4.11428571 C23.0789858,4.11428571 24,3.19327149 24,2.05714286 C24,0.921014229 23.0789858,0 21.9428571,0 L13.0285714,0 C5.72101423,0 0,5.72101423 0,13.0285714 L0,21.9428571 C0,23.0789858 0.921014229,24 2.05714286,24 C3.19327149,24 4.11428571,23.0789858 4.11428571,21.9428571 Z";

const EYE_PATH =
  "M0,2.14285714 L0,7.86037654 C0,9.04384386 0.8954305,10.0032337 2,10.0032337 C3.1045695,10.0032337 4,9.04384386 4,7.86037654 L4,2.14285714 C4,0.959389822 3.1045695,0 2,0 C0.8954305,0 0,0.959389822 0,2.14285714 Z";

const MOUTH_PATH =
  "M25.9319616,59.0829234 C29.8331111,62.7239962 34.5578726,64.5614035 40,64.5614035 C45.4421274,64.5614035 50.1668889,62.7239962 54.0680384,59.0829234 C54.9180398,58.2895887 54.9639773,56.9574016 54.1706427,56.1074002 C53.377308,55.2573988 52.0451209,55.2114613 51.1951195,56.0047959 C48.0787251,58.9134307 44.382434,60.3508772 40,60.3508772 C35.617566,60.3508772 31.9212749,58.9134307 28.8048805,56.0047959 C27.9548791,55.2114613 26.622692,55.2573988 25.8293573,56.1074002 C25.0360227,56.9574016 25.0819602,58.2895887 25.9319616,59.0829234 Z";

const NOSE_PATH =
  "M40,30.1754386 L40,44.9122807 C40,45.85537 39.539042,46.3157895 38.5912711,46.3157895 L37.1929825,46.3157895 C36.0302777,46.3157895 35.0877193,47.2583479 35.0877193,48.4210526 C35.0877193,49.5837574 36.0302777,50.5263158 37.1929825,50.5263158 L38.5912711,50.5263158 C41.8633505,50.5263158 44.2105263,48.1818819 44.2105263,44.9122807 L44.2105263,30.1754386 C44.2105263,29.0127339 43.2679679,28.0701754 42.1052632,28.0701754 C40.9425584,28.0701754 40,29.0127339 40,30.1754386 Z";

// Checkmark — elbow-low, asymmetric (short '\' leg + long '/' leg). Sized
// to read inside the ring without crowding it. Stroke-linecap=round +
// stroke-linejoin=round soften the elbow during the draw.
const CHECK_PATH = "M 24 41 L 33 50 L 56 26";

export function FaceID({ size = 24, className, phase = 0 }: FaceIDProps) {
  const showCorners = phase < 1;
  const showRing = phase >= 1;
  const showFace = phase < 2;
  const showCheck = phase >= 3;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Face ID"
    >
      <title>Face ID</title>

      {/* Corners — TL is the source path; TR / BL / BR mirror via group
          transforms (preserved verbatim from the upstream SVG). Fade out
          with a slight inward collapse so the ring strokes "absorb" them. */}
      <motion.g
        initial={false}
        animate={{
          opacity: showCorners ? 1 : 0,
          scale: showCorners ? 1 : 0.94,
        }}
        style={{ transformOrigin: "40px 40px" }}
        transition={{ duration: 0.25, ease: "easeOut" }}
      >
        <path d={CORNER_PATH} />
        <g transform="translate(68.070175, 11.929825) scale(-1, 1) translate(-68.070175, -11.929825) translate(56.140351, 0.000000)">
          <path d={CORNER_PATH} />
        </g>
        <g transform="translate(11.929825, 68.070175) scale(1, -1) translate(-11.929825, -68.070175) translate(0.000000, 56.140351)">
          <path d={CORNER_PATH} />
        </g>
        <g transform="translate(68.070175, 68.070175) scale(-1, -1) translate(-68.070175, -68.070175) translate(56.140351, 56.140351)">
          <path d={CORNER_PATH} />
        </g>
      </motion.g>

      {/* Ring — strokes in clockwise from 12 o'clock during phase 1.
          rotate(-90) puts the SVG circle's path-start (3 o'clock by default)
          at the top so stroke-dasharray draws downward from 12.
          strokeOpacity is gated on entry: pathLength=0 + strokeLinecap=round
          would otherwise paint a small disc at the path-start (12 o'clock).
          Opacity flips instantly ~40ms after pathLength leaves zero — by
          then a real arc is showing so the pop is imperceptible. */}
      <motion.circle
        cx={40}
        cy={40}
        r={38}
        fill="none"
        stroke="currentColor"
        strokeWidth={4}
        strokeLinecap="round"
        transform="rotate(-90 40 40)"
        initial={{ pathLength: 0, strokeOpacity: 0 }}
        animate={{
          pathLength: showRing ? 1 : 0,
          strokeOpacity: showRing ? 1 : 0,
        }}
        transition={{
          pathLength: { duration: 0.4, ease: [0.4, 0, 0.2, 1] },
          strokeOpacity: { duration: 0, delay: showRing ? 0.04 : 0 },
        }}
      />

      {/* Inner face — eyes, mouth, nose; fades out during phase 2. */}
      <motion.g
        initial={false}
        animate={{ opacity: showFace ? 1 : 0 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
      >
        <g transform="translate(21.754386, 28.070175)">
          <path d={EYE_PATH} />
        </g>
        <g transform="translate(54.736842, 28.070175)">
          <path d={EYE_PATH} />
        </g>
        <path d={MOUTH_PATH} />
        <path d={NOSE_PATH} />
      </motion.g>

      {/* Checkmark — single continuous path with an elbow; pathLength tweens
          0 → 1 over 450ms linear. The elbow naturally segments the visual
          draw into "'\' first, '/' after" left-to-right. strokeOpacity gated
          on entry for the same reason as the ring above (round-cap dot at
          the path-start (24, 41) without it). */}
      <motion.path
        d={CHECK_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, strokeOpacity: 0 }}
        animate={{
          pathLength: showCheck ? 1 : 0,
          strokeOpacity: showCheck ? 1 : 0,
        }}
        transition={{
          pathLength: { duration: 0.45, ease: "linear" },
          strokeOpacity: { duration: 0, delay: showCheck ? 0.04 : 0 },
        }}
      />
    </svg>
  );
}
