import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

// 23 STREET design tokens for the Standard Underwriting System.
// Source of truth: ../docs/sus-design-prompt.md. If a color is not here, it does not exist.
// No #FFFFFF, no pure black. The error/positive/warning accents are for their sole
// permitted uses only (failed/declined, passed/approved/funded, flagged-for-attention).
//
// The shadcn primitives in src/components/ui/* are re-skinned to drive ALL color from
// these tokens (the utility classes below) — no hex appears in any primitive (req 14).
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        midnight: "#121212", // page background
        charcoal: "#232323", // cards, elevated surfaces, table headers
        ash: "#2E2E2E", // borders on cards, inputs, row separators
        smoke: "#383838", // structural borders: sidebar edge, header rule
        ivory: "#EFECE7", // primary text, headline figures
        silver: "#DEDEDE", // secondary text
        stone: "#A39C8F", // tertiary text, labels, metadata
        error: "#F87171", // failed reconciliation, declined, destructive
        positive: "#5FB682", // passed reconciliation, approved, funded
        warning: "#D9A55B", // flagged for attention
      },
      fontFamily: {
        display: ['"Playfair Display"', "Georgia", "serif"], // screen titles + headline stats only
        sans: ['"Inter"', "system-ui", "sans-serif"], // everything else
      },
      // Design-prompt radii: 2px buttons/inputs, 4px max cards/containers, 9999px chips.
      // Nothing in between. We pin sm=2px and md=4px so the primitives' rounded-sm /
      // rounded-md land on the only two permitted application-layer radii.
      borderRadius: {
        sm: "2px", // buttons, inputs
        DEFAULT: "2px",
        md: "4px", // cards, containers (the maximum)
        lg: "4px",
        chip: "9999px", // status chips only
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
