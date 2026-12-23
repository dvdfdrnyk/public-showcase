'use client';

import Collapse from '@/components/ui/Collapse';

/** A Settings section's collapsible body and its header (the section title with a chevron). */

/**
 * A section's body: row 9's height then fade (closing: the fade, then the
 * height), 200 ms in all, CSS ease-in-out, `inert` while closed
 * (`components/ui/Collapse`).
 */
export function Collapsible({ open, children, id }: { open: boolean; children: React.ReactNode; id?: string }) {
  return (
    <Collapse open={open} id={id}>
      {children}
    </Collapse>
  );
}

export function SectionHeader({
  title,
  open,
  onToggle,
  controls,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  /** The id of the body it opens (`Collapsible`'s `id`). */
  controls?: string;
}) {
  return (
    <button
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controls}
      className="w-full flex items-center justify-between py-2 text-left"
    >
      <span className="text-xs uppercase tracking-widest font-semibold" style={{ color: '#EFECE7' }}>
        {title}
      </span>
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        style={{
          color: '#A39C8F',
          transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          transition: 'transform 150ms',
          flexShrink: 0,
        }}
      >
        <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
