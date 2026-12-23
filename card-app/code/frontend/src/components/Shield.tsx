// Sanctioned Shield glyph — single-path outline (svgrepo "shield-alt"
// source). Lifted out of the icon registry's lucide/fresh pair so the
// Security section row in Settings renders this design rather than
// lucide's default. currentColor stroke + parameterizable strokeWidth
// follow the standalone-glyph pattern (ArrowRightLeft, Search, CardGlyph).

interface ShieldProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export function Shield({ size = 24, className, strokeWidth = 1.5 }: ShieldProps) {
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
      <path d="M20 6C20 6 19.1843 6 19.0001 6C16.2681 6 13.8871 4.93485 11.9999 3C10.1128 4.93478 7.73199 6 5.00009 6C4.81589 6 4.00009 6 4.00009 6C4.00009 6 4 8 4 9.16611C4 14.8596 7.3994 19.6436 12 21C16.6006 19.6436 20 14.8596 20 9.16611C20 8 20 6 20 6Z" />
    </svg>
  );
}
