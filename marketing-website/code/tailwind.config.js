/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Brand palette — canonical, per visual_identity.md
        midnight: '#121212',
        charcoal: '#232323',
        ash: '#2E2E2E',
        smoke: '#383838',
        ivory: '#EFECE7',
        silver: '#DEDEDE',
        stone: '#A39C8F',
        // Sanctioned accent colors — only two; reserved for state
        error: '#F87171',             // form errors, destructive confirmations, invalid-input borders
        positive: '#5FB682',          // positive portfolio performance, approval / success prompts
        // Illustration-only — physical card surface in SVG renderings (Protocol.tsx, future standard-app card mocks)
        // NOT a UI container color. UI cards use `charcoal`.
        'card-surface': '#1A1A1A',
        // Semantic aliases — shadcn-style names mapped to brand tokens
        foreground: '#EFECE7',        // = ivory
        background: '#121212',        // = midnight
        primary: '#DEDEDE',           // = silver
        'primary-foreground': '#121212',
        'muted-foreground': '#A39C8F', // = stone
        hairline: '#383838',          // = smoke
      },
      fontFamily: {
        // Named fonts — by face
        playfair: ['"Playfair Display"', 'serif'],
        scheherazade: ['"Scheherazade New"', 'serif'],
        'zen-antique': ['"Zen Antique"', 'serif'],
        inter: ['Inter', 'sans-serif'],
        // Semantic aliases — by role, per visual_identity.md typography spec
        display: ['"Playfair Display"', 'Georgia', 'serif'],   // Headlines, H1, titles
        body: ['ui-sans-serif', 'system-ui', 'sans-serif'],     // Body copy, marketing prose, microcopy, buttons
        ui: ['Inter', 'sans-serif'],                            // Nav, labels, tags, structural UI
        editorial: ['"Zen Antique"', 'Georgia', 'serif'],       // Long-form legal / disclosure copy only
      },
    },
  },
  plugins: [],
}
