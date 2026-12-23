// Sanctioned ArrowRightLeft glyph — hand-tuned 1px-line variant lifted out
// of the icon registry's lucide/fresh pair. Once a glyph is sanctioned, the
// variant toggle stops carrying its weight, so it leaves the registry (and
// the IconLab dev panel) entirely.

interface ArrowRightLeftProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export function ArrowRightLeft({ size = 24, className, strokeWidth = 1 }: ArrowRightLeftProps) {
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
      <path d="M3.5 8.5h15.5L15.5 5" />
      <path d="M20.5 15.5H5L8.5 19" />
    </svg>
  );
}
