# Phase 7: Mobile App — Demo Experience — Research

**Researched:** 2026-03-31
**Domain:** React 18 / TypeScript / Vite / shadcn / framer-motion — demo data architecture, multi-account context, card UI polish
**Confidence:** HIGH — all findings derived from direct codebase inspection and locked CONTEXT.md decisions

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Demo Mode Architecture**
- D-01: Demo mode is hardcoded via `DEMO_MODE` env var / compile flag. The app always serves demo data in Phase 7. No backend account type resolution. Phase 8 adds the real auth path. Demo mode failure = impossible (no network dependency).
- D-02: Demo account selection is credential-based: 4 specific email/password pairs, each mapping to a distinct risk tier. No runtime switcher UI needed.

**Demo Accounts**

| Account | Email | Risk Tier | Portfolio | Debt | Ratio |
|---------|-------|-----------|-----------|------|-------|
| Low Risk | lowrisk@demo.com | Low | ~$512K | ~$51K | 10% |
| Medium Risk | mediumrisk@demo.com | Medium | ~$512K | ~$318K | 62% |
| High Risk | highrisk@demo.com | High | ~$512K | ~$389K | 76% |
| Critical | criticalrisk@demo.com | Critical/Liquidation | ~$512K | ~$440K | 86% |

- D-03: Single shared password for all 4 accounts.
- D-04: Face ID tap → Low Risk account by default.

**SignIn Screen**
- D-05: Face ID is primary (tap → instant entry into Low Risk). Email/password sits below as "Sign in with email" link.
- D-06: Email/password form accepts only the 4 defined demo credentials. Unknown credentials show subtle error state.

**Demo Portfolio & Persona**
- D-07: All 4 accounts share the same portfolio holdings and total value (~$512,847). What differs: outstanding debt, card balance, transaction history, risk UI state.
- D-08: Portfolio composition: Vanguard ETFs (VTI, VXUS, BND, VNQ) + individual tech/blue-chip stocks (AAPL, MSFT, GOOGL). Realistic non-round values.
- D-09: Portfolio composition stored as a named, easily-modifiable export in `mockData.ts` — simple array of JSON objects.
- D-10: 3 linked brokerage accounts: 2 taxable + 1 IRA. Same structure as current mock.
- D-11: Display name: initials only (e.g., "A.R.") in Home header avatar. Named constant in mockData.
- D-12: Credit limit for Low Risk: ~$120K–$130K (25% × portfolio × liquidity discount). Other accounts scale accordingly; Critical shows frozen ($0 available).

**Transaction History**
- D-13: 60-90 days of distinct transaction history per account, reflecting each account's spending pattern.
- D-14: Premium lifestyle mixed with everyday premium merchants (no rewards/cashback).
- D-15: `rewardsEarned` field removed from all mock data and transaction objects.

**Card Screen**
- D-16: Metal card render shown as hero. External asset dependency — code uses named import slot with placeholder fallback.
- D-17: PAN display: last 4 by default; tap card → reveal full fake 16-digit PAN + CVV + expiry.
- D-18: All MVP card controls visible and tappable — visual feedback only, no real API calls.
- D-19: Card screen metrics: credit balance, statement balance, available credit, credit limit, utilization %, payment due date, minimum due, autopay status.
- D-20: Portfolio performance replaces rewards section — day change + collateral coverage ratio.
- D-21: Critical account Card screen: card render greyed out, banner "Your collateral transfer has been initiated. Credit line paused.", all controls disabled.

**Screen Polish**
- D-22: No empty states, no loading spinners — all screens demo-quality at all times.
- D-23: Concierge receives highest polish. 5-8 active requests. Interactive new request submission with success state.
- D-24: Transfer screen: distinct Pay vs. Transfer flows, each with complete form and simulated success state.
- D-25: Settings screen: populated with realistic content — no empty sections.

### Claude's Discretion

- Password value for demo accounts (clean, memorable string for `Standard2026!` or equivalent).
- Exact non-round portfolio value (~$512K range).
- Individual stock selection (3-4 stocks alongside the ETFs).
- Concierge request categories, venue names, and request details (5-8 active requests, full rich set).
- Transfer screen UX flow details.
- Exact transaction amounts and merchant names within the tone guidance.

### Deferred Ideas (OUT OF SCOPE)

- PATCH /demo/risk-tier in-app UI
- Real biometric authentication (Phase 8)
- Push notifications (Phase 8 / post-launch)
- Rewards/cashback program (not in v1)
- Deep link from notification to app (post-Phase 8)
- Plaid Link in-app flow (Phase 8)
- Real Cognito sign-in (Phase 8)
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| APP-01 | App resolves data source based on account type — demo accounts display pre-seeded demo portfolios and card data; real accounts display live Plaid data | DemoContext pattern — credential-based account resolution, no network call. `DEMO_MODE` flag gates all data reads to local mock. |
| APP-02 | Demo account shows a pre-seeded portfolio with realistic holdings, a simulated card balance, and a spend history — suitable for investor demos | mockData.ts upgrade to $512K+ portfolio with 60-90 day per-account transaction history, 4 risk-tier account objects. |
| APP-05 | Card screen shows a demo/sandboxed card for all v1 accounts — no real issuing-bank or card-processor card required | CardRender component with image slot + placeholder fallback, PAN reveal toggle, freeze state, portfolio performance section replacing rewards. |
| APP-07 | All screens not covered by live data (Transfer, Concierge, Settings, spend history) render polished mock/demo data | Per-account mock data on every screen, no empty states, Transfer/Concierge/Settings fully populated. |
</phase_requirements>

---

## Summary

Phase 7 is a **pure frontend transformation** of the existing `sterling-portfolio` React 18 app. No new backend dependencies are introduced — all work is data architecture, component authoring, and screen polish within the existing Vite/React/TypeScript/Tailwind/shadcn/framer-motion stack.

The central engineering challenge is **multi-account context**: the app currently reads from flat global exports in `mockData.ts`. Phase 7 must introduce a `DemoContext` that holds the currently-authenticated demo account's data and exposes it to all pages. Every page component currently imports directly from `mockData` — those imports must be redirected to context reads. This is the largest structural change in the phase.

The second challenge is the **Card screen rebuild**: the current card display is a styled gradient div with no controls beyond freeze. Phase 7 transforms it into the product's visual centerpiece — metal card hero with image slot, PAN reveal, Apple Pay simulation, spending limits UI, and a portfolio performance section that replaces the rewards widget that currently exists in both Card.tsx and OverlayGraph.tsx.

**Primary recommendation:** Implement DemoContext first (it unblocks all other screens), then rebuild Card screen, then upgrade mockData, then polish remaining screens (Concierge, Transfer, Settings, SignIn). This order minimizes rework.

---

## Standard Stack

No new packages need to be installed. All required libraries are already in `package.json`.

### Core (already installed)
| Library | Version | Purpose | Status |
|---------|---------|---------|--------|
| react | 18.3.1 | Framework | Installed |
| react-router-dom | 6.30.1 | Routing | Installed |
| framer-motion | 12.24.7 | All page/item animations | Installed |
| tailwindcss | 3.4.17 | Utility styling | Installed |
| lucide-react | 0.462.0 | All icons | Installed |
| sonner | 1.7.4 | Toast notifications (freeze feedback) | Installed |
| @radix-ui/react-alert-dialog | 1.1.14 | Apple Pay simulated modal | Installed |
| @radix-ui/react-sheet (via shadcn) | present | Bottom sheet for Concierge new request | Installed |
| @radix-ui/react-switch | 1.2.5 | Settings toggles | Installed |
| @radix-ui/react-select | 2.2.5 | Concierge category picker | Installed |
| zod | 3.25.76 | Form validation (email/password) | Installed |
| react-hook-form | 7.61.1 | SignIn email form | Installed |
| @hookform/resolvers | 3.10.0 | Zod resolver for react-hook-form | Installed |
| date-fns | 3.6.0 | Transaction date formatting (60-90 day history) | Installed |
| recharts | 2.15.4 | Chart on Invest and OverlayGraph | Installed |

**Installation:** No `npm install` needed for this phase.

---

## Architecture Patterns

### Recommended Project Structure (additions only)
```
src/
├── lib/
│   ├── mockData.ts              # UPGRADE: replace flat exports with per-account structure
│   └── demoAccounts.ts          # NEW: DEMO_ACCOUNTS map + account data types
├── context/
│   └── DemoContext.tsx          # NEW: React context provider for current demo account
├── components/
│   ├── CardRender.tsx           # NEW: metal card visual (image slot + placeholder + PAN reveal)
│   ├── MetricCard.tsx           # NEW: reusable 2-up metric display (label + value)
│   ├── RiskBanner.tsx           # NEW: Critical account state banner
│   ├── EmailSignInForm.tsx      # NEW: email + password form with DEMO_ACCOUNTS validation
│   ├── TransferFlow.tsx         # NEW: stepped Pay/Transfer flow (or inline in Transfer.tsx)
│   └── ConciergeRequestSheet.tsx # NEW: bottom sheet with form + success state
└── pages/
    ├── SignIn.tsx               # MODIFY: add email path, DemoContext login
    ├── Home.tsx                 # MODIFY: read from DemoContext instead of global mockData
    ├── Card.tsx                 # REBUILD: CardRender, controls, portfolio performance section
    ├── Invest.tsx               # MODIFY: read portfolio from DemoContext
    ├── Transfer.tsx             # MODIFY: add Pay tab, wire to DemoContext account data
    ├── Concierge.tsx            # MODIFY: expand requests, add sheet with success state
    └── Settings.tsx             # MODIFY: populate with realistic demo profile data
```

### Pattern 1: DemoContext — Multi-Account State
**What:** A React context provider placed in App.tsx that holds the currently-signed-in demo account's complete data object. All pages read data from `useDemoContext()` hook instead of direct mockData imports.

**When to use:** Required for APP-01 (account-type-based data resolution). This is the architectural spine of Phase 7.

**Example structure:**
```typescript
// src/context/DemoContext.tsx
import { createContext, useContext, useState } from "react";
import { DEMO_ACCOUNTS } from "@/lib/demoAccounts";

interface DemoAccount {
  email: string;
  riskTier: "low" | "medium" | "high" | "critical";
  displayInitials: string;
  portfolioData: PortfolioData;
  cardData: CardData;
  accounts: Account[];
  positions: Position[];
  transactions: Transaction[];
  conciergeRequests: ConciergeRequest[];
  chartData: ChartDataMap;
}

interface DemoContextValue {
  currentAccount: DemoAccount | null;
  signIn: (email: string, password: string) => boolean;
  signInLowRisk: () => void; // Face ID path
  signOut: () => void;
}

export const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const [currentAccount, setCurrentAccount] = useState<DemoAccount | null>(null);

  const signIn = (email: string, password: string): boolean => {
    const account = DEMO_ACCOUNTS[email];
    if (!account || password !== DEMO_PASSWORD) return false;
    setCurrentAccount(account);
    return true;
  };

  const signInLowRisk = () => setCurrentAccount(DEMO_ACCOUNTS["lowrisk@demo.com"]);
  const signOut = () => setCurrentAccount(null);

  return (
    <DemoContext.Provider value={{ currentAccount, signIn, signInLowRisk, signOut }}>
      {children}
    </DemoContext.Provider>
  );
}

export const useDemoContext = () => {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error("useDemoContext must be used within DemoProvider");
  return ctx;
};
```

**App.tsx integration:** Wrap the `<BrowserRouter>` with `<DemoProvider>`.

### Pattern 2: demoAccounts.ts — Data Map Structure
**What:** The canonical data source. A `DEMO_ACCOUNTS` map keyed by email, where each value is a complete `DemoAccount` object. The `positions` array (portfolio holdings) and `accounts` array are identical across all 4 accounts (D-07). Only `cardData`, `transactions`, and risk-derived values differ per account.

**Key insight:** Share the `positions` constant across all 4 account objects — don't duplicate it. Use `Object.freeze()` or just reference the shared constant directly.

```typescript
// src/lib/demoAccounts.ts
export const DEMO_PASSWORD = "Standard2026!";

export const SHARED_POSITIONS: Position[] = [
  { symbol: "VTI",  name: "Vanguard Total Stock Market ETF", value: 187_432.18, shares: 714.2, change: 1.14 },
  { symbol: "VXUS", name: "Vanguard Total International Stock ETF", value: 102_847.55, shares: 1_753.8, change: -0.31 },
  { symbol: "BND",  name: "Vanguard Total Bond Market ETF", value: 89_341.22, shares: 1_141.7, change: 0.08 },
  { symbol: "VNQ",  name: "Vanguard Real Estate ETF", value: 61_209.44, shares: 657.3, change: 0.72 },
  { symbol: "AAPL", name: "Apple Inc.", value: 38_742.11, shares: 196.4, change: 1.83 },
  { symbol: "MSFT", name: "Microsoft Corporation", value: 21_876.33, shares: 53.7, change: 0.54 },
  { symbol: "GOOGL", name: "Alphabet Inc.", value: 11_398.56, shares: 64.2, change: -0.22 },
];
// Total: ~$512,847.39

export const DEMO_ACCOUNTS: Record<string, DemoAccount> = {
  "lowrisk@demo.com": { /* riskTier: "low", creditBalance: ~$51K, ... */ },
  "mediumrisk@demo.com": { /* riskTier: "medium", creditBalance: ~$318K, ... */ },
  "highrisk@demo.com": { /* riskTier: "high", creditBalance: ~$389K, ... */ },
  "criticalrisk@demo.com": { /* riskTier: "critical", creditBalance: ~$440K, ... */ },
};
```

### Pattern 3: CardRender Component
**What:** The visual card component with metal render image slot, PAN reveal state, and freeze state rendering. Isolates all card-face concerns from the Card.tsx page layout.

```typescript
// src/components/CardRender.tsx
// Asset import with fallback — if card-render.png doesn't exist, TS won't error
// Use a conditional import or try/catch approach, or a Vite ?url import

interface CardRenderProps {
  lastFour: string;
  expiryDate: string;
  isFrozen: boolean;
  riskTier: "low" | "medium" | "high" | "critical";
}
```

**Placeholder fallback implementation:** A `<div>` with `aspect-ratio: 1.586 / 1`, Charcoal-to-Midnight gradient, "THE STANDARD" text in sterling-label style, and a chip element (small rounded rect). This renders intentionally if `card-render.png` is absent. When the asset is dropped into `src/assets/card-render.png`, the `<img>` renders instead. Use a state check (`onError` handler on `<img>`) or a Vite static asset existence check.

**Critical account visual treatment:**
```tsx
<div className={`relative ${isCritical ? "opacity-50 grayscale" : ""}`}>
  {/* card render or placeholder */}
</div>
```

### Pattern 4: Transaction Date Generation
**What:** 60-90 days of transactions require real-looking dates. Use `date-fns` (already installed) to generate dates relative to "today".

```typescript
import { subDays, format } from "date-fns";

// Generate a transaction date N days ago
const txDate = (daysAgo: number) => format(subDays(new Date(), daysAgo), "MMM d");
```

Transactions should be spread across 60-90 days. Low Risk: ~20 transactions. Medium Risk: ~35 transactions. High Risk: ~50 transactions. Critical: ~60 transactions (heavy recent concentration).

### Pattern 5: Concierge Sheet (Bottom Sheet with Success State)
**What:** The existing Concierge.tsx uses a manual framer-motion overlay as a bottom sheet. The shadcn `sheet` component is already installed — it provides better accessibility (`aria-modal`, focus trap, ESC dismiss) than the custom overlay. Prefer the shadcn `Sheet` component for the new request flow.

**Success state pattern:** After submit button click, replace form content with success message in same sheet. Do NOT close the sheet immediately. Show:
```
"Your request has been submitted.
A concierge specialist will reach out within 24 hours."
```
with a `Check` icon. Close button or "Done" button dismisses the sheet and adds the new request to session state.

**Session state for new requests:** Use `useState` in the Concierge page component (not context) — new requests exist only in the current session per D-23.

### Pattern 6: Transfer Screen Pay Tab
**What:** Transfer.tsx currently only implements the Transfer flow. Phase 7 adds a Pay tab as a sibling flow. Both share the same step structure (select → amount → confirm → success).

**Implementation approach:** Add a `transferType: "pay" | "transfer"` state toggle at the top of Transfer.tsx. The Pay flow has a simplified "From" selector (card balance) and skips the "To" selector. Share `renderAmountStep`, `renderConfirmStep`, and `renderSuccessStep` between both flows — they render identically. Only `renderSelectStep` differs.

Pay success copy: "Payment submitted. Your balance will update shortly."
Transfer success copy: "Transfer initiated. Funds typically arrive within 1 business day."

### Pattern 7: SignIn Email Form
**What:** Extend existing SignIn.tsx. The "Use passcode instead" button currently at the bottom is replaced by "SIGN IN WITH EMAIL" in sterling-label style. Tapping it reveals an animated email/password form below the Face ID prompt.

**Use react-hook-form + zod** (both installed) for the email form — consistent with the app's declared dependency set.

```typescript
const signInSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// On submit: validate against DEMO_ACCOUNTS map
// If found: call context.signIn(email, password) → navigate("/home")
// If not found: set form error state
```

**Animation:** The email form slides down with framer-motion `AnimatePresence` / `initial={{ height: 0, opacity: 0 }}` pattern. The Face ID prompt remains visible above it.

### Anti-Patterns to Avoid

- **Direct mockData imports in pages after DemoContext is live:** All page components must use `useDemoContext()` after the context is introduced. Leaving any page reading from the global flat exports creates split data sources — demo account switching won't work.
- **Rewards fields left in data:** `rewardsEarned` and `rewardsPoints`/`rewardsValue` must be fully removed from mockData exports AND from all component render logic (Card.tsx currently renders a Rewards section and OverlayGraph.tsx has a "Rewards" label in the Card Info Strip). Missing either leaves orphaned UI.
- **Card placeholder with zero dimensions:** The metal card placeholder div must have an explicit aspect ratio (1.586:1) and minimum height. Without this, the placeholder collapses to zero height until the image loads.
- **Using custom framer-motion overlay for Concierge sheet instead of shadcn Sheet:** The existing overlay in Concierge.tsx works visually but lacks `aria-modal` and focus trapping. Use shadcn `Sheet` with `side="bottom"` for the upgraded version.
- **Non-unique transaction IDs across accounts:** When generating per-account transactions, prefix IDs with the risk tier (`low-t1`, `med-t1`) to avoid React key conflicts if ever rendered together.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Bottom sheet / drawer | Custom framer-motion overlay (existing approach) | shadcn `Sheet` (already installed) | Focus trap, `aria-modal`, ESC dismiss — accessibility requirements for demo device |
| Form validation | Manual string checks | `react-hook-form` + `zod` (both installed) | Error state, touched state, submit handling — all built-in |
| Date arithmetic for transaction history | Manual date math | `date-fns` `subDays` + `format` (installed) | DST safety, locale formatting, correct month rollover |
| Toast notifications for card controls | Custom toast component | `sonner` (installed, Toaster already in App.tsx) | Already wired — `toast("Card frozen. Tap to unfreeze.")` |
| Simulated Apple Pay modal | Custom dialog | shadcn `AlertDialog` (installed, imported in App.tsx context) | Matches existing modal pattern, accessible |
| Type definitions for demo data | Inline types per file | Shared TypeScript interfaces in `demoAccounts.ts` | Single source of truth for `DemoAccount`, `CardData`, etc. |

**Key insight:** This codebase already has the entire component toolkit installed. Every interaction pattern needed (sheet, toast, alert-dialog, switch, select, form) is already a dependency. The task is wiring, not installing.

---

## Common Pitfalls

### Pitfall 1: OverlayGraph Hardcoded to Global cardData / portfolioData
**What goes wrong:** OverlayGraph.tsx imports `chartData`, `portfolioData`, and `cardData` directly from `@/lib/mockData`. After DemoContext is introduced, the OverlayGraph on Home.tsx will still show global (un-switched) data even after the user logs in as a different account.
**Why it happens:** OverlayGraph is a standalone component that fetches its own data — it doesn't receive props.
**How to avoid:** OverlayGraph needs to accept `portfolioData` and `cardData` as props (or read from `useDemoContext()` internally). Since it's used on Home.tsx via `<OverlayGraph showHero />`, the simplest fix is to have it call `useDemoContext()` internally.
**Warning signs:** High Risk account shows same card balance as Low Risk account on Home screen.

### Pitfall 2: Invest.tsx Still Shows Old portfolioData.totalValue
**What goes wrong:** Invest.tsx imports `portfolioData`, `accounts`, `positions`, `chartData` from `@/lib/mockData`. After context migration, these values will be stale for non-Low-Risk accounts.
**Why it happens:** Invest.tsx uses `portfolioData.totalValue` for the hero number AND calculates allocation percentages from it.
**How to avoid:** Migrate Invest.tsx to read from `useDemoContext().currentAccount.portfolioData`. The allocation bar math already uses `position.value / portfolioData.totalValue` — ensure the denominator comes from context.
**Warning signs:** All 4 demo accounts show identical portfolio hero values on the Invest screen (they should — portfolio is shared — but card credit data must still be account-specific).

### Pitfall 3: Card.tsx Rewards Section Must Be Removed, Not Just Hidden
**What goes wrong:** Card.tsx has a full Rewards section (lines 161-175) that renders `rewardsPoints` and `rewardsValue` from `cardData`. If this is only hidden via conditional rendering rather than removed, it may re-appear during Phase 8 refactors.
**Why it happens:** It's easier to `display: none` than to restructure the section order.
**How to avoid:** Delete the Rewards `<motion.div>` block entirely. Replace with Portfolio Performance section (day change + collateral coverage ratio). Also remove the "Rewards" label from OverlayGraph.tsx Card Info Strip (line 211).
**Warning signs:** `rewardsPoints` or `rewardsEarned` appear anywhere in rendered HTML via React DevTools.

### Pitfall 4: Metal Card Image Import Fails TypeScript Build
**What goes wrong:** `import cardRender from '@/assets/card-render.png'` will cause a TypeScript error if `card-render.png` doesn't exist in `src/assets/`. The build will fail.
**Why it happens:** TypeScript with Vite's asset imports requires the file to exist at compile time.
**How to avoid:** Use a conditional approach — declare the import inside a `try` or use a Vite `?url` import with a fallback. Simplest safe pattern:
```typescript
// Create src/assets/card-render.placeholder.ts
// Export: export const CARD_RENDER_AVAILABLE = false;
// CardRender.tsx reads this flag to decide whether to show img or placeholder div.
```
Or: create a 1x1 transparent PNG as `card-render.png` as a placeholder until the real asset arrives. No code changes needed when the real asset drops in.
**Warning signs:** Build fails with "Cannot find module '@/assets/card-render.png'".

### Pitfall 5: DemoContext Not Wrapping BrowserRouter
**What goes wrong:** If `DemoProvider` is placed inside `BrowserRouter` rather than outside it, `useNavigate()` calls inside `signIn` / `signInLowRisk` will work, but route-level protected rendering patterns may not.
**Why it happens:** App.tsx currently has `<BrowserRouter>` as the outermost router. Wrapping order matters.
**How to avoid:** Place `<DemoProvider>` outside `<BrowserRouter>` in App.tsx. Navigate imperatively inside page components via `useNavigate()` after calling `signIn()`.

### Pitfall 6: Sonner Toast Requires `<Toaster />` Already in Tree
**What goes wrong:** `toast()` calls in Card.tsx won't render if Sonner's `<Toaster />` isn't in the component tree.
**Why it happens:** Easy to forget — the Sonner Toaster is in App.tsx already, but if Card.tsx is tested in isolation, toasts won't show.
**How to avoid:** Already handled — App.tsx includes `<Sonner />` (aliased as `<Toaster as Sonner>`). No action needed; just document for implementer awareness.

### Pitfall 7: Transfer Screen Missing Pay Tab State in URL / Navigation
**What goes wrong:** If a user navigates to `/transfer` from the "Pay" quick action on Home.tsx, they expect to land on the Pay tab, not the Transfer tab.
**Why it happens:** The current `navigate("/transfer")` calls on Home.tsx's quick actions don't pass any context.
**How to avoid:** Use React Router state: `navigate("/transfer", { state: { defaultTab: "pay" } })`. Transfer.tsx reads `useLocation().state?.defaultTab` to initialize the `transferType` state. The "Transfer" quick action on Home.tsx keeps passing no state (defaults to "transfer").

---

## Code Examples

Verified patterns from existing codebase:

### Existing framer-motion stagger pattern (all pages)
```typescript
// Source: inspected Card.tsx, Home.tsx, Concierge.tsx, etc.
const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.06 } }
};
const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4 } }
};
// Usage: <motion.div variants={containerVariants} initial="hidden" animate="visible">
//          <motion.div variants={itemVariants}>...</motion.div>
```

### Sonner toast pattern (Card.tsx — to add)
```typescript
// Source: sonner 1.7.4 installed; Toaster already in App.tsx
import { toast } from "sonner";
// Usage in card freeze toggle:
toast(cardFrozen ? "Card unfrozen. Your card is active." : "Card frozen. Tap to unfreeze.");
```

### shadcn Sheet for Concierge bottom sheet
```tsx
// Source: sheet.tsx already in src/components/ui/
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
// Usage:
<Sheet>
  <SheetTrigger asChild>
    <button className="w-full sterling-button-primary">NEW REQUEST</button>
  </SheetTrigger>
  <SheetContent side="bottom" className="rounded-t-lg pb-10">
    {/* form or success state */}
  </SheetContent>
</Sheet>
```

### AlertDialog for Apple Pay simulation
```tsx
// Source: alert-dialog.tsx already in src/components/ui/
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
<AlertDialog open={showApplePayDialog} onOpenChange={setShowApplePayDialog}>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Added to Apple Wallet</AlertDialogTitle>
      <AlertDialogDescription>Your Standard Card has been added.</AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogAction>Done</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

### react-hook-form + zod for email sign-in form
```typescript
// Source: react-hook-form 7.61.1, @hookform/resolvers 3.10.0, zod 3.25.76 installed
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

const schema = z.object({
  email: z.string().email("Please enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

const { register, handleSubmit, setError, formState: { errors } } = useForm({
  resolver: zodResolver(schema),
});
```

### date-fns transaction date generation
```typescript
// Source: date-fns 3.6.0 installed
import { subDays, format } from "date-fns";
const txDate = (daysAgo: number) => format(subDays(new Date(), daysAgo), "MMM d");
// Usage: txDate(3) → "Mar 28" (relative to today, 2026-03-31)
```

### Critical account visual state (CSS)
```tsx
// Source: 07-UI-SPEC.md, inspected Card.tsx
// Card render freeze state:
<div className={riskTier === "critical" ? "opacity-50 grayscale" : ""}>
  {/* CardRender */}
</div>
// Card controls disabled state:
<div className={riskTier === "critical" ? "opacity-40 pointer-events-none" : ""}>
  {/* card controls */}
</div>
// Risk banner background:
<div style={{ background: "hsl(var(--negative) / 0.15)" }} className="text-negative rounded p-4">
  Your collateral transfer has been initiated. Credit line paused.
</div>
```

---

## State of the Art

| Old Pattern (Current) | New Pattern (Phase 7) | Impact |
|----------------------|----------------------|--------|
| Flat global exports from mockData.ts read directly in each page | DemoContext with per-account data, all pages via `useDemoContext()` | Enables 4-account demo switching without any page-level changes after context is wired |
| Static mock data with ~7 transactions | 4 × 20-60 per-account transaction arrays with 60-90 day date spread | Demo narrative quality — each account "tells a story" |
| Gradient div as card visual | CardRender component with image slot + placeholder + PAN reveal + freeze state | Production-quality card hero |
| Rewards section on Card screen | Portfolio Performance section (day change + collateral coverage) | Product differentiator visible at the most-viewed screen |
| "Use passcode instead" dead button on SignIn | Email/password form with DEMO_ACCOUNTS validation | Allows presenter to switch between 4 demo accounts |
| Custom framer-motion bottom sheet in Concierge | shadcn Sheet with focus trap | Accessibility + demo reliability on real device |
| Manual framer-motion overlay | shadcn Sheet | Keyboard/ESC dismiss, proper ARIA |

**Deprecated patterns to remove:**
- `rewardsEarned` field on transaction objects: remove from all 4 account data arrays and from Card.tsx render logic.
- `rewardsPoints` / `rewardsValue` on cardData: remove from all account cardData objects and from Card.tsx Rewards section and OverlayGraph.tsx Card Info Strip.
- "Use passcode instead" button in SignIn.tsx: replace with "SIGN IN WITH EMAIL" link per D-05.
- "JD" hardcoded initials in Home.tsx header (line 59) and Settings.tsx profile card (line 69): replace with `currentAccount.displayInitials` from DemoContext.
- "James Davidson" hardcoded name in Settings.tsx (line 70): replace with named constant from account data.
- Direct `import { cardData, portfolioData, ... } from "@/lib/mockData"` in all page files: replace with `useDemoContext()` reads.

---

## Open Questions

1. **Card render image asset timing**
   - What we know: D-16 specifies the asset will be "provided externally after being produced via Kling/Gemini." No ETA given.
   - What's unclear: Whether the placeholder will be in place for the actual investor demo or the asset will arrive before then.
   - Recommendation: Implement the placeholder as a first-class fallback (styled div, not a broken image). The implementer should create a 1x1 transparent PNG named `card-render.png` in `src/assets/` so the import resolves at build time — the placeholder div shows when the actual render isn't available.

2. **DemoContext: localStorage persistence between page refreshes**
   - What we know: The context is React state — it resets on browser refresh. Not explicitly addressed in CONTEXT.md.
   - What's unclear: Whether the demo device needs persistence across refreshes or if this is acceptable.
   - Recommendation: For a live investor demo, the presenter will navigate the app — they won't refresh the browser. No localStorage persistence needed. Keep the context as pure React state (simpler, no stale-state bugs).

3. **OverlayGraph chartData per account**
   - What we know: D-07 says portfolio holdings are shared across all accounts. But chart data shows portfolio + credit line over time — and credit balance differs per account.
   - What's unclear: Whether each account needs its own `chartData` time series (portfolio line is identical, but credit line is different per account's outstanding balance).
   - Recommendation: Generate chartData per account inside `demoAccounts.ts`, passing the account's `cardData.balance` as the `creditBase` parameter to the existing `generateChartData` function. The portfolio line will be identical across all 4 accounts; the credit overlay will differ.

---

## Environment Availability

Step 2.6: This phase is a pure frontend code change within an existing Vite React app. All dependencies are already in `node_modules`. No external services, CLIs, databases, or runtimes beyond Node.js/npm are required.

| Dependency | Required By | Available | Notes |
|------------|------------|-----------|-------|
| Node.js + npm | Build + dev server | Assumed available | Existing project is already developed |
| All npm packages | All features | Installed | `package.json` confirms all required packages present |
| `src/assets/card-render.png` | CardRender component | NOT YET AVAILABLE | External asset — placeholder fallback required in code |

**Missing dependency with fallback:**
- `card-render.png`: Code must build and run without this asset. Use placeholder div pattern or a 1x1 transparent PNG stub.

---

## Validation Architecture

`workflow.nyquist_validation` is `true` in `.planning/config.json` — this section is required.

### Test Framework

| Property | Value |
|----------|-------|
| Framework | None detected — no `vitest.config.*`, `jest.config.*`, `pytest.ini`, or test directories found in `sterling-portfolio` |
| Config file | None — Wave 0 must add |
| Quick run command | `npm run test` (after Wave 0 setup) |
| Full suite command | `npm run test` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| APP-01 | Demo accounts resolve to correct risk tier data | unit | `vitest src/context/DemoContext.test.tsx` | Wave 0 |
| APP-01 | Invalid credentials return false from signIn() | unit | `vitest src/context/DemoContext.test.tsx` | Wave 0 |
| APP-02 | All 4 demo account objects have correct debt ratio vs portfolio | unit | `vitest src/lib/demoAccounts.test.ts` | Wave 0 |
| APP-02 | Transaction arrays have correct length (20-60 per account) | unit | `vitest src/lib/demoAccounts.test.ts` | Wave 0 |
| APP-05 | CardRender renders placeholder when no image asset | unit | `vitest src/components/CardRender.test.tsx` | Wave 0 |
| APP-05 | Critical account renders greyed/disabled state | unit | `vitest src/components/CardRender.test.tsx` | Wave 0 |
| APP-07 | Transfer screen renders Pay and Transfer tabs | unit | `vitest src/pages/Transfer.test.tsx` | Wave 0 |
| APP-07 | Concierge new request flow reaches success state | unit | `vitest src/pages/Concierge.test.tsx` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npm run test -- --run` (fast, no watch)
- **Per wave merge:** `npm run test -- --run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `vitest` and `@testing-library/react` not installed — must be added
- [ ] `src/context/DemoContext.test.tsx` — covers APP-01
- [ ] `src/lib/demoAccounts.test.ts` — covers APP-02
- [ ] `src/components/CardRender.test.tsx` — covers APP-05
- [ ] `src/pages/Transfer.test.tsx` — covers APP-07 (Transfer)
- [ ] `src/pages/Concierge.test.tsx` — covers APP-07 (Concierge)
- [ ] `vitest.config.ts` or `vite.config.ts` test configuration

**Wave 0 install command:**
```bash
npm install -D vitest @testing-library/react @testing-library/user-event jsdom @vitejs/plugin-react
```

---

## Existing Code Gaps (What Must Change)

Direct inspection of the codebase revealed the following specific items that block the phase requirements. The planner must generate tasks for each:

### mockData.ts — specific removals and additions required
| Item | Current State | Required Change |
|------|--------------|-----------------|
| `cardData.rewardsPoints` | exists | Remove |
| `cardData.rewardsValue` | exists | Remove |
| `transactions[*].rewardsEarned` | exists on t1, t2, t4, t5 | Remove from all transaction objects |
| `cardData.balance` | $4,820.17 | Replace with per-account values |
| `portfolioData.totalValue` | $128,450.62 | Replace with $512,847.39 |
| `portfolioData.borrowingPower` | $32,112.65 | Replace with ~$128K (Low Risk) |
| `positions` | 5 entries, total ~$128K | Replace with 7 entries, total ~$512K |
| `transactions` | 7 entries, Jan dates | Replace with 4 per-account arrays, 60-90 day range |
| `accounts[3]` (Joint) | present | Remove — D-10 specifies 3 accounts only |
| `accounts[4]` (Trust) | present | Remove — D-10 specifies 3 accounts only |
| `chartData` | keyed to old $128K values | Regenerate keyed to $512K values per account |

### Card.tsx — specific sections to replace
| Section | Lines | Action |
|---------|-------|--------|
| Rewards section | 161-175 | Delete entire `<motion.div>` block, replace with Portfolio Performance |
| Card controls | 178-232 | Keep Freeze; add Apple Pay (AlertDialog), Add View Details (PAN reveal), Add Spending Limits; remove Dispute/Replace |
| Card visual div | 62-96 | Replace with `<CardRender>` component |
| Data source | `import { cardData, transactions }` | Replace with `useDemoContext()` |

### OverlayGraph.tsx — specific items to remove
| Item | Line | Action |
|------|------|--------|
| "Rewards" label in Card Info Strip | ~211 | Replace with "Day Change" and "Coverage" metrics |
| `cardData.rewardsPoints` render | ~212 | Remove |
| Direct `cardData` import | line 3 | Replace with context read or prop |

### Home.tsx — specific items to change
| Item | Line | Action |
|------|------|--------|
| `"JD"` hardcoded initials in avatar | 59 | Replace with `currentAccount.displayInitials` |
| Direct `transactions` import | line 7 | Replace with `useDemoContext()` |

### SignIn.tsx — specific items to change
| Item | Line | Action |
|------|------|--------|
| "Use passcode instead" button | 73-75 | Replace with "SIGN IN WITH EMAIL" link |
| `navigate("/home")` in handleBiometric | 9 | Add `context.signInLowRisk()` before navigate |
| No email form | absent | Add EmailSignInForm (animated, slides down) |

### Settings.tsx — specific items to change
| Item | Line | Action |
|------|------|--------|
| `"JD"` hardcoded initials | 69 | Replace with `currentAccount.displayInitials` |
| `"James Davidson"` hardcoded name | 70 | Replace with `currentAccount.displayName` |
| `"Member since 2023"` hardcoded | 71 | Replace with demo persona data |
| Settings sections all navigate to dead routes | 84-103 | Add inline expanded sections for Profile (with real data) and Notifications/Security with toggle switches |
| Sign Out button | 106-113 | Wire to `context.signOut()` then `navigate("/")` |

---

## Project Constraints (from CLAUDE.md)

No `CLAUDE.md` found in the project root — no project-level directives to enforce. Follow the UI-SPEC constraints documented above as the governing design contract.

---

## Sources

### Primary (HIGH confidence)
- Direct inspection: `sterling-portfolio/src/lib/mockData.ts` — confirmed current data structure, values, and rewards fields
- Direct inspection: `sterling-portfolio/src/App.tsx` — confirmed routing structure and provider setup
- Direct inspection: `sterling-portfolio/src/pages/*.tsx` — all 7 pages inspected, gaps documented
- Direct inspection: `sterling-portfolio/src/components/OverlayGraph.tsx` — confirmed rewards label and direct data imports
- Direct inspection: `sterling-portfolio/src/index.css` — confirmed all sterling CSS classes and CSS custom properties
- Direct inspection: `sterling-portfolio/package.json` — confirmed all installed dependencies and versions
- Direct inspection: `07-CONTEXT.md` — all locked decisions
- Direct inspection: `07-UI-SPEC.md` — visual and interaction contracts

### Secondary (MEDIUM confidence)
- shadcn Sheet documentation pattern — `sheet.tsx` component confirmed installed in `src/components/ui/`
- sonner toast API — `toast()` function, `<Toaster />` already in App.tsx
- framer-motion AnimatePresence pattern — established in codebase across all pages

### Tertiary (LOW confidence)
- None — all findings derived from direct codebase inspection

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all packages verified in package.json
- Architecture (DemoContext): HIGH — pattern derived from React Context docs and existing codebase structure
- Data structure gaps: HIGH — derived from direct code inspection, specific line numbers provided
- Pitfalls: HIGH — derived from direct code reading of the exact files that must change
- Test framework: MEDIUM — vitest assumed compatible with existing Vite 5 config (standard pattern)

**Research date:** 2026-03-31
**Valid until:** 2026-06-30 (stable stack — no fast-moving dependencies)
