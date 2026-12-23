/**
 * Design tokens for the Standard developer dashboard — 23 STREET app surface.
 *
 * Mirrors the canonical design system vendored at `src/design-system/`
 * (`colors_and_type.css` + `app.css`). These JS tokens shadow the CSS variables
 * so the inline-styled, data-dense console resolves to the same seven-color
 * palette, 4px geometry, and type roles as the `.standard-*` classes. Strategic
 * SOT: the 23 STREET visual identity guide.
 *
 * Hard rules carried over from the system:
 *  - Seven colors + two accents, NO hue. No blue, no #FFFFFF, no pure-black text.
 *  - Emphasis is carried by Ivory/Stone + weight + type — not by an accent color.
 *  - Error (#F87171) = destructive/validation ONLY. Positive (#5FB682) = gain ONLY.
 *  - 4px radius cap on surfaces; pills at 9999px; nothing in between.
 */
export const theme = {
  color: {
    // ── Backgrounds (Midnight / Charcoal / Ash / Smoke) ──────────────
    bg: '#121212', // Midnight — app canvas
    surface: '#232323', // Charcoal — cards, elevated containers, inputs, avatars
    surfaceAlt: '#1b1b1b', // recessed surface (between Midnight and Charcoal) — table zebra, wells
    border: '#2E2E2E', // Ash — borders, hairline dividers
    hairline: '#383838', // Smoke — structural/header lines

    // ── Text (Ivory / Silver / Stone) ────────────────────────────────
    text: '#EFECE7', // Ivory — primary text
    textSecondary: '#DEDEDE', // Silver — secondary text, microcopy
    textMuted: '#A39C8F', // Stone — labels, metadata, tertiary, placeholders

    // ── Emphasis (no hue) — `accent` retained for call-site compatibility ──
    accent: '#EFECE7', // was blue (#2f81f7) → Ivory. Primary emphasis / "filled" CTA bg on hover.
    accentText: '#121212', // Midnight — text atop an Ivory fill

    // ── Sanctioned STATE accents (sole-use) ──────────────────────────
    success: '#5FB682', // Positive — gain / affirmation / ok ONLY
    positive: '#5FB682',
    danger: '#F87171', // Error — destructive / validation ONLY
    error: '#F87171',
    warn: '#A39C8F', // No amber in the palette — caution/neutral reads as Stone

    // ── Recessed / disabled ──────────────────────────────────────────
    grayedBg: '#1b1b1b',
    grayedText: '#6f6a61', // muted Stone
  },

  // ── Geometry ───────────────────────────────────────────────────────
  radius: '4px', // 4px UI surface cap (was 8px)
  radiusPill: '9999px', // tag pills only

  // ── Type roles (mirror colors_and_type.css) ─────────────────────────
  display: "'Playfair Display', Georgia, serif", // headings / display
  ui: "'Inter', system-ui, sans-serif", // nav / labels / buttons — UPPERCASE, tracked
  sans: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", // body / prose
  numeric: "'Scheherazade New', Georgia, serif", // hero numerics (.numeric-title), tabular-nums
  /**
   * Monospace stack for raw API-key / id strings ONLY. The 23 STREET system has
   * no mono role; this is a scoped, justified product-surface adaptation for a
   * developer console where character-accurate secret display matters (the same
   * reasoning behind the system's §5 component-scoped exceptions). Never use it
   * for general numerics — those use `numeric` / `.numeric-supporting`.
   */
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
} as const;

export const tierLabel: Record<string, string> = {
  base: 'Base (1 key)',
  standard: 'Standard (5 keys)',
  full: 'Full (23 keys)',
};
