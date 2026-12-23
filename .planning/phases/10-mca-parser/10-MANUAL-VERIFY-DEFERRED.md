---
status: open — accumulating deferred human-verify items for the batched Phase-10 global manual-verify sweep
phase: 10-mca-parser
purpose: Deferred manual/human-verify checkpoints, batched into one global sweep at end of buildout (founder directive 2026-06-12)
created: 2026-06-12
---

# Phase 10 — Deferred Manual Verification Sweep

Per founder directive (2026-06-12), blocking human-verify checkpoints in Phase 10
are deferred from their in-wave pause to a single global sweep performed at the end
of the buildout. This mirrors the Phase-8 pattern (`08-MANUAL-VERIFY-DEFERRED.md`):
plans still complete on their automated evidence; only the human eyeball / visual
sign-off is deferred and tracked here.

Each item notes the automated evidence already captured, so the global sweep is a
confirmation pass — not a from-scratch check. These items are **DEFERRED, NOT
failed**.

## Items

### 10-15 Task 4 — pixel-fidelity visual sweep of all 10 screens vs the v1 mockup (blocking human-verify) — ⏸ DEFERRED (not failed)

- **Plan / task:** 10-15, Task 4 (`checkpoint:human-verify`, gate=blocking). Visual fidelity sweep — the pixel-faithful VISUAL match to the v1 mockup (D-01). This is the one acceptance dimension that cannot be asserted programmatically (10-VALIDATION manual-only), hence the checkpoint.
- **Status:** DEFERRED (not failed) to the batched global manual-verify sweep, by founder choice 2026-06-12. 10-15 is complete on automated evidence; only the human pixel-fidelity eyeball is deferred.
- **Automated evidence (already green):**
  - `pnpm build` clean (all 10 screens + login + the seed/live data-source switch compile).
  - `vitest` 26 passed (7 of them in `src/screens/screens.test.tsx` asserting the seed-mode render of the deal-detail screens, the explanation layer, the locked dup-guard row, and the offer-comparison).
  - `node scripts/check-ui-copy.mjs` (UI-copy lint) and `node scripts/check-tokens.mjs` (token lint) both pass — req-14 design-system compliance enforced (the 10-12 lints).
  - Root `pnpm-lock.yaml` blob `054afc8` unchanged (no workspace-importer clobber; CLAUDE.md pnpm-only honored).
- **Why deferred:** the pixel-faithful visual match, the dark institutional register, the status-chip styling, table right-alignment, and the Playfair-titles/Inter-elsewhere typography are visual and manual-only per 10-VALIDATION; batched into the Phase-10 global sweep per founder directive (2026-06-12). Requires running the FE in seed mode + rendering the 7.5 MB v1 mockup HTML side by side.
- **Manual sweep action (blocking for the demo done-state) — copied from the plan's Task-4 how-to-verify:**
  1. Run the FE in seed mode: `cd "underwriting-system/code/frontend" && pnpm dev`.
  2. Open the v1 mockup `frontend/reference/standard-underwriting-system-v1.html` in a browser (RENDER it — do not read the source).
  3. Walk all 10 screens side by side (Dashboard, Deals, New deal, Processing, Merchant profile, Matches, Review/send, Lenders, Tracking, Settings). Confirm layout, spacing, the dark institutional register, the status-chip styling, the table right-alignment, Playfair titles/figures + Inter elsewhere — match the mockup pixel-faithfully (D-01).
  4. Confirm the 5 anchor states render: the May recon failure with math (screen 4), the fraud flag (screen 4), the plain-English disqualifications (screen 6), the duplicate-guard lock (screens 3 + 6), the offer comparison (screen 9).
  5. **Two first-look items to confirm specifically:**
     - **Tracking best-offer row caption:** the best-offer row (the API's `bestOfferId`) is emphasized via a Positive border AND a caption rendered from `bestOfferCriterion` (`lowest_factor_rate` → "Lowest cost — {factor}× factor"; founder-confirmed v1, read FROM the API, never hardcoded client-side).
     - **Merchant-Profile "How this is calculated" toggle:** the expandable explanation affordance (req 13) renders on ALL 5 derived metrics (true revenue avg, ADB, negative days, NSF, deposits/mo).
  6. If any screen drifts from the mockup, note which and how; the executor will correct it and re-present. Resume-signal: "visuals approved" or describe the drift to fix.
- **Note:** this is the FIRST deferred item for Phase 10. 10-16's manual selling-state sweep will likely be appended here too.

### 10-16 Task 3 — final manual selling-state sweep, confirm the 5 states render visually (blocking human-verify) — ⏸ DEFERRED (not failed)

- **Plan / task:** 10-16, Task 3 (`checkpoint:human-verify`, gate=blocking). The SPEC-mandated FINAL MANUAL SWEEP (req 15; 10-VALIDATION manual-only) confirming all five selling states render visually in the app. The acceptance gate's automated half is fully green; only this human visual sign-off is deferred.
- **Status:** DEFERRED (not failed) to the batched global manual-verify sweep, by founder choice 2026-06-12 (same session, consistent with 10-15's deferral). 10-16 is complete on automated evidence; only the human visual eyeball of the 5 selling states is deferred.
- **Automated evidence (already green):**
  - worker `tests/test_selling_states.py`: 2 passed (recon failure with math delta −1,250.00 + passed False; fraud flag `pdf_metadata_modified`).
  - api `selling-states.e2e-spec.ts`: 3 passed (plain-English disqualification, dup-guard locked + unlock date, multi-offer comparison ≥2 side by side with `bestOfferId` = Basalt Cove = lowest factor rate + `bestOfferCriterion` = `lowest_factor_rate`).
  - worker `tests/test_e2e_spine.py` + `tests/test_stage_gates.py`: 4 passed (the e2e spine run intake→parse→reconcile→scrub→match→package→logged offer + the 6 independent per-stage gates + the gate-independence test proving a broken stage fails ONLY its own gate).
  - full backend suite: 102 passed.
  - zero cross-tenant row leak; root `pnpm-lock.yaml` blob `054afc8` unchanged (CLAUDE.md pnpm-only honored).
- **Why deferred:** the visual render of the 5 engineered selling states is manual-only per 10-VALIDATION (req 15 acceptance = 5 automated tests pass AND the manual sweep checklist is signed off); batched into the Phase-10 global sweep per founder directive (2026-06-12). These 5 states render on the SAME screens 10-15 built, so **10-15's pixel-fidelity sweep and 10-16's selling-state sweep are ONE combined visual pass** at the global sweep.
- **Manual sweep action (blocking for the demo done-state) — copied from the plan's Task-3 how-to-verify:**
  1. Run the stack (FE + API + worker + dedicated DB) — or FE in seed mode if the full stack is not yet wired (10-19): `cd "underwriting-system/code/frontend" && pnpm dev`.
  2. Confirm each of the five selling states renders correctly:
     - (a) Reconciliation FAILURE with the math visible (deal-processing screen; May variance −1,250.00 in Error).
     - (b) A fraud flag in Warning (deal-processing screen; "PDF metadata: file modified …").
     - (c) A plain-English disqualification (matches screen; e.g. "Monthly revenue below $75k minimum").
     - (d) The duplicate-submission guard locking a lender with an unlock date (new-deal + matches screens).
     - (e) The multi-offer comparison side by side (tracking screen).
  3. Tick each item off the sweep checklist. If any state does not render as engineered, note which; the executor corrects it and re-presents. Resume-signal: "sweep signed off" with the five-state checklist, or describe what failed.
- **Note:** this is the SECOND (and final) deferred item for Phase 10's acceptance-gate wave. Combine with 10-15's pixel-fidelity sweep into one visual pass over the same 10 screens.

## Phase 10.5 (Deterministic-Scrub Completion) deferred items

Phase 10.5 extends the Phase-10 spine with the §1/§8/§9/§10/§11/§12 deterministic-scrub
sections. Its new FE surface (the Discrepancy Review section, the three pre-send gate states,
and the consolidated MerchantProfile consumption) renders on the SAME screens Phase 10 built, so
its visual-fidelity sweep folds into the SAME single combined visual pass as 10-15/10-16 (one
end-of-buildout sweep over the screen set, after the AI-assisted design system pass). Per founder
choice, these are DEFERRED (not failed); the automated gates already prove the data + copy.

### 10.5-08 Task 3 — visual-fidelity sweep of the new 10.5 FE sections (blocking human-verify) — ⏸ DEFERRED (not failed)

- **Plan / task:** 10.5-08, Task 3 (`checkpoint:human-verify`, gate=blocking). Visual fidelity of
  the new 10.5 FE sections. Visual fidelity is NOT hand-tuned (no UI-SPEC; it goes through the
  AI-assisted design system later), so this is the one acceptance dimension that cannot be asserted
  programmatically, hence the checkpoint.
- **Status:** DEFERRED (not failed) to the batched global manual-verify sweep, by founder choice
  (the Phase-10 batched-manual-verify convention, consistent with 10-15/10-16). 10.5-08 is
  complete on automated evidence; only the human visual eyeball of the new sections is deferred.
- **The new screen-set to confirm in the combined visual pass:**
  - **Discrepancy Review on Deal Processing (screen 4):** the kind-agnostic register lists every
    §9 consistency flag AND §10 statistical flag together, each with both compared values + the
    similarity percent (where applicable), and per-item Approve (one click) / Disqualify (reason
    input); the list refreshes on the SSE-as-invalidation.
  - **Three pre-send gate states on Review and send (screen 7):** consent + duplicate-guard +
    discrepancy-resolution render together with Pass / Open chips; Send is disabled while any gate
    is open and enables once all three pass (the server-side gate is the authoritative block).
  - **MerchantProfile consumption (screen 5):** the single consolidated profile renders provenance
    tags ({computed | stated | unavailable}), the §8 obligations + DSCR proxy, the §12 generic
    capacity (supportable-advance band, residual capacity, holdback marked Unavailable, D-08), and
    the §12 per-lender capacity / headroom on each scored match, each with its explanation inputs.
- **Automated evidence (already green):**
  - worker `tests/test_determinism.py`: 5 passed (each new 10.5 section run twice and asserted
    byte-identical, incl. the per-deal §10 `statistical_signals_for_deal` compute) — REQ-8 D-15.
  - FE `pnpm lint:ds` (check-ui-copy.mjs + check-tokens.mjs) and `pnpm check` (lint + `tsc` + vite
    build) both pass — declarative copy (no exclamation / em-dash / emoji) + token-only color/font.
  - FE `vitest src/screens/screens.test.tsx`: 7 passed (incl. the MerchantProfile §8/§12/per-lender
    + provenance assertions added this plan).
  - Root `pnpm-lock.yaml` blob `054afc8` unchanged (CLAUDE.md pnpm-only honored); no deps added.
- **Why deferred:** the pixel-faithful visual match + the 23 STREET institutional register
  (tokens/Inter, status-chip styling, table right-alignment) are visual and manual-only; they go
  through the AI-assisted design system later (no per-plan UI-SPEC), and the visual sign-off batches
  into the SAME single combined sweep over the same screens as 10-15/10-16, per founder directive.
- **Manual sweep action (blocking for the demo done-state) — copied from the plan's Task-3 how-to-verify:**
  1. Run the FE in seed mode (or the full stack): `cd "underwriting-system/code/frontend" && pnpm dev`.
  2. Open Deal Processing for a seeded deal with §9 mismatches + §10 flags; confirm the Discrepancy
     Review section lists each item (both §9 and §10) with both compared values + the similarity %,
     and that Approve / Disqualify (reason) work and the list refreshes.
  3. Open Review and send for a deal with an open discrepancy; confirm all three gate states render
     together and Send is blocked; resolve all discrepancies and confirm Send unblocks.
  4. Open the Merchant Profile screen; confirm the provenance tags + the §8 obligations/DSCR + §12
     capacity (incl. per-lender headroom) render with their explanation inputs.
  5. Confirm the 23 STREET register holds (tokens/Inter; no exclamation/em-dash/emoji).
  6. If any section drifts, note which and how; the executor will correct it and re-present.
     Resume-signal: "deferred to sweep" to proceed without blocking the automated gates, or
     "approved" once the combined sweep has run.
- **Note:** combine this with 10-15's pixel-fidelity sweep and 10-16's selling-state sweep into
  ONE visual pass over the same screen set (the new 10.5 sections live on screens 4 / 5 / 7).

## Sweep run log

### 2026-06-19 — combined visual sweep RUN (evidence captured; founder sign-off PENDING)

The batched combined visual pass (10-15 pixel-fidelity + 10-16 five selling-states + 10.5-08
new sections) was run in FE **seed mode** (`pnpm dev`, port 5190 — no Docker/DB/API/worker; the
seed file carries all 10.5 data + the 5 selling states), at 1440×900, driven via chrome-devtools.

- **10.5-08 new sections (screens 4/5/7):** all render correctly — Discrepancy Review lists §9
  (HOLDER_NAME 88% similar; EIN exact-mismatch) + §10 (BENFORD_DEVIATION, TEMPLATE_REUSE) in one
  kind-agnostic table, Disqualify reason-gate verified live; three pre-send gates (consent PASS +
  dup-guard PASS + discrepancy OPEN/4) with Send disabled; MerchantProfile provenance + §8 DSCR +
  §12 capacity (generic + per-lender) with explanation affordances.
- **10-16 five selling states:** all confirmed — recon FAIL (May, variance −1,250.00), fraud flag
  (PDF metadata 'PDF Editor 6.1'), plain-English disqualifications, dup-guard LOCK (Basalt Cove,
  window opens 6/21), offer comparison best-offer "LOWEST COST, 1.28X FACTOR" (from `bestOfferCriterion`).
- **23 STREET register:** holds across all screens; `lint:ds` (copy + tokens) green.
- **One fix applied during the sweep:** seed DSCR proxy tied to the displayed $61,200 revenue
  (0.3333 → 0.3268; commit `2ae4080`). lint:ds + `pnpm check` + screens/seed vitest 18/18 green;
  root `pnpm-lock.yaml` byte-identical.

**Status:** DEFERRED items RENDER CORRECTLY with screenshot evidence, but the founder chose **not to
sign off yet** (2026-06-19). Gate 1 of 2 for Phase 10.5 Complete remains OPEN pending the founder's
explicit "visuals approved". Gate 2 = the second-dev implementation review (independent). Evidence
screenshots in the session scratchpad (`01-dashboard` … `09-tracking` + `04b-discrepancy-review`).

<!-- Subsequent waves append their deferred manual-verify items below as they complete. -->
