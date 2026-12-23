import { useId } from "react";

export type SectionFadeShape =
  | "flat"
  | "round"
  | "arch"
  | "diagonal"
  | "wave"
  | "chevron";

/**
 * Renders a transition overlay at the top of a section to blend it with
 * the section above. `from` is the outgoing section's background color.
 *
 * `to` — optional destination color. When provided, the gradient blends
 * directly between the two solid colors with no alpha compositing.
 * This eliminates the sRGB banding that appears when fading through
 * transparency between two similar dark colors. Omit for transparent fade.
 *
 * shape options:
 *   flat     — vertical gradient (default)
 *   round    — U-shaped bottom edge: sides extend lower than center (bowl)
 *   arch     — dome-shaped bottom edge: center extends lower than sides
 *   diagonal — angled cut; dir="left" (left side lower) | dir="right" (right side lower)
 *   wave     — S-curve bottom edge (single period)
 *   chevron  — V-shape pointing down into the section
 */
export default function SectionFade({
  from,
  to,
  height = 200,
  shape = "flat",
  dir = "left",
}: Readonly<{
  from: string;
  to?: string;
  height?: number;
  shape?: SectionFadeShape;
  dir?: "left" | "right";
}>) {
  const uid = useId().replaceAll(/[^a-zA-Z0-9]/g, "");
  const gradId = `sf-${uid}`;

  // Used by arch shape and SVG path shapes below.
  const endStop = to ?? `${from}00`;

  if (shape === "flat") {
    // `in oklab` interpolates in a perceptually-uniform colour space, spreading
    // the limited 8-bit steps evenly across perceived lightness — this kills the
    // horizontal banding visible in sRGB between similar dark colours.
    //
    // When `to` is given, the blend reaches it at 75% then fades to transparent
    // for the final 25%. This prevents a hard bottom edge from abruptly unmasking
    // any texture or radial overlay that lives inside the section below; the
    // texture bleeds through gradually rather than snapping in at one pixel row.
    const gradient = to
      ? `linear-gradient(in oklab to bottom, ${from}, ${to} 75%, ${to}00)`
      : `linear-gradient(in oklab to bottom, ${from}, ${from}00)`;
    return (
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height,
          background: gradient,
          pointerEvents: "none",
          zIndex: 10,
        }}
      />
    );
  }

  // Arch uses a radial gradient instead of an SVG clip — an ellipse centred above
  // the div produces arch-shaped iso-opacity contours with zero hard edges.
  if (shape === "arch") {
    return (
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height,
          background: `radial-gradient(ellipse 110% 55% at 50% -12%, ${from} 0%, ${from} 22%, ${endStop} 68%)`,
          pointerEvents: "none",
          zIndex: 10,
        }}
      />
    );
  }

  // All paths use viewBox="0 0 100 100"; preserveAspectRatio="none" stretches to fill.
  // Each path covers from y=0 (top) down to a shaped bottom edge.
  const paths: Record<Exclude<SectionFadeShape, "flat" | "arch">, string> = {
    // Bowl / U: sides dip to y=75, center curves back up to y=25
    round: "M0,0 H100 V75 Q50,25 0,75 Z",
    // Diagonal: left side lower (left) or right side lower (right)
    diagonal:
      dir === "left" ? "M0,0 H100 V15 L0,85 Z" : "M0,0 H100 V85 L0,15 Z",
    // S-curve wave: right mid → trough (right-center) → crest (left-center) → left mid
    wave: "M0,0 H100 V50 C70,100 30,0 0,50 Z",
    // Chevron: V-shape, sides at y=20, point at y=80
    chevron: "M0,0 H100 V20 L50,80 L0,20 Z",
  };

  return (
    <svg
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height,
        pointerEvents: "none",
        zIndex: 10,
        display: "block",
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={from} stopOpacity="1" />
          <stop offset="100%" stopColor={from} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={paths[shape]} fill={`url(#${gradId})`} />
    </svg>
  );
}
