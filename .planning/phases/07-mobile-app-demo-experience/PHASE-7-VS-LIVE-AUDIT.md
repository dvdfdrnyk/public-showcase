# Phase 7 (Mobile Demo) — Plan vs. Live App Audit

**Audited:** 2026-05-18
**App path:** `4. Code/standard-app/standard-card/` (renamed from `sterling-portfolio` per the Phase 7 plans)
**Plans drafted:** 2026-03-31 (~7 weeks before this audit)
**Plan files:** `07-01..07-04-PLAN.md` (all four `[ ]` unchecked in ROADMAP)

---

## TL;DR

Phase 7 is **~60% built ahead of its formal plan** — but along a partially divergent track. The Phase 4-A polish track and CMO scope changes outpaced the 2026-03-31 plans. The visual scaffolding (card render, animations, dark mode, brand audit, icon system, Plaid mockup) is **shipped at investor-demo quality**. The four-demo-accounts-keyed-by-email model that Phase 7's data architecture rests on is **not built** — the app currently has a single hardcoded user (David Fedornyak) and a CSV-version data toggle rather than a per-tier account selector.

The plans need a re-discuss before formal execution: paths are stale (sterling→standard-card rename), Concierge is now out of scope (commented out per CMO), and the v1/v2 DataSourceContext competes with the planned DemoContext.

---

## Snapshot: what's actually in the app

```
src/
├── App.tsx                       49 lines  • DataSourceProvider + LinkedAccountsProvider wired
├── pages/
│   ├── SignIn.tsx               181 lines  • Face ID tap only (no email/password form)
│   ├── Dashboard.tsx            223 lines  • OverlayGraph + ActivityFeed + greeting band
│   ├── Card.tsx                 613 lines  • flippable render + PAN reveal + freeze toggle
│   ├── Invest.tsx               390 lines  • positions list + allocations + chart
│   ├── Transfer.tsx             429 lines  • 4-step select→amount→confirm→success
│   ├── Settings.tsx             229 lines  • profile, sections, v1/v2 toggle, fees
│   └── Concierge.tsx            225 lines  ⚠ ROUTE COMMENTED OUT in App.tsx ("not in product model per CMO")
├── lib/
│   ├── DataSourceContext.tsx     v1/v2 CSV-toggle (localStorage persisted)
│   ├── LinkedAccountsContext.tsx Brokerage A/B/C link state (no persistence)
│   ├── mockData.ts              524 lines  • CSV-driven holdings + cardData + transactions
│   ├── userProfile.ts             9 lines  • single user: "David Fedornyak" / "DF"
│   ├── usePortfolioData.ts      366 lines  • reactive LTV / balances by linkedIds
│   ├── portfolioHistory.ts      233 lines  • CSV parser + dailySeries
│   ├── portfolio-history.csv               • v1 dataset (~$128k, 502 days)
│   └── portfolio-history-v2.csv            • v2 sim-engine dataset (~$533k, 40 days, with credit/VaR)
└── components/
    ├── ui/  (52 shadcn components + MobileFrame + StatusBar + TabBar + StandardListItem + StandardActivityList)
    ├── ActivityFeed, OverlayGraph, CreditUtilizationBar, PlaidModal, ScrollNumber,
        TransactionRow, Wordmark, FaceID, CardGlyph, NavLink, TabIcons, ScrollToTop,
        Search, Standalone, Shield, LogOut, ArrowRightLeft
```

---

## Phase 7 Success Criteria — line-by-line

| #   | Criterion                                                                                                                                            | Status                  | Evidence                                                                                                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Demo account user sees a pre-seeded portfolio with realistic holdings, simulated card with balance, credible spend history                           | ⚠ **Partial — single account, not four** | Holdings ARE pre-seeded (`portfolioHistory.ts` + CSVs); card balance + statement + APR + due date all populated in `cardData`; 6 sample transactions in `mockData.ts` lines 133-140. BUT: only ONE user (David Fedornyak), no risk-tier variants. |
| 2   | Card screen shows sandboxed card experience (no issuing bank or card processor) that looks production-ready                                          | ✅ **Built**            | `Card.tsx`: flippable card with engraved render `/card/standard-card-engraved-web.webp`; full PAN `4929 4321 5678 8842` + CVV `742` + expiry on back; freeze/reveal/replace action pills (lines 363-365); 613 lines of polish.        |
| 3   | Transfer, Concierge, Settings render polished mock data (no empty states / spinners)                                                                 | ⚠ **Transfer ✓ / Settings ✓ / Concierge route disabled** | Transfer.tsx 4-step flow built; Settings has profile card + 5 sections + v1/v2 toggle + fees block. Concierge.tsx file exists (225 lines) but `App.tsx:36` comment "Concierge hidden — not in product model per CMO. Import preserved for future reuse." |
| 4   | App resolves data source based on account type — demo accounts pull pre-seeded data, not live API                                                    | ❌ **Not built**        | No `DemoContext` / `useDemoContext` / `DEMO_ACCOUNTS` map exists (grepped → no files match). Data resolution is via `DataSourceContext` (v1/v2 CSV) + `LinkedAccountsContext` (linked brokerages). Phase 8 would need to replace these, not extend them. |

---

## Per-plan breakdown

### 07-01-PLAN — Demo data architecture (vitest + demoAccounts + DemoContext + App.tsx wiring)

| Plan item                                                                          | Status         | Notes                                                                                                                                                       |
| ---------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install vitest + create `vitest.config.ts`                                         | ❌ Not done    | `package.json` shows no vitest/jest deps; scripts only have dev/build/lint/preview. No test framework set up.                                               |
| `src/lib/demoAccounts.ts` with 4-account map + DEMO_PASSWORD + SHARED_POSITIONS    | ❌ Not done    | File does not exist.                                                                                                                                        |
| `src/context/DemoContext.tsx` (DemoProvider + useDemoContext)                       | ❌ Not done    | File does not exist. App has `DataSourceContext` (v1/v2 CSV toggle) + `LinkedAccountsContext` (Brokerage A/B/C link state) instead — neither is per-tier.   |
| Strip `rewardsEarned` / `rewardsPoints` / `rewardsValue` from mock data            | ❌ Diverged    | Rewards logic still active (`CASHBACK_RATE = 0.015`, `getRewardsRate`, `rewardsEarned` field) — but RATE flipped to MVP 1.5% per 2026-05-01 business model. Phase 7 plan said "remove entirely" but project decided to keep at the new MVP rate. |
| Wire `DemoProvider` in `App.tsx` outside `BrowserRouter`                            | ❌ Not done    | App.tsx wraps `DataSourceProvider` + `LinkedAccountsProvider` (lines 24-25). DemoProvider not present.                                                       |
| 1x1 placeholder `card-render.png`                                                   | ✅ **Better — real asset shipped** | `/public/card/standard-card-engraved-web.webp` is the actual engraved metal card render (loaded in Card.tsx line 227). No placeholder needed.              |
| Test stubs for APP-01 + APP-02                                                      | ❌ Not done    | No test files exist (`*.test.tsx` grep → 0 matches).                                                                                                        |

**Verdict:** 0/7 plan items done as written; 1 item exceeded by reality (real card asset); plan path is stale (`sterling-portfolio` → `standard-card` rename).

### 07-02-PLAN — SignIn email/password + Card screen rebuild

| Plan item                                                                          | Status         | Notes                                                                                                                                                            |
| ---------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SignIn email/password form below Face ID                                            | ❌ Not done    | `SignIn.tsx` has Face ID tap only; no email/password input, no "Sign in with email" link, no demo credential validation. Face ID tap → `/dashboard`.             |
| Face ID = Low Risk demo entry point                                                 | ⚠ N/A         | Face ID enters single demo (David Fedornyak / linked Brokerage A). No risk-tier routing.                                                                          |
| Card render with engraved metal asset                                               | ✅ **Done**    | Card.tsx line 227 loads webp render. Looks investor-demo ready.                                                                                                   |
| PAN/CVV/expiry reveal via tap                                                       | ✅ **Done**    | Card flip animation (rotateY 180°); back-side shows full PAN + cardholder + expires + CVV. Lines 252-330.                                                         |
| MVP card controls: Lock/Freeze, View details, Apple/Google Pay, Set limits          | ⚠ **Partial** | `setCardFrozen` state + "Freeze Card / Unfreeze Card" action pill exists (line 364). "Reveal Details" + "Replace Card" pills exist (363, 365). Apple Pay add / set limits / Google Pay NOT visible in the 200-line slice read; need full audit. |
| Card-screen metrics: balance, statement, available, limit, utilization, due date, autopay | ✅ **Done** | All present in `cardData` (mockData.ts lines 181-204) and rendered in Card.tsx.                                                                              |
| Portfolio performance section (replaces rewards)                                    | ⚠ Diverged    | Rewards display kept at MVP 1.5% rate (not removed). Portfolio performance shown via CreditUtilizationBar + LTV-derived limits in usePortfolioData hook.         |
| Critical/Liquidation Card screen with frozen visual + banner                        | ❌ Not done    | Frozen state toggle exists (line 42) but no risk-tier-driven frozen visual; no "Your collateral transfer has been initiated" banner.                              |
| RiskBanner component                                                                | ❌ Not done    | No `RiskBanner.tsx` in components/.                                                                                                                              |

**Verdict:** Card screen visual + flip + PAN reveal + freeze toggle + metrics ≈ shipped. Critical-tier frozen state + banner + portfolio-performance-replaces-rewards = not shipped. Plan's "SignIn email/password" entire chunk not done.

### 07-03-PLAN — Home + Invest + OverlayGraph DemoContext migration

| Plan item                                                                          | Status         | Notes                                                                                                                                                            |
| ---------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home (Dashboard) reads from current demo account                                    | ⚠ N/A         | Dashboard.tsx reads from `useLinkedAccounts()` + `usePortfolioData(linkedIds)` — reactive to linked brokerages, not to demo-account selection.                    |
| Invest reads from DemoContext                                                       | ⚠ N/A         | Same architecture; CSV-driven via DataSourceContext + linked-accounts.                                                                                            |
| OverlayGraph migrated to DemoContext                                                | ⚠ N/A         | OverlayGraph component exists and works — driven by `chartData` derived from `priceHistory` CSV, not demo accounts.                                              |
| Quick action navigation wiring                                                      | ✅ **Done**    | Dashboard.tsx imports Lock/Wallet + ArrowRightLeft; quick-action buttons present.                                                                                |

**Verdict:** UI surface complete; data-source architecture diverged from plan (DataSourceContext/LinkedAccountsContext replace DemoContext).

### 07-04-PLAN — Transfer Pay/Transfer tabs + Concierge + Settings

| Plan item                                                                          | Status         | Notes                                                                                                                                                            |
| ---------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transfer screen with distinct Pay vs Transfer tabs                                  | ⚠ **Partial** | Transfer.tsx has `transferType: "pay" \| "transfer"` defined but `setTransferType` is hardcoded to `"transfer"` (line 48). Tab UI not implemented; Pay flow not exposed. |
| 4-step Transfer flow (select → amount → confirm → success)                          | ✅ **Done**    | Transfer.tsx lines 45-47: `step` state machine works end-to-end.                                                                                                  |
| Concierge expanded requests + interactive sheet + new-request submission            | ❌ **Removed** | Route commented out in App.tsx ("not in product model per CMO"). 225-line Concierge.tsx exists but unreachable.                                                  |
| Settings full population (profile editable, notifications, security, linked accounts) | ⚠ **Partial** | Settings.tsx has profile card (display only, not editable), 5 sections (Account/Security/Documents/Support), Card Account fees block, sign-out, version footer. Editable profile + Face ID toggle + linked-accounts list = not visible. The v1/v2 data-source dev toggle IS present (not in Phase 7 plan).      |

**Verdict:** Transfer = 70% (4-step works; tab/Pay flow missing). Concierge = scope-removed by CMO. Settings = 60% (sections present, edit affordances absent).

---

## What's built that the plans don't mention

These exist in the app but were not in Phase 7's 2026-03-31 plans:

1. **`DataSourceContext` (v1/v2 CSV toggle)** — `localStorage`-persisted toggle between Yahoo daily (v1, $128k) and SBLOC sim engine (v2, $533k with per-row Credit_Limit_Smoothed + VaR). Exposed in Settings as a "Developer" section. Wired into `usePortfolioData` to switch every linked-portfolio number across the app.
2. **`LinkedAccountsContext` (Plaid mockup state)** — `linkedIds` defaults to `["1"]` so app opens with only Brokerage A linked; Plaid modal links B + C via simulated flow. Drives reactive credit limit, totals, positions, chart across Dashboard/Card/Invest/OverlayGraph.
3. **`usePortfolioData(linkedIds)` reactive hook** — 366 lines; computes LTV-weighted credit limit across linked brokerages, day-change deltas, per-account balances, time-frame % changes. Hot-reloads on link/unlink.
4. **`portfolioHistory.ts` + `portfolio-history.csv` + `portfolio-history-v2.csv`** — CSV-driven holdings × close-price daily series; replaces the static `chartData` Phase 7 assumed.
5. **`limitHistory` activity feed entries** — Card screen activity feed mixes transactions with limit-change events (direction up/down/initial); not in 07-02 spec.
6. **MVP cashback rate flipped to 1.5%** — Phase 7 plan said "remove rewards entirely"; project landed on "keep at MVP 1.5% rate per 2026-05-01 business model decision." `CASHBACK_RATE = 0.015` in mockData.ts line 111.
7. **Phase 4-A brand audit + icon system finalization (2026-05-04)** — every glyph either sanctioned standalone component or direct lucide-react import; icon-system scaffolding torn down. 7 surfaces audited.
8. **Engraved metal card render (`standard-card-engraved-web.webp`)** — real asset present at `/public/card/`, not placeholder.

---

## What's missing that Phase 7 promised

Core deltas vs. the plans:

1. **Test framework** — no vitest / @testing-library. Plan 07-01 specified full test infrastructure setup. 0 test files in app.
2. **4 demo accounts (`lowrisk@`, `mediumrisk@`, `highrisk@`, `criticalrisk@`)** — the credential-keyed risk-tier model. App has 1 user (David Fedornyak).
3. **DemoContext / useDemoContext hook** — the data-routing context Phase 7 named as the foundation. App uses DataSourceContext + LinkedAccountsContext instead.
4. **Email/password sign-in form** — SignIn.tsx is Face-ID-only.
5. **Critical/Liquidation card screen** — frozen visual state + collateral-transfer banner + dimmed controls. The freeze STATE exists; the risk-tier-driven freeze UX doesn't.
6. **RiskBanner component** — not present.
7. **Pay-vs-Transfer tabs in Transfer screen** — `transferType` typed but not exposed in UI.
8. **Concierge screen** — file exists but **deliberately removed from product per CMO**. This is a scope reversal, not a gap; Phase 7 plans should drop it.
9. **Editable profile in Settings** — read-only display only.
10. **Notification preferences detail / Face ID toggle / linked accounts list in Settings** — section rows exist but tap → no detail screen.
11. **PATCH /demo/risk-tier as in-app affordance** — explicitly deferred per CONTEXT.md (per-account model replaces it). Plan honored.

---

## Why the plans are stale (and the recommendation)

Three structural reasons:

1. **Path rename** — every file path in 07-01..07-04 PLAN.md references `sterling-portfolio/`. Actual path is `standard-card/`. Mechanical fix, but blocks `/gsd:execute-phase 7` until plans are refreshed.
2. **Scope reversal on Concierge** — CMO removed it from the product model. Plan 07-04's Concierge work is dead code.
3. **Data architecture diverged** — Phase 7 assumed `DemoContext` keyed by account email. Reality built `DataSourceContext` (v1/v2 CSV) + `LinkedAccountsContext` (Brokerage A/B/C). The 4-accounts model would need to either:
   - **(A)** layer on top: add `DemoContext` that selects an account, which selects which CSV + which user — bigger refactor than the plans assumed
   - **(B)** drop the 4-accounts model entirely: ship a single-account demo and use the v1/v2 toggle + linked-accounts toggle as the per-state controls — closer to current reality, requires `/gsd:discuss-phase 7` rerun

**Recommendation:** before formal Phase 7 execution, run `/gsd:discuss-phase 7` to lock:
- Whether the 4-accounts-keyed-by-email model is still the demo strategy, or whether the v1/v2 + linked-accounts toggle pair is the new pivot
- That Concierge is dropped (formalize the CMO decision in 07-CONTEXT.md)
- Whether Phase 4-A polish work counts toward Phase 7's success criteria #2/3 (very likely yes)
- Path rename across all plan paths

Then `/gsd:plan-phase 7` rerun to produce executable plans against `standard-card/` reality. Realistic remaining work after re-planning: **~30-40% of the original 4 plans** (mostly demo data wiring + sign-in form + RiskBanner + Critical-tier freeze UX + tests).

---

## Polish track running in parallel (Phase 4-A)

Active todo list at `.planning/todos/pending/2026-04-29-phase4a-polish.md` covers:
- Card visual content alignment
- Action pills refactor
- Numeric tier sweep
- OverlayGraph contrast / crosshair lag
- ScrollNumber finalization animations + Dashboard application
- Port-delta sign animation
- Transfer remaining sub-items (From/To selector, Confirm row rhythm, Success vertical centering)
- Visual-review checklist

These items are **de-facto Phase 7 work** even though they're tracked separately. Either fold them into the Phase 7 re-plan or close them out before re-discussing Phase 7.

---

*Audit timestamp: 2026-05-18. Re-audit after `/gsd:discuss-phase 7` rerun or any major standard-card commit landing.*
