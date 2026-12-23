# Phase 9 — Risk Engine B2B Underwriting API (LendAPI Vendor Module)

**Status:** SEED CONTEXT ONLY — captured 2026-06-02 from the founding conversation.
**This is NOT a spec or a discussion output.** It exists to seed `/gsd:spec-phase 9`
(falsifiable WHAT) → `/gsd:discuss-phase 9` (gray-area resolution) → `/gsd:plan-phase 9`.
Every "OPEN" item below is deliberately left for those workflows to refine. Do not treat
any assumption here as locked.

---

## 1. The concept (founder framing, verbatim intent)

Build a **B2B API layer around the risk engine** so the engine becomes a **vendor module on
LendAPI's platform** — other companies building flows in **LendAPI's flow builder** can call
our module and get back an **underwriting report** about a person.

- **What the module outputs:** an underwriting report containing a **valid credit limit** plus
  the **other risk-engine outputs** (e.g. APR tier, LTV, risk classification, reason codes —
  exact field set is OPEN, see §4).
- **This expands the engine's consumers from one to three.** Phase 8 already wired two: the
  `standard-card` cardholder app + the dev/ops monitor, both fed off the DB-as-bus fan-out.
  Phase 9 adds a **third consumer**: a report-generation module that emits usable data **inside
  a LendAPI flow**. Architecturally consistent with the fan-out already built.
- **Access is gated behind a paid API key — "very similar to how Plaid works."**
- **Integration context:** the LendAPI
  integration contract (how a flow-builder node calls us, the response schema LendAPI expects,
  the node/handshake mechanics) **is not yet known** — a real
  gating dependency (see §5).

---

## 2. The data-flow fork — the single biggest thing to lock in spec (OPEN)

The founder described the engine receiving its input *inside a LendAPI flow*: "a Plaid
connection instance can be started and by extension, the portfolio (or the Plaid connection to
retrieve the portfolio itself) can then be inputted directly into the risk engine through the
API." That phrasing gestures at **three possible input modes**, not one:

| Mode | What the caller hands us | Who owns the Plaid relationship + consent | Reuses Phase 8? |
|---|---|---|---|
| **A — raw holdings** | Portfolio JSON (LendAPI / the business already pulled it) | The business / LendAPI | No new Plaid surface for us |
| **B — we run Plaid** | Nothing; our endpoint initiates Link → token exchange → holdings pull | **23 Street** becomes the aggregator consumer | Yes — Phase 8 Plaid code |
| **C — delegated Plaid token** | A Plaid access token / item; we pull the holdings | Shared / handed off | Partial; adds token-handoff risk |

**Why it's load-bearing:** this is the CISO advisory's §3.7 "portfolio-data source" decision. It
cascades into **FCRA permissible-purpose + consent** (who obtained the consumer's consent, and
for what purpose), into vendor-risk + DPA scope, and into how much of Phase 8's Plaid code is
reused vs. net-new. **v1 target mode is OPEN** — resolve in spec/discuss.

---

## 3. Access tokens as scoped entitlements (founder intent)

The founder wants **API keys / access tokens to gate permissions**, not just authenticate:
"some tokens to give different access like rate limits, permission to retrieve certain info,
etc." This makes the token the **entitlements primitive**. Dimensions named so far:

- **Rate-limit tier** per token (ties into §3.1's commercial-metering purpose).
- **Field/output scope** per token — which engine outputs a token may retrieve (e.g. full
  underwriting report incl. LTV + reason codes vs. credit-limit-only). This is the CISO
  advisory's "broken object property-level authorization (OWASP API #3)" turned into a *feature*
  via deliberate **output minimization**.
- (OPEN) endpoint scope, environment (sandbox vs. prod), per-customer quotas.

**Non-negotiable pairing (CISO §1.1):** scoped tokens sit **on top of** per-request, server-side
**object-level authorization (BOLA — OWASP API #1)**. The token says *what tier / which fields*;
BOLA says *which subject's report this principal is entitled to*. Both, every request,
server-side. Never derive "whose data" from a client-supplied ID. API keys (if chosen over
short-lived OAuth tokens) need **rotation + per-key scoping + revocation**.

### 3.1 Rate limiting serves three distinct purposes (CISO §1.2)

The founder named two ("avoid spam and unnecessary hosting costs"). The CISO advisory splits it
into three, each needing different limits + responses:

1. **Abuse / enumeration prevention** — paired with BOLA; catches someone walking account IDs.
2. **Availability / DoS + cost resilience** — protect the engine + DB (the founder's "hosting cost").
3. **Commercial metering** — quotas tied to paid tiers + billing (the §3 token-tier idea).

Pair with a **WAF / API gateway**, per-key *and* per-IP limits, and **alerting on limit hits**
(the alert is a detection signal, not just a throttle).

---

## 4. Compliance posture — folded from the CISO advisory

*This section summarized the phase's security advisory, which is not included in this copy.*

## 5. Known dependencies & open gates

- **LendAPI integration contract (not yet known):** the *LendAPI-adapter* surface — flow-builder
  node type, how a node "starts a Plaid instance," the auth handshake, the response schema
  LendAPI expects — can't fully lock until those details are known. The **engine-side API can be
  designed in parallel.** Mirrors how earlier phases gated specs on vendor finalization.
- **D2 (regulatory structure)** — open, leadership + counsel.
- **Consumer-finance / fair-lending counsel** — engagement is a prerequisite, per CISO §0/§3.1/§5.
- **Existing LendAPI threads this connects to:** the open LendAPI integration questions and the
  STATE note that the production NestJS `apps/api/src/risk-engine/` module "remains a separate
  LendAPI-gated lift track." Phase 9 is what those were pointing at. Relationship to **Phase 6.5
  (LendAPI + Lending-Side Integration)** must be disambiguated in spec — 6.5 is the *lending-side*
  LOS/LMS/contract plumbing for 23 Street's *own* card product; Phase 9 is *selling the risk
  engine as a vendor module to other LendAPI tenants*. Different products, overlapping vendor.

---

## 6. Relationship to the existing build (reuse map — preliminary)

- **Risk engine:** the built engine (`4. Code/risk-engine/`, in-tree-port-wrapped) + the Phase 8
  NestJS lift (`apps/api`, parity-gated, DB-as-bus). Phase 9 adds a B2B consumer of the same
  verdict outputs (credit limit / LTV / APR / reason codes).
- **Eligibility:** Phase 5.1 classifier + reason codes (the adverse-action-reason head start).
- **Plaid:** Phase 8's real `react-plaid-link` + transactional token exchange (relevant only if
  the data-flow fork lands on Mode B or C).
- **Auth:** Phase 8 shipped bearer-token + two scoped roles for the *demo*; Phase 9's B2B
  paid-key / scoped-token model is a **new, separate machine-to-machine auth surface** with a
  different threat model (CISO §1.1: "separate the human-login path from the machine/API path").

---

## 7. What spec + discuss must resolve (non-exhaustive starter list)

1. Data-flow input mode for v1 — A / B / C / multiple (§2).
2. Exact underwriting-report output schema + which fields each token scope may see (§3, §4).
3. Token model — long-lived API keys vs. short-lived scoped OAuth tokens; rotation/revocation (§3).
4. Rate-limit tiers + gateway/WAF choice + metering→billing seam (§3.1).
5. D2 regulatory structure (counsel + leadership) (§4).
6. FCRA/ECOA/TILA/UDAAP requirements once counsel engages — incl. adverse-action notices (§4).
7. Data lifecycle: classification (`Restricted`), retention schedule, secure deletion, segregation (§4).
8. Hosting/infra + new-vendor assessments + DPAs (§4, §5).
9. LendAPI integration contract — gated on the integration details (§5).
10. Disambiguation vs. Phase 6.5 scope (§5).

---

*Seed authored 2026-06-02 (Tue Jun 2 EDT). Naming note for any external-facing derivative: this
is the "Standard" risk-engine module; entity verbs belong to "23 Street"; never "23-street" outside
internal `.planning/`.*
