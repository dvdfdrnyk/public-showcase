// Sanctioned Search glyph — hand-tuned 1px-line variant lifted out of the
// icon registry's lucide/fresh pair. Used by the ActivityFeed search input.

interface SearchProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export function Search({ size = 24, className, strokeWidth = 1.5 }: SearchProps) {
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
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </svg>
  );
}
