# Phase 7: Mobile App — Demo Experience — Context

**Gathered:** 2026-03-31
**Status:** Ready for planning

<domain>
## Phase Boundary

Transform the existing `sterling-portfolio` React 18 app from a static mock into a polished, investor-ready demo experience. All 7 screens (Home, Card, Invest, Transfer, Concierge, Settings, SignIn) must render production-quality content driven by pre-seeded demo data. The app routes data based on which demo credential is used — no real backend auth, no real issuing-bank or card-processor card, no live Plaid data.

**What this phase delivers:**
- 4 demo accounts, each seeded to a distinct risk tier (Low/Medium/High/Critical)
- SignIn screen: Face ID (primary) + email/password (secondary) — both enter demo mode
- Upgraded mock data: realistic $500K+ portfolio, ETFs + individual stocks, 60-90 day transaction history
- Metal card render placeholder slot on Card screen (asset provided externally)
- All MVP card controls visible and tappable (visual feedback only — no real API calls)
- Polish pass across all screens — no empty states, no loading spinners during demo
- Concierge: existing requests + interactive new request submission with success state

**What this phase does NOT deliver:**
- Real Cognito authentication (Phase 8)
- Real Plaid data (Phase 8)
- PATCH /demo/risk-tier surfaced in UI (backend-only, not needed with per-account model)
- Actual card freeze/Apple Pay/limit enforcement (controls shown, not wired to backend)

**Dependencies:** Phase 2 backend exists but is NOT required — Phase 7 is fully self-contained with hardcoded demo mode. Phase 8 wires the real auth path.

</domain>

<decisions>
## Implementation Decisions

### Demo Mode Architecture

- **D-01:** Demo mode is hardcoded via `DEMO_MODE` env var / compile flag. The app always serves demo data in Phase 7. No backend account type resolution. Phase 8 adds the real auth path using Phase 2/3 Cognito. Demo mode failure = impossible (no network dependency).
- **D-02:** Demo account selection is credential-based: 4 specific email/password pairs, each mapping to a distinct risk tier. No runtime switcher UI needed. Phase 6's `PATCH /demo/risk-tier` is backend-only and not exposed in Phase 7.

### Demo Accounts

| Account | Email | Risk Tier | Portfolio | Debt | Ratio |
|---------|-------|-----------|-----------|------|-------|
| Low Risk | lowrisk@demo.com | Low | ~$512K | ~$51K | 10% |
| Medium Risk | mediumrisk@demo.com | Medium | ~$512K | ~$318K | 62% |
| High Risk | highrisk@demo.com | High | ~$512K | ~$389K | 76% |
| Critical | criticalrisk@demo.com | Critical/Liquidation | ~$512K | ~$440K | 86% |

- **D-03:** Single shared password for all 4 accounts (e.g., `Standard2026!` or similar clean password). Written on a presenter crib sheet — not fumbled from memory.
- **D-04:** Face ID tap → Low Risk account by default (the aspirational "healthy" state — first impression for investors who don't use the email path).

### SignIn Screen

- **D-05:** Face ID is primary (tap → instant entry into Low Risk demo). Email/password option sits below as secondary ("Sign in with email" link). Both paths enter demo mode.
- **D-06:** Email/password form accepts only the 4 defined demo credentials. Entering an unknown email/password shows a subtle error state — consistent with real app behavior.

### Demo Portfolio & Persona

- **D-07:** All 4 accounts share the same portfolio holdings and total value (~$512,847 — realistic non-round number). What differs per account: outstanding debt, card balance, transaction history, and risk UI state.
- **D-08:** Portfolio composition: majority Vanguard ETFs (VTI, VXUS, BND, VNQ) + a mix of individual tech/blue-chip stocks (e.g., AAPL, MSFT, GOOGL). Values are realistic non-round numbers, not clean allocations.
- **D-09:** Portfolio composition stored as a named, easily-modifiable export in `mockData.ts` — a simple array of JSON objects (symbol, name, value, shares, change). No restructuring needed to update values before a demo.
- **D-10:** 3 linked brokerage accounts: 2 taxable brokerages + 1 IRA. Same structure as current mock.
- **D-11:** Display name: initials only (e.g., "A.R.") shown in the Home header avatar. Underlying name is a named constant in mockData — easily changed without touching component code.
- **D-12:** Credit limit for Low Risk account: use Phase 6 formula result (~$120K–$130K, calculated as 25% of portfolio value × weighted liquidity discount). Other accounts scale their credit limit (or show it frozen for Critical).

### Transaction History

- **D-13:** 60-90 days of transaction history. Each of the 4 demo accounts has a **distinct** transaction history reflecting their spending level:
  - **Low Risk:** Moderate balanced spend. Mix of premium lifestyle + everyday premium.
  - **Medium Risk:** Higher spend across more categories. More frequent transactions.
  - **High Risk:** Heavy spend concentration. Larger ticket items, high-frequency.
  - **Critical:** Maxed-out recent spend pattern leading to the critical state.
- **D-14:** Transaction tone: premium lifestyle (Nobu, Net-a-Porter, Equinox, Michelin restaurants) **mixed with** everyday premium (Whole Foods, Sweetgreen, Uber Black, Apple Store, SoulCycle, One Medical). The card works everywhere — not just at The Capital Grille.
- **D-15:** Rewards/cashback data **removed** from all mock data and transaction objects. Per requirements, rewards is an anti-feature in v1. Rewards noted as a potential future feature but not emphasized.

### Card Screen

- **D-16:** Metal card render shown as the visual hero of the Card screen. **External asset dependency** — the card image (a render of the metal card from the card manufacturer) will be provided by the user after being produced via Kling/Gemini/similar AI render tools. Phase 7 code includes a named image import slot and placeholder. The card render replaces the placeholder when the asset is ready — no code changes needed.
- **D-17:** PAN display: last 4 digits shown by default (e.g., "ending in 8842"). Tap card → reveal full fake 16-digit PAN, CVV, and expiry. Standard banking app UX convention.
- **D-18:** All MVP card controls are visible and tappable — controls show visual feedback (toast notification or modal) but do NOT call real APIs:
  - Lock / Freeze card (visual frozen state toggle)
  - View full card details (PAN/CVV reveal)
  - Apple Pay / Google Pay add to wallet (simulated success prompt)
  - Set spending limits (per-category limit UI)
- **D-19:** Card screen metrics displayed: credit balance, statement balance, available credit, credit limit, utilization percentage, payment due date, minimum due, autopay status.
- **D-20:** **Portfolio performance replaces rewards section.** Show: portfolio day change (+$X.XX / +X.XX%) and collateral coverage ratio. Ties the card directly to the investment account — the product's differentiator. Rewards/points widget removed.
- **D-21:** **Critical/Liquidation account Card screen:** Card render appears visually frozen (greyed out / locked state). Banner displayed: *"Your collateral transfer has been initiated. Credit line paused."* All card controls are disabled/dimmed. This demonstrates the risk engine's automatic protection mechanism.

### Screen Polish

- **D-22:** All screens must render demo-quality content during a live demo — no empty states, no loading spinners, no placeholder text visible at any point. Each screen has complete, realistic content.
- **D-23:** **Concierge** receives highest polish attention (primary feature differentiator). Existing active requests displayed (Le Bernardin, Hamilton, Aman Tokyo — upgraded and expanded). Interactive new request submission: category select → details form → success state ("Your request has been submitted"). New submitted requests persist in session state (not permanent).
- **D-24:** **Transfer** screen: distinct Pay vs. Transfer flows. Pay = pay card balance; Transfer = move money between accounts. Each has a complete form and simulated success state.
- **D-25:** **Settings** screen: populated with realistic content — profile info (editable initials/name), notification preferences, security settings (Face ID toggle, change password), linked accounts list. No empty sections.

### Claude's Discretion

- Password value for demo accounts (the specific string for `Standard2026!` or equivalent — keep it clean, memorable, easy to type on mobile).
- Exact non-round portfolio value (~$512K range — Claude picks a realistic number like $512,847.39).
- Individual stock selection within the "some tech/blue-chip stocks" guidance (3-4 stocks alongside the ETFs).
- Concierge request categories, specific venue names, and request details beyond the existing mock — Claude creates a full, rich set of 5-8 active requests.
- Transfer screen UX flow details.
- Exact transaction amounts and merchant names within the tone guidance.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Existing App Code
- `4. Code/standard-app/sterling-portfolio/src/lib/mockData.ts` — Current mock data structure (starting point for all upgrades)
- `4. Code/standard-app/sterling-portfolio/src/App.tsx` — Router setup, all page imports, dark mode wrapper
- `4. Code/standard-app/sterling-portfolio/src/pages/SignIn.tsx` — Current Face ID auth flow (to extend with email/password)
- `4. Code/standard-app/sterling-portfolio/src/pages/Home.tsx` — Home screen layout and transaction filtering
- `4. Code/standard-app/sterling-portfolio/src/pages/Card.tsx` — Card screen (primary focus for metal render and controls)
- `4. Code/standard-app/sterling-portfolio/src/pages/Concierge.tsx` — Concierge screen (priority polish target)
- `4. Code/standard-app/sterling-portfolio/src/components/OverlayGraph.tsx` — Chart component used on Home

### Phase Decisions That Feed Into Phase 7
- `.planning/phases/06-risk-engine-credit-modeling/06-CONTEXT.md` §D-21 — Demo risk tier seed values (Low/Medium/High portfolio values and debt ratios that Phase 7 must replicate in mock data)
- `.planning/REQUIREMENTS.md` — APP-01, APP-02, APP-05, APP-07 are the acceptance criteria for this phase

### Brand & Design
- `4. Code/standard-app/BRAND_AUDIT.md` — Brand audit for the mobile app
- `1. Claude Context/4. Design Information/visual-identity.md` — Color palette and visual rules (dark mode, monochromatic)

### Requirements
- `.planning/REQUIREMENTS.md` §Mobile App — APP-01 through APP-07 acceptance criteria

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `OverlayGraph` component: chart with 1D/1W/1M/3M/1Y tabs — already functional, just needs upgraded data values
- `StatusBar`, `TabBar` components in `components/ui/` — already built and used across all pages
- `mockData.ts` exports: `cardData`, `portfolioData`, `accounts`, `positions`, `transactions`, `conciergeCategories`, `conciergeRequests`, `chartData` — all need upgrading, not restructuring
- `framer-motion` already installed and used for all page animations (staggerChildren pattern)
- `shadcn/ui` component library already integrated (Toaster, Sonner, Tooltip, etc.)
- `@tanstack/react-query` already in QueryClientProvider — available for data fetching patterns when Phase 8 needs it
- `react-router-dom` already set up with all 7 routes

### Established Patterns
- All pages use framer-motion `containerVariants` / `itemVariants` stagger animation pattern
- Dark mode forced globally via `className="dark"` on the root div in App.tsx
- Currency formatting via `Intl.NumberFormat("en-US", { style: "currency" })` pattern used in Home.tsx
- Navigation via `useNavigate()` hook — consistent across pages
- Tailwind utility classes throughout — no CSS modules

### Integration Points
- Demo account routing: `mockData.ts` needs a `DEMO_ACCOUNTS` map keyed by email → risk tier data
- SignIn.tsx needs: email/password form below Face ID button, credential validation against `DEMO_ACCOUNTS`
- Each page that reads from `mockData` needs to read from the currently-authenticated demo account's data rather than the global export
- A lightweight `DemoContext` (React context) can hold the current demo account selection and expose it to all pages

### External Asset Dependency
- **Card render image:** Required for Card screen hero visual. Asset does not exist yet — will be produced externally (Kling/Gemini AI render of the metal card). Code must include a named import slot (`import cardRender from '@/assets/card-render.png'`) with a placeholder fallback so the app builds without the asset.

</code_context>

<specifics>
## Specific Ideas

- The crib sheet of credentials (lowrisk@demo.com / mediumrisk@demo.com / etc.) is the presenter's tool — write it on a card kept with the demo device. Credentials are never shown in the app UI.
- Face ID biometric tap always enters the Low Risk / best-state account. This is the "opening" demo state — portfolio healthy, card in good standing. The email path is used to switch to higher-risk scenarios during the pitch.
- The Critical/Liquidation account is the "grand finale" of the demo: shows the system protecting itself automatically. Requires narration — have it last in the demo sequence.
- Transaction data should tell a story per account: Low Risk is balanced/healthy spend, Critical Risk has a clear overspend narrative visible in the transaction history.
- Rewards/cashback removed per product strategy. The `rewardsEarned` fields on existing transactions must be cleaned up from mockData.ts — don't leave orphaned fields.
- Card render image slot: use a graceful placeholder (e.g., a styled div with card dimensions, brand color, and "The Standard" text) so the app looks intentional even before the actual render asset arrives.

</specifics>

<deferred>
## Deferred Ideas

- **PATCH /demo/risk-tier in-app UI** — Not needed. Per-account credential model replaces runtime switching. If a presenter needs to switch mid-demo, they sign out and sign in with a different credential. The backend endpoint (Phase 6) remains available for internal admin use.
- **Real biometric authentication** — Phase 8. Face ID in Phase 7 is simulated (tap → demo mode). Actual WebAuthn/Face ID integration is post-demo.
- **Push notifications** — Phase 8 / post-launch. Risk alerts are shown as in-app banners in the demo, not real push.
- **Rewards/cashback program** — Noted as potential future feature per user. Not in v1 product strategy. Don't build the UI — only leave a note in the Settings screen ("Rewards program: Coming soon").
- **Deep link from notification to app** — Post-Phase 8 concern.
- **Plaid Link in-app flow** — Phase 8 (APP-03, APP-04).
- **Real Cognito sign-in** — Phase 8 (APP-06).

</deferred>

---

*Phase: 07-mobile-app-demo-experience*
*Context gathered: 2026-03-31*
