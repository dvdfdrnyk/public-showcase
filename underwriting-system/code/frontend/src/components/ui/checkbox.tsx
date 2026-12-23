import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

// 23 STREET checkbox (req 14): 1px Ash border, 2px radius, transparent until checked;
// checked fills Ivory with a Midnight check. ALL color from token utility classes — no hex.
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      "peer h-4 w-4 shrink-0 rounded-sm border border-ash bg-transparent transition-colors duration-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-silver disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-ivory data-[state=checked]:bg-ivory data-[state=checked]:text-midnight",
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className={cn("flex items-center justify-center text-current")}>
      <Check className="h-3.5 w-3.5" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
