import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// 23 STREET status chip (req 14, design-prompt "Status chips"): pill radius (chip),
// transparent background, 1px border, 11px uppercase Inter, tracked. Neutral states
// use Stone text on transparent with Ash borders; colored chips use the accent for
// text and a softened accent border. ALL color from token utility classes — no hex.
//
// Status accent map (design-prompt line 53):
//   Processing -> Stone, Needs Review -> Warning, Matched -> Silver, Sent -> Stone,
//   Funded -> Positive, Declined -> Error, Flagged -> Warning.
const badgeVariants = cva(
  "inline-flex items-center rounded-chip border bg-transparent px-2.5 py-0.5 text-[11px] uppercase tracking-[0.12em] transition-colors duration-300",
  {
    variants: {
      variant: {
        // Neutral chip (Processing / Sent / Pending): Stone text, Ash border.
        neutral: "border-ash text-stone",
        // Secondary / Matched: Silver text, Silver-ish border.
        matched: "border-silver/40 text-silver",
        // Warning (Needs Review / Flagged): Warning text + softened border.
        warning: "border-warning/40 text-warning",
        // Positive (Funded / approved / passed): Positive text + softened border.
        positive: "border-positive/40 text-positive",
        // Error (Declined / failed / destructive): Error text + softened border.
        error: "border-error/40 text-error",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/** Deal-status -> chip variant (the design-prompt status accent map, line 53). */
export const STATUS_BADGE_VARIANT: Record<string, BadgeProps["variant"]> = {
  Processing: "neutral",
  NeedsReview: "warning",
  Matched: "matched",
  Sent: "neutral",
  Funded: "positive",
  Declined: "error",
  Flagged: "warning",
};

export { Badge, badgeVariants };
