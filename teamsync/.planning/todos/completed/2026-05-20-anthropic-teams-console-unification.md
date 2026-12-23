---
created: 2026-05-20T22:00:00.000Z
updated: 2026-05-20T22:45:00.000Z
title: Anthropic API setup deferred to v2.1 — deeper investigation requested
area: vendor-anthropic
priority: medium
status: deferred — user requested deeper investigation during v2.1 milestone
files: []
---

## DEFERRED 2026-05-20T22:45Z (most recent state)

User deferred Anthropic API key provisioning from v2.0 pre-flight to **v2.1 milestone**. Rationale: the discovered dual-org reality (Teams + Console as separately-billed Anthropic products, permanent by design — see citations below) is unsatisfying enough to warrant a deeper investigation before committing to a setup. Possible alternatives to evaluate during v2.1 work:

- **Direct contact with Anthropic Sales/Success** — request unified billing exception for 23 STREET; some Enterprise customers have it
- **Enterprise plan upgrade evaluation** — does it actually enable cross-product SSO/member sync, or just adds SAML on each side independently?
- **Third-party API providers** — Amazon Bedrock + Claude (already has its own consolidated billing under AWS), Google Vertex AI + Claude, or OpenAI / Mistral / Cohere as substitutes
- **Self-hosted alternatives** — local LLM for auto-synopsis (Ollama + Llama 3 / Mistral 7B etc.) at the cost of summary quality
- **Skip auto-synopsis entirely** for v2.1 — the V2-SCOPING-REGISTRY already says "make synopsis optional if unavailable"; v2.X could ship without AI summarization until a vendor decision firms up

## Impact on v2.0 pre-flight

- TS-11 (Secrets Manager pre-stage) scope reduced from 4 secrets to **3 secrets**: `teamsync/jwt-secret`, `teamsync/mongodb-uri`, `teamsync/github-app`. Anthropic key removed.
- v2.0 PC-02 deploy must ensure auto-synopsis is gracefully disabled / optional — the team-sync v1 code already handles this fallback (per CLAUDE.md / V2-SCOPING-REGISTRY notes). PC-02 plan-phase should explicitly verify.

## Authoritative Anthropic positions (from claude.com help center, 2026-05)

- *"If you have a paid Claude subscription (Pro, Max, Team, or Enterprise plans), you have to pay separately to use the Claude API and Console."*
- *"Team plan organizations are separate from free and paid individual Claude accounts, and data cannot be transferred between the separate instances."*
- Claude Console roles/permissions documentation makes no mention of cross-org linking, unified billing, or migration between Teams and Console.

## Trigger condition (when this becomes actionable)

User explicitly initiates the v2.1 milestone planning and surfaces this TODO for re-evaluation. Not blocking v2.0 ship.

## Authoritative Anthropic positions (from claude.com help center, 2026-05)

- *"If you have a paid Claude subscription (Pro, Max, Team, or Enterprise plans), you have to pay separately to use the Claude API and Console."*
- *"Team plan organizations are separate from free and paid individual Claude accounts, and data cannot be transferred between the separate instances."*
- Claude Console roles/permissions documentation makes no mention of cross-org linking, unified billing, or migration between Teams and Console.

## Background

Surfaced 2026-05-20 during team-sync v2.0 pre-flight TS-11 Phase A. The owner owns an existing Anthropic Claude.ai Teams subscription for "23 STREET" — 5 seats, billed via Anthropic's chat-product billing system. Org ID: `<anthropic-org-id>`.

When attempting to provision a programmatic API key for team-sync v2 (auto-synopsis use case), discovered the Teams org has NO link to Anthropic Console (developer API). Three paths investigated, none viable:

1. **Claude.ai Teams admin → Capabilities tab:** No toggle for API access, developer features, or Claude Console. Only chat-product capabilities (Anthropic Labs / Data sources / Visuals / Code execution).
2. **Claude.ai Teams admin → Billing tab:** Only usage credits, invoices, cancellation. No upgrade-to-API option.
3. **console.anthropic.com (direct, logged in as the owner):** Shows the default Individual-vs-Organization creation flow. Does NOT auto-detect or offer to link to the existing 23 STREET Teams org.

This is a known Anthropic product-evolution gap. Anthropic has been unifying Teams + Console in 2025-2026 but the availability varies by org age and onboarding path. 23 STREET's Teams org evidently predates the unified flow.

## Current state (workaround in place)

A SEPARATE Anthropic Console organization was created under the owner's account (also display-named "23 Street"). This is technically distinct from the Teams org:

- Two Anthropic orgs both display-named "23 Street" — visible in billing dashboards as separate entities
- Console org owns the team-sync API key (`team-sync-v2-auto-synopsis`, created during TS-11 Phase A)
- Console org has its own credit balance (separate from Teams subscription)
- Members lists are independent (Teams members ≠ Console members; David is currently a Teams member but Console-only-via-max)

Workable but annoying:
- Future Standard Card customer-facing Claude API usage would also live in this Console org
- Billing dashboards in Anthropic show usage split across two orgs
- Audit / compliance answers must mention both orgs

## Trigger condition

Any one of:
- Anthropic announces general availability of Teams↔Console unification
- Anthropic Console UI shows a "Link to existing Teams org" option when max logs in
- Anthropic emails 23 STREET about an account migration
- An Anthropic support response confirms unification is now available for this org

## Migration steps (when trigger fires)

1. Sign in to claude.ai as the owner (Teams owner) — verify the new linking/unification flow appears
2. Initiate the link from Teams → Console (preserves Teams org as canonical; absorbs Console into it)
3. Verify the team-sync API key (`team-sync-v2-auto-synopsis`) persists through the migration — Anthropic should preserve API keys + credit balance
4. If David is to manage Anthropic separately going forward, add david@example.com as Console admin in the unified org (currently Teams-only member)
5. Update `teamsync/anthropic-api-key` in AWS Secrets Manager only if Anthropic rotates the key as part of migration (unlikely but verify)
6. Mark this TODO complete (move to `.planning/todos/done/`)

## Pre-emptive action (low priority, optional)

File an Anthropic support ticket asking when Teams↔Console linking will be available for org `<anthropic-org-id>`. May accelerate availability or confirm permanent two-org reality.

## Cross-reference

- TS-11 Phase A surfaced this during v2.0 pre-flight
- The team-sync Anthropic API key lives in the SEPARATE Console org (Teams-org-distinct), captured in 1Password as "team-sync Anthropic API key (<aws-account-id>)" and staged in AWS Secrets Manager as `teamsync/anthropic-api-key`
