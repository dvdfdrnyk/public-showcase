# Phase 9: Risk Engine B2B Underwriting API (LendAPI Vendor Module) - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-03
**Phase:** 09-risk-engine-b2b-api
**Areas discussed:** Tier model + field→tier SoT, API key + account model, Developer dashboard, Rate-limit tiers + cost meter, Gateway/WAF, Async-bulk, Monorepo placement, LendAPI research MD, Engine seam, Mode A schema, Persistence, API docs, B2B decision/APR semantics, Mode B handoff, Idempotency, Relocation boundary

---

## Tier model + field→tier SoT

| Option | Description | Selected |
|--------|-------------|----------|
| 3 tiers (base/standard/full) | base=limit+status+apr_tier; standard=+ltv+bps+computedAt; full=+reason_codes+inputs | ✓ |
| 2 tiers (base vs full) | limit+status+apr vs everything | |
| 4+ granular | finer splits | |

| Option | Description | Selected |
|--------|-------------|----------|
| Cumulative/inclusive | higher tier returns all lower fields | ✓ |
| Exact-set per tier | each tier only its own fields | |

| Option | Description | Selected |
|--------|-------------|----------|
| Typed TS module FIELD_TIERS map | serializer + docs read it; one-edit field add | ✓ |
| JSON/YAML config | data file, no compile-time types | |
| Per-field decorators | annotate DTO; no single readable file | |

**User's choice:** 3 cumulative tiers + typed TS module SoT.
**Notes:** Default key tier is driven by the **account subscription tier** — accounts start at base (overridable for testing); subscription tier caps active keys (base 1 / standard 5 / full 23) and sets the default (highest available) tier for new keys; per-key tier choosable ≤ subscription tier.

## API key + account model

| Option | Description | Selected |
|--------|-------------|----------|
| Prefixed env-scoped opaque secret (sk_sandbox_/sk_live_) | encodes env + secrecy | ✓ |
| Publishable + secret pair | unnecessary for server-to-server | |
| Plain opaque token | no env prefix | |

| Option | Description | Selected |
|--------|-------------|----------|
| Hash-only at rest; shown once | breach-safe | ✓ |
| Reversible-encrypted | re-displayable; bigger surface | |
| Plaintext | weakest | |

| Option | Description | Selected |
|--------|-------------|----------|
| Account owns reports (any key fetches) | + env isolation by default | ✓ (with config) |
| Specific key owns | brittle with rotation | |

| Option | Description | Selected |
|--------|-------------|----------|
| Rotate=new+grace; revoke=immediate 401 | | ✓ |
| Rotate=hard cutover | | |
| Revoke only | | |

**User's choice:** Prefixed env-scoped secret, hash-only, account+env ownership (configurable), rotate-with-grace.
**Notes:** Report ownership is **subscriber-configurable** atop a HARD default of account + environment isolation (sandbox never leaks to live). Subscribers can define access groups mapping keys↔reports.

## Developer dashboard

| Option | Description | Selected |
|--------|-------------|----------|
| New dedicated frontend app | clean separation | ✓ |
| Extend dev/ops monitor | muddies internal/external boundary | |
| Minimal server-rendered | least polished | |

| Option | Description | Selected |
|--------|-------------|----------|
| Email+password session | demo-grade self-serve | |
| Magic-link | needs email path | |
| Pre-seeded demo accounts only | fixed roster | ✓ |

| Feature (multiSelect) | Selected |
|--------|----------|
| Key lifecycle + tier/subscription mgmt | ✓ |
| Simulated cost breakdown + usage | ✓ |
| Report browser | ✓ |
| Access-group management | ✓ |

| Option | Description | Selected |
|--------|-------------|----------|
| Immediate self-serve | | (partial) |
| Immediate up, confirm downgrade | | ✓ (custom) |
| Admin approval | | |

**User's choice:** New app; pre-seeded roster (all paths like Phase 8); all four features; confirm-on-downgrade.
**Notes:** **Keys never deleted on downgrade — disabled (grayed), not destroyed.** Newest N (N=new cap) active by default; drag-and-drop active-set promotes a grayed key + bumps oldest active out; disabled→401, reactivatable within cap. QoL for sandbox→production transitions.

## Rate-limit tiers + cost meter

| Option | Description | Selected |
|--------|-------------|----------|
| Per account subscription tier | base/standard/full pools + per-IP cap | |
| Per individual key | independent budgets | |
| Hybrid: account pool + per-key sub-caps | | ✓ |

| Option | Description | Selected |
|--------|-------------|----------|
| Fixed window/min + rolling daily + burst | | ✓ |
| Sliding-window log | | |
| Token bucket | | |

| Cost dimension (multiSelect) | Selected |
|--------|----------|
| Per-request/underwrite | ✓ |
| Compute + market-data | ✓ |
| Would-be subscription + overage | ✓ |
| Per-tier output premium | ✓ |

| Option | Description | Selected |
|--------|-------------|----------|
| 429 + Retry-After + structured body | | ✓ |
| 429 + Retry-After only | | |

**User's choice:** Hybrid limits; fixed-window; track ALL cost dimensions; 429+Retry-After+body.
**Notes:** **Demo rate numbers deliberately tiny (≈6/30/60 per-min) to make limit-hitting testable.** Cost values must be **one-line-editable constants** + a **COSTS.md** breakdown listing each value with **file:line** refs. Pricing/tier-contents TBD later.

## Gateway/WAF

| Option | Description | Selected |
|--------|-------------|----------|
| Lightweight reverse-proxy + WAF (docker-compose) | | ✓ |
| Kong | | |
| KrakenD/other | | |

**User's choice:** Lightweight proxy+WAF.
**Notes:** Provisional — revisit once LendAPI hosting is decided (AWS / Railway / LendAPI's platform). In-app guards stay primary.

## Async-bulk

| Option | Description | Selected |
|--------|-------------|----------|
| Postgres jobs + poll GET /v1/jobs/:id | | ✓ |
| Redis/BullMQ + poll | | |
| Webhook callback | | |

**User's choice:** Postgres jobs + poll.
**Notes:** Redis/BullMQ + webhook callback noted as MVP upgrades to revisit before closing Phase 9.

## Monorepo placement

| Option | Description | Selected |
|--------|-------------|----------|
| New module(s) in apps/api + new dashboard app | | |
| Separate standalone | | ✓ (custom) |

**User's choice:** New `4. Code/b2b-api/` module with `frontend/` + `backend/` subfolders (alongside `4. Code/risk-engine/`), not apps/api.

## LendAPI research MD

| Option | Description | Selected |
|--------|-------------|----------|
| Comprehensive integration brief | | ✓ (+ heavier) |
| Lighter overview | | |
| Heavier (+ diagrams + pseudo-flows) | | ✓ (merged) |

**User's choice:** Comprehensive + diagrams + pseudo-flows; complete seed + setup walkthrough for a future phase. No code.

## Engine seam

| Option | Description | Selected |
|--------|-------------|----------|
| Shared engine package both consume | | ✓ |
| b2b-api calls apps/api over HTTP | | |
| Researcher decides | | |

**User's choice:** Shared package.
**Notes:** **Parity-gated** — write tests proving identical behavior + performance; run before AND after extraction.

## Mode A schema

| Option | Description | Selected |
|--------|-------------|----------|
| Mirror full engine/eligibility input shape | | ✓ |
| Minimal (ticker+qty+value) | eligibility can't run | |
| Two-level core+optional | | |

**User's choice:** Mirror the full shape (incl. 5.1a eligibility fields).

## Persistence

| Option | Description | Selected |
|--------|-------------|----------|
| Postgres append-only audit + reports table | | ✓ |
| Reports in DB; audit to logs | | |
| Both DB + structured logs | | (upgrade) |

**User's choice:** Postgres append-only audit + reports for MVP; DB+logs as upgrade.

## API docs

| Option | Description | Selected |
|--------|-------------|----------|
| Full OpenAPI 3 + getting-started | | ✓ |
| OpenAPI spec only | | |
| README only | | |

**User's choice:** Full OpenAPI 3 + getting-started walkthrough.

## B2B decision/APR semantics

| Option | Description | Selected |
|--------|-------------|----------|
| APR by provenance; denial=eligibility reject | | |
| Caller declares verification flag | | |
| Always connected_12pct | | |
| Provenance tier + credit-limit floor gates denial | | ✓ |

**User's choice:** Provenance-driven APR (Plaid-verified B/C → 12%; self-reported A → 30%) + a configurable credit-limit floor also gates denial (alongside eligibility hard-reject).

## Mode B handoff

| Option | Description | Selected |
|--------|-------------|----------|
| Plaid Hosted Link (hosted URL) | | ✓ |
| link_token handoff (caller embeds) | | |
| Both | | |

**User's choice:** Plaid Hosted Link.
**Notes:** Mode B likely low-traffic / revisited once LendAPI integration shape is known.

## Idempotency

| Option | Description | Selected |
|--------|-------------|----------|
| Recompute + optional Idempotency-Key header | | ✓ |
| Always recompute | | |
| Cache by subject-ref+portfolio hash | | (upgrade) |

**User's choice:** Recompute + optional Idempotency-Key header; auto-dedupe noted as an upgrade before closing Phase 9.

## Relocation boundary

| Option | Description | Selected |
|--------|-------------|----------|
| Extract shared engine only; leave apps/api | | ✓ |
| Also relocate apps/api into 4. Code now | | |

**User's choice:** Extract shared engine only; leave apps/api in place; full relocation stays its own todo.

---

## Claude's Discretion

- Subject-ref format/validation (opaque, length/charset-validated, never PII).
- Sync-path input caps (starting defaults ~100 positions / 256 KB; configurable).
- Error taxonomy (structured `{error, code, message}`, no internals).
- "Production" env = logical scope/flag over demo infra, no real prod data.
- Multi-tenancy = row-level scoping in a guard/repo layer.
- Report envelope `{report_id, subject_ref, env, schema_version, computedAt}`.
- Retention = documented schedule note (synthetic data → demo-light).

## Deferred Ideas

- Hybrid credential model (key→short-lived token) — later MVP upgrade.
- Signed report URLs — later MVP upgrade.
- Async upgrades (Redis/BullMQ, webhook callback) — revisit before closing Phase 9.
- Idempotency auto-dedupe — revisit before closing Phase 9.
- Audit→structured-logs mirror — production hardening.
- Real billing/payment enforcement — future phase.
- AWS-hosted gateway + real production env — gated on stack restoration + LendAPI hosting decision.
- LendAPI flow-builder adapter CODE — future phase, seeded by the research MD.
- Input-mode-permission key scope — deferred 4th scope dimension.
- ⚠️ ECOA reason-code-gating wrinkle — counsel flag (base/standard lender can't see denial reasons vs adverse-action duty).

---

*Audit trail for Phase 9 discuss-phase, 2026-06-03.*
