# Phase 7: Mobile App — Demo Experience — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-03-31
**Phase:** 07-mobile-app-demo-experience
**Areas discussed:** Demo mode entry, Demo user persona & portfolio, Card screen fidelity, Runtime demo switching (resolved via per-account model)

---

## Demo Mode Entry

| Option | Description | Selected |
|--------|-------------|----------|
| Hardcoded demo mode | DEMO_MODE compile flag / env var — no backend needed | ✓ |
| Backend account type call | Phase 2 backend resolves account_type='demo' in JWT | |
| Demo credentials + mock auth | Hardcoded email/password, simulates real flow | |

**User's choice:** Hardcoded demo mode.
**Notes:** Keeps Phase 7 fully self-contained. Phase 8 adds the real auth path.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Keep Face ID only | Tap biometric → instant access | |
| Email + password form | Traditional form, conventional | |
| Both — Face ID primary + email below | Face ID as hero, email link underneath | ✓ |

**User's choice:** Both — Face ID primary with email/password option below.
**Notes:** Face ID for the "wow" demo moment; email path enables switching between risk tier accounts.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Any input passes | Type anything → sign in succeeds | |
| Specific demo credentials | Fixed email/password pairs | ✓ |

**User's choice:** Specific credentials, one per risk tier. Different accounts showcase different risk tiers. Credentials written on a crib sheet — not memorized.
**Notes:** User clarified this ties into runtime switching — per-account credentials replaces the need for an in-app risk tier switcher.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Face ID → Low Risk (best state) | Aspirational healthy account as default | ✓ |
| Face ID → Medium Risk | Shows monitoring state immediately | |
| You decide | | |

**User's choice:** Low Risk / best state for Face ID default.

---

| Option | Description | Selected |
|--------|-------------|----------|
| 3 accounts (Low/Medium/High) | Matches Phase 6's three seeded tiers | |
| 4 accounts (add Critical/Liquidation) | Full risk spectrum including system self-protecting | ✓ |
| 2 accounts | Just good and bad state | |

**User's choice:** 4 accounts after learning what Critical/Liquidation state shows.
**Notes:** User wanted explanation of 4th state before deciding. Critical shows frozen card + liquidation banner — demonstrates the risk engine protecting itself. Requires narration to land correctly but is the "grand finale" of the demo.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Role-named emails (lowrisk@demo.com...) | Obvious which account is which risk tier | ✓ |
| Numbered (demo1@demo.com...) | Less descriptive | |
| Branded (first.last@company.example...) | Named users, more realistic | |

**User's choice:** Role-named emails: lowrisk@demo.com, mediumrisk@demo.com, highrisk@demo.com, criticalrisk@demo.com.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Single shared password | One password, four accounts | ✓ |
| Password matches email prefix | Low2026, Medium2026, etc. | |
| You decide | | |

**User's choice:** Single shared password for all 4 accounts.

---

## Demo User Persona & Portfolio

| Option | Description | Selected |
|--------|-------------|----------|
| $500K (matches Phase 6 seed) | Aspirational, ideal H.E.N.R.Y. customer | ✓ |
| $250K–$350K | More relatable range | |
| $1M+ | Ultra-high-net-worth positioning | |

**User's choice:** $500K+ (realistic non-round number).
**Notes:** User clarified all 4 accounts share the SAME portfolio value and holdings — only spending/debt differs per account to drive the different risk ratios.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Initials only | "A.R." avatar, minimal, brand-consistent | ✓ |
| Full name | More personal | |
| 23 STREET / The Standard | Generic brand placeholder | |

**User's choice:** Initials only. Name is easily customizable as a named constant in mockData.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Keep Vanguard ETFs + upgrade values | VTI, VXUS, BND, VNQ — credible, recognizable | |
| Add individual stocks | AAPL, MSFT, GOOGL mix | |
| Mixed (ETFs majority + some individual stocks) | Best of both | ✓ |

**User's choice:** Vanguard ETFs as majority + a few individual blue-chip/tech stocks. Portfolio values must be realistic non-round numbers. Composition stored as a simple JSON array for easy modification.

---

| Option | Description | Selected |
|--------|-------------|----------|
| 3 accounts (current structure) | 2 taxable + 1 IRA | ✓ |
| 2 accounts | Simpler | |
| 4+ accounts | Multiple institutions | |

**User's choice:** 3 linked accounts (2 taxable + 1 IRA). Keep existing structure.

---

| Option | Description | Selected |
|--------|-------------|----------|
| ~30 days (current) | Enough to show spend pattern | |
| 60-90 days | More history, more convincingly used | ✓ |
| You decide | | |

**User's choice:** 60-90 days of transaction history.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Luxury tone only | Capital Grille, Four Seasons, Hermès, Delta | |
| Everyday premium only | Whole Foods, Sweetgreen, Uber Black | |
| Mixed tone | Luxury + everyday premium | ✓ |

**User's choice:** Mix luxury lifestyle with everyday premium — emphasizes the card works everywhere.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Same transactions all accounts | One history, debt level varies | |
| Different transaction histories per account | Reflects each account's spending level | ✓ |

**User's choice:** Different transaction histories per account — tells a more realistic story for each risk tier.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Phase 6 formula result (~$120K-$130K) | 25% of portfolio × liquidity discount | ✓ |
| Round number ($100K / $150K) | Clean at a glance | |

**User's choice:** Use Phase 6 formula result for credit limit on Low Risk account.

---

## Card Screen Fidelity

| Option | Description | Selected |
|--------|-------------|----------|
| Full metal card render | Hero visual with branding, last 4, metallic surface | ✓ |
| Card data only, no render | Data-first, no visual | |
| Static marketing image | Non-interactive | |

**User's choice:** Full metal card render. Asset is EXTERNAL — produced via Kling/Gemini AI render tools. Code includes image placeholder slot. Renders do not exist yet; will be provided.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Last 4 default, tap to reveal PAN | Standard banking app UX | ✓ |
| Always hidden | Simpler | |
| Always show full PAN | Maximum visibility | |

**User's choice:** Last 4 default, tap to reveal full fake PAN + CVV + expiry.

---

**Card controls (multi-select):**
| Control | Selected |
|---------|----------|
| Lock / Freeze card | ✓ |
| View full card details | ✓ |
| Apple Pay / Google Pay | ✓ |
| Set spending limits | ✓ |

**Notes:** All MVP features should have a visible control in the demo — tap shows visual feedback (toast/modal) but doesn't call real APIs. Also includes all standard card metrics: credit utilization, max credit line, payment info.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Remove rewards, show borrowing power | Unique product metric | |
| Keep rewards as placeholder | Leave for later | |
| Replace with portfolio performance metric | Day change + collateral coverage | ✓ |

**User's choice:** Portfolio performance metric (day change + collateral coverage ratio) replaces rewards. Note rewards as potential future feature but don't emphasize.

---

**Critical/Liquidation Card screen:**
| Option | Description | Selected |
|--------|-------------|----------|
| Frozen card + liquidation banner | Greyed card, "Credit line paused" banner | ✓ |
| Card screen blocked entirely | Redirect to risk alert screen | |
| You decide | | |

**User's choice:** Frozen card with liquidation banner. Controls disabled.

---

## Screen Polish

| Option | Description | Selected |
|--------|-------------|----------|
| Concierge priority | Most polish on differentiator feature | |
| Transfer priority | | |
| Settings priority | | |
| All equal, Concierge highest | Equal baseline, Concierge gets extra attention | ✓ |

**User's choice:** All screens polished equally; Concierge gets highest attention as a main card feature differentiator.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Allow new request submission | Interactive flow with success state | ✓ |
| View-only | Show existing requests only | |
| You decide | | |

**User's choice:** Show active requests AND allow new request submission. Success state included for interactive feel.

---

## Runtime Demo Switching

**Resolved without separate discussion.** The per-credential demo account model (4 accounts × 4 risk tiers) eliminates the need for a runtime switcher. Presenter switches accounts by signing out and signing in with a different credential. Phase 6's `PATCH /demo/risk-tier` remains backend-only.

---

## Claude's Discretion

- Demo account shared password value
- Exact portfolio value (~$512K range)
- Specific individual stock selection (3-4 alongside ETFs)
- Full Concierge request set (venue names, categories, details)
- Transfer screen UX flow
- Transaction amounts and merchant names within tone guidance

## Deferred Ideas

- PATCH /demo/risk-tier in-app UI — replaced by credential-based account switching
- Rewards/cashback program — potential future feature, not in v1
- Real biometric auth — Phase 8
- Push notifications — Phase 8 / post-launch
