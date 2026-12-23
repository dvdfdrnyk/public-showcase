import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        serif: ["'Playfair Display'", "Georgia", "serif"],
        sans: ["ui-sans-serif", "system-ui", "sans-serif"],  // system sans per spec
        brand: ["'Scheherazade New'", "Georgia", "serif"],   // 23 STREET wordmark
        section: ["'Inter'", "system-ui", "sans-serif"],     // Section labels — Inter UPPERCASE per visual_identity.md UI rule
        ui: ["'Inter'", "system-ui", "sans-serif"],          // Nav, labels, buttons
        // Spec role-name aliases (visual_identity.md §Typography). Mirrors
        // standard-website. Adopt these in new code; the older role-names
        // (serif / sans / brand / section) stay until the Decision 1A
        // promotion pass retires them.
        display: ["'Playfair Display'", "Georgia", "serif"],   // Headlines, H1, numeric display
        body: ["ui-sans-serif", "system-ui", "sans-serif"],     // Body, marketing prose, UI
        editorial: ["'Zen Antique'", "Georgia", "serif"],       // Long-form legal / disclosure only
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        silver: "hsl(var(--silver))",
        stone: "hsl(var(--stone))",
        smoke: "hsl(var(--smoke))",
        "surface-elevated": "hsl(var(--surface-elevated))",
        // Brand-named tokens (Phase 4-A D1B additive migration).
        // Mirrors standard-website. Use these in new code; shadcn aliases
        // (bg-background / text-foreground / bg-card / etc.) remain for
        // existing ui/* primitives until Phase 4-A wraps and we promote
        // to a single token vocabulary (D1A).
        midnight: "var(--midnight)",
        charcoal: "var(--charcoal)",
        ash: "var(--ash)",
        ivory: "var(--ivory)",
        error: "var(--error)",
        positive: "var(--positive)",
        "card-surface": "var(--card-surface)",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      spacing: {
        "18": "4.5rem",
        "22": "5.5rem",
        "safe-bottom": "env(safe-area-inset-bottom)",
        "safe-top": "env(safe-area-inset-top)",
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
        "fade-up": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-up": "fade-up 0.4s ease-out",
        "fade-in": "fade-in 0.3s ease-out",
        shimmer: "shimmer 2s linear infinite",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
