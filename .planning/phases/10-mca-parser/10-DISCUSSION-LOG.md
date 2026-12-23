# Phase 10: Standard Underwriting System (SUS) - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-12
**Phase:** 10-mca-parser
**Areas discussed:** Frontend build from v1 mockup, Backend shape + monorepo coexistence, Scanned-statement strategy, Matching (fit-score + funder dictionary), plus a full assumptions/uncertainties round (user requested "discuss all gray areas, assumptions, and uncertainties")

---

## Frontend build from v1 mockup

| Option | Description | Selected |
|--------|-------------|----------|
| Rebuild clean on tokens | Fresh component architecture, mockup as visual spec | |
| Hybrid: port shells, rebuild data parts | Keep mockup layout/nav, rebuild data components against live API | ✓ |
| Port mockup JSX screen-by-screen | Extract JSX, swap data | |

**User's choice:** Hybrid (option 2).
**Notes:** Keep visuals EXACTLY as the AI-generated design output. Components that display live data are redone to come from a customizable seed file that mimics real data for testing.

### Status updates (parse pipeline)

| Option | Description | Selected |
|--------|-------------|----------|
| TanStack Query + polling | Poll while files in flight | |
| SSE stream for parse status | SSE push (like card app) | ✓ |
| You decide | Defer to planning | |

**User's choice:** SSE — "very similar to how the standard app retrieves data from the risk engines." Asked me to **verify the actual app pattern before confirming.**
**Notes:** Verified `useVerdict.ts` — it's **SSE-as-invalidation + TanStack Query REST read** (push-then-read over DB-as-bus), header auth via `@microsoft/fetch-event-source`. User confirmed the mirrored pattern after the verification.

### FE stack

| Option | Description | Selected |
|--------|-------------|----------|
| Mirror standard-app, tailored for SUS | vite_react_shadcn_ts + TanStack Query + RHF/zod; Inter not DM Sans; omit website animation libs | ✓ |
| Mirror standard-app + pull website animation libs | Add lenis/three/gsap | |
| Adjust | — | |

**User's choice:** Mirror standard-app tailored for SUS (after I flagged that standard-website's lenis/three/gsap conflict with SUS's restrained-motion design rule, and standard-app uses DM Sans where SUS needs Inter).
**Notes:** "Use the same frontend stack as the standard app and potentially the standard website as well if more visual features are necessary." — resolved to: mirror standard-app; pull website libs only if a specific need arises (none expected given the design rule).

---

## Backend shape + monorepo coexistence

| Option | Description | Selected |
|--------|-------------|----------|
| Standalone: React → Python API directly | Python owns API + pipeline | |
| Reuse a NestJS gateway/auth in front | Node gateway + Python pipeline | |
| Python API + thin Node BFF | Middle ground | |

**User's choice:** "Reuse existing patterns for Phase 10 but ensure they are implemented as a standalone product. Additional security/features added on top in Phase 11." → standalone + reuse b2b-api patterns.

### Python framework / why-Python

| Option | Description | Selected |
|--------|-------------|----------|
| FastAPI + SQLAlchemy/Alembic + Pydantic | Async-native | |
| Django + DRF | Batteries-included | |
| You decide | — | |

**User's choice:** Asked back — "why is this backend in Python specifically? Could we not use NodeJS and have Python modules called with an orchestrator/worker pattern?" After I verified opendataloader (Java core; Python + Node bindings; OCR=hybrid; no per-element confidence) and explained Python is for the parsing/OCR/data/ML core (not the API), the user selected **NestJS API + Python parse-worker.**
**Notes:** NestJS (TS, pnpm) owns API/auth/tenant/audit/matching/review/SSE (reuses b2b-api); Python worker does parse+recon+scrub+fraud. Prisma owns the schema.

### Async pipeline mechanism

| Option | Description | Selected |
|--------|-------------|----------|
| DB-backed job table + worker | Postgres job rows + worker | ✓ (Ph10) |
| Celery/RQ + Redis | Broker-based queue | ✓ (Ph11) |
| In-process background tasks | asyncio | |

**User's choice:** "Option 1 for internal testing (Phase 10), option 2 for Phase 11." → DB-backed job table now; Redis broker at hardening.

---

## Scanned-statement strategy

| Option | Description | Selected |
|--------|-------------|----------|
| Hybrid-if-local, else Tesseract, else manual | Local-only OCR ladder | ✓ |
| Local Tesseract layer for scanned | Commit to Tesseract | |
| Skip OCR in Ph10 — scanned → manual entry | No OCR | |

**User's choice:** Hybrid-if-local, else Tesseract, else manual entry (all local, no external LLM).

### Tier sequencing

| Option | Description | Selected |
|--------|-------------|----------|
| Spine = Tier-2 generic; Tier-1 a refinement wave | Generic opendataloader first | ✓ |
| Spine includes 1-2 Tier-1 templates | Prove template path early | |
| You decide | — | |

**User's choice:** Spine = Tier-2 generic only. "Per-bank templates would be created later to help speed up operations on commonly-input PDF types. For now, just the generic opendataloader parsing is sufficient."

---

## Matching (fit-score + funder dictionary)

### Fit weights

| Option | Description | Selected |
|--------|-------------|----------|
| Per-lender weights with sane defaults | Per-lender criteria weights | ✓ |
| Single global weighting | One scheme | |
| Equal weights for Phase 10 | All equal | |

**User's choice:** Per-lender weights with sane defaults.
**Notes:** Each lender has a profile (what they look for, what they deny, plus optional affinity values like the broker↔lender relationship); a similarity score is computed from these to rank best-fit lenders.

### Fit formula

| Option | Description | Selected |
|--------|-------------|----------|
| The agent designs a 0-100 weighted-headroom formula | The agent designs, user reviews | ✓ |
| User specifies the exact formula | User provides | |
| You decide | No review | |

**User's choice:** Option 1 — the agent designs the 0–100 weighted-similarity formula; user reviews before lock.

### Funder-signature dictionary

| Option | Description | Selected |
|--------|-------------|----------|
| Seed a starter list + grow incrementally | Hand-seed + append | ✓ |
| Derive from the test corpus | Empirical mining | |
| Manual seed only for Phase 10 | Fixed list | |

**User's choice:** (After I explained what a funder-signature dictionary is.) Seed a starter list + grow incrementally.
**Notes:** Starter values are mock/test-only and must NOT carry into Phase 11. A signature is added only when confirmed (avoid false positives). Do NOT key on amounts (they vary per merchant) — match on the stable fingerprint concept (description/originator/cadence).

### Position detection UX

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-detect, shown as 'detected, review' | Broker confirms/dismisses with evidence | ✓ |
| Auto-detect, no confirmation | Trust the match | |
| You decide | — | |

**User's choice:** Auto-detect, shown as "detected, review."

---

## Assumptions & uncertainties round

### Run target

| Option | Description | Selected |
|--------|-------------|----------|
| Local-first (docker-compose), defer hosting | Local only | |
| Also deploy to Railway dev | Local + Railway | ✓ (modified) |
| You decide | — | |

**User's choice:** Start local-first, but **move to a Railway deployment by the end of Phase 10** so it can be shared + bug-tested internally. Phase 11 revisits a proper setup (potentially AWS, reviewed with provider-benefit research).

### Corpus / fixtures

| Option | Description | Selected |
|--------|-------------|----------|
| Real corpus external/gitignored; synthetic fixtures committed | No real data in repo | ✓ |
| Commit a sanitized real subset too | Redacted real data in CI | |
| You decide | — | |

**User's choice:** Option 1. "PII management is of utmost importance. No real data should ever be within the code; it will always be uploaded / from an external source, which is the intended usage."

### Auth + multi-tenancy

| Option | Description | Selected |
|--------|-------------|----------|
| App-layer org scoping + lightweight auth | Mirror b2b-api tenancy; RLS/MFA/SSO → Ph11 | ✓ |
| Pull some hardening into Ph10 | Heavier Ph10 | |
| You decide | — | |

**User's choice:** App-layer org scoping + lightweight auth.

### AI criteria-sheet parse

| Option | Description | Selected |
|--------|-------------|----------|
| Defer to a refinement wave; manual entry in spine | LLM decision later | |
| Out of Phase 10 entirely | Push to Ph11 | |
| Build it in the spine | LLM decision now | |

**User's choice:** Reframed — the lender criteria sheet should be a **standardized structured questionnaire** (dropdowns, scales, mostly closed-ended; minimal open-ended). This eliminates the LLM need entirely. **Added feature:** the questionnaires should be **shareable** — a broker sends a link to a lender who fills it out directly.

### Shareable questionnaire link (scope call)

| Option | Description | Selected |
|--------|-------------|----------|
| Defer the share; build the questionnaire internally in Ph10 | External link → Ph11 | ✓ |
| Build the shareable link in Ph10 (internal-testing fidelity) | Link now | |
| Just note it for later | Roadmap idea | |

**User's choice:** Defer the share. The structured questionnaire is built internally in Phase 10 (admin fills it in); the external broker→lender shareable tokenized link moves to Phase 11 with the security hardening (an external public surface).

---

## Agent's Discretion

- Canonical-schema field types (Pydantic ↔ Prisma).
- Submission-package PDF generation approach + the addressed-but-unsent email body.
- Exact NestJS guard / Prisma-middleware tenancy implementation.
- Worker job-claim mechanism on the DB job table.
- Duplicate-detection (EIN + fuzzy business-name) library choice.
- Analytics computation.
- (Exception: the fit-score formula is agent-designed but USER-REVIEWED before lock.)

## Deferred Ideas

- Shareable broker→lender criteria questionnaire link (public tokenized form) → Phase 11.
- Per-bank Tier-1 parser templates → Phase 10 refinement wave (post-spine).
- Proper hosting decision (AWS/EKS vs Railway prod) → Phase 11, with provider-benefit research.
- Phase A / Phase B modeling tracks (corpus benchmarks; outcome-trained risk score) → future (P2/P3).
- All SPEC-deferred P2/P3 features (auto-send, SSO, email-in, outcome model, Stripe, broker benchmarks, securities guarantor hook).
