import type { ReactNode } from "react";

// Shared screen header (Plan 10-15). The design-prompt register: an uppercase tracked Stone
// eyebrow over a Playfair Display screen title, optional supporting Stone line, and an
// optional right-aligned action slot. ALL color from token utility classes.

export function ScreenHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-8 flex items-start justify-between gap-6">
      <div>
        {eyebrow ? (
          <p className="mb-2 text-[11px] uppercase tracking-[0.2em] text-stone">{eyebrow}</p>
        ) : null}
        <h1 className="font-display text-3xl font-normal text-ivory">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-silver">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
