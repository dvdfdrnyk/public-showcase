import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// shadcn-compatible class merge helper. The build adds shadcn/ui primitives on top of this.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
