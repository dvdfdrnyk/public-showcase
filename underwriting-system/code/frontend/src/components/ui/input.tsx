import * as React from "react";

import { cn } from "@/lib/utils";

// 23 STREET form input (req 14, design-prompt "Forms"): transparent background, 1px
// Ash border, 2px radius (rounded-sm), Ivory text, Stone placeholder; focus shifts the
// border to Silver. ALL color from token utility classes — no hex.
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-sm border border-ash bg-transparent px-3 py-2 text-sm text-ivory transition-colors duration-300 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ivory placeholder:text-stone focus-visible:border-silver focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
