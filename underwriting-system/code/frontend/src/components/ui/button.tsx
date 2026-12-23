import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// 23 STREET button (req 14, design-prompt "Buttons"): transparent/Charcoal with a
// 1px Ivory border, Ivory text; inverts to an Ivory background with Midnight text on
// hover. Secondary: 1px Ash border, Silver text. Never filled with color, never
// pill-shaped. 2px radius (rounded-sm). Color/border transitions at 300ms (motion rule).
// ALL color is driven from the token utility classes — no hex in this file.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm text-sm font-medium transition-colors duration-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-silver disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Primary: transparent over Charcoal, 1px Ivory border, inverts on hover.
        default:
          "border border-ivory bg-transparent text-ivory hover:bg-ivory hover:text-midnight",
        // Secondary: 1px Ash border, Silver text.
        secondary:
          "border border-ash bg-transparent text-silver hover:border-silver hover:text-ivory",
        // Destructive intent uses the Error accent on the border + text only (never filled).
        destructive:
          "border border-error bg-transparent text-error hover:bg-error hover:text-midnight",
        // Quiet inline action: no border, Stone text shifting to Ivory.
        ghost: "bg-transparent text-stone hover:text-ivory",
        // Text link: Silver underline-on-hover, no chrome.
        link: "bg-transparent text-silver underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3",
        lg: "h-11 px-8",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
