// Sanctioned LogOut glyph — hand-tuned 1px-line variant lifted out of the
// icon registry's lucide/fresh pair. Used by the Settings sign-out button.
// Three paths: door cutout (left), arrow shaft + head (right). currentColor
// stroke + parameterizable strokeWidth follow the standalone-glyph pattern
// (ArrowRightLeft, Search, Shield).

interface LogOutProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export function LogOut({ size = 24, className, strokeWidth = 1.5 }: LogOutProps) {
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
      <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" />
      <path d="m15 8 4 4-4 4" />
      <path d="M19 12H9" />
    </svg>
  );
}
