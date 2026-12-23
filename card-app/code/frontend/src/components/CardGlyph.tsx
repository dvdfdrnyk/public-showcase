// Outline card silhouette — same path as the TabBar's CardDeselect glyph
// (TabIcons.tsx) but rendered in currentColor so consumers can drive
// stroke + magstripe fill via text-* tokens. Used in the Recent Activity
// / Activity transaction-row leading circles.
//
// strokeWidth is parameterizable because the TabBar's hardcoded 0.5
// renders sub-pixel at 14px display sizes; transaction rows pass 1.5 to
// keep the outline legible. The magstripe band stays at fill="currentColor"
// stroke="none" so it reads as a solid bar regardless of stroke weight.

interface CardGlyphProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export function CardGlyph({ size = 24, className, strokeWidth = 1.5 }: CardGlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Card body — rounded rectangle outline */}
      <path d="M3 5.25H21C21.9665 5.25 22.75 6.0335 22.75 7V17C22.75 17.9665 21.9665 18.75 21 18.75H3C2.0335 18.75 1.25 17.9665 1.25 17V7C1.25 6.0335 2.0335 5.25 3 5.25Z" />
      {/* Magstripe band — solid fill, no stroke */}
      <path d="M22.75 8.25V9.75H1.25V8.25H22.75Z" fill="currentColor" stroke="none" />
    </svg>
  );
}
