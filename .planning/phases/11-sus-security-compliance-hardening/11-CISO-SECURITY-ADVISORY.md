# Phase 11 — SUS Security & Compliance Hardening — CISO Security Advisory (anchor)

**Status:** ANCHOR — locked security input for Phase 11. **DRAFT until approved** by the owner
(or a teammate as delegate). Anchoring does not ratify the handoff; it routes it into the plan.
**Date anchored:** 2026-06-17 (Wed, EDT). **Mirrors** the `09-CISO-SECURITY-ADVISORY.md` precedent the
ROADMAP names as Phase 11's gate.

---

## What this is

Phase 11 was registered as a SEED on 2026-06-11, explicitly *"gated on a CISO security advisory
(provided later)."* **That advisory has now arrived.** The 23 STREET CISO ran a full discussion thread
on the Bank-Statement PDF scraper and produced a GSD-shaped, self-contained build handoff. This file
**anchors that handoff as Phase 11's locked input** and records the conflict-check + the functional/
hardening boundary so `/gsd:spec-phase 11` starts from a clean foundation.

**Canonical input (the locked handoff — read it before spec'ing Phase 11):**
`.planning/ciso/mca-parser/discussions/Bank-Statement-PDF-Scraper/10-Build-Handoff-Demo-To-MVP-Secure-Parsing.md`
(`gsd_type: spec`; supersedes drafts `03`/`04` — never import those).

**Supporting context (carry alongside):**
- Discussion thread `01`–`09` + `SHARED-underwriting-scrubber-computation-spec.md` in the same folder.
- Vendor risk: `.planning/ciso/mca-parser/vendor-assessments/Bank-Statement-PDF-Scraper/`
  (`opendataloader-pdf-Vendor-Risk-Assessment.md`, `OCR-Engine-Vendor-Comparison.md`).
- Synthetic-corpus proof-of-concept: `underwriting-system/code/_poc/sandbox-opendataloader/` (FINDINGS, SBOM, bake-off method).

**Routing decision (founder, 2026-06-17):** anchor Phase 11 from this handoff (do **not** flatten it
into a single PLAN.md via a literal `/gsd:import`). The **functional** completeness gaps the handoff's
SHARED computation spec surfaced are split into a new **Phase 10.5** sub-phase (see boundary below);
Phase 11 owns only the **security + compliance hardening** of all of it.

---

## Requirement inventory (from the handoff — seed for `/gsd:spec-phase 11`)

**20 security requirements (SR), each falsifiable with a Verify criterion.** SR-11 (synthetic/sanitized
data only) is the demo headline + the test-data rule; SR-01..SR-10 + SR-12..SR-20 are the MVP-stage
(= Phase 11) control set.

- **SR-01** Sandboxed, ephemeral parser worker, no outbound egress, non-root, read-only FS + scratch tmpfs, one-file-per-worker; built OCR-extensible. (T-01, T-02)
- **SR-02** Active content disabled in the parser (no JS / `/Launch` / `/OpenAction` / XXE). (T-03)
- **SR-03** Layered, private-only malware screening before parse (PDFiD-class → ClamAV → CDR). (T-04, T-05)
- **SR-04** Screening feeds a documented version-controlled policy, not a silent verdict. (T-04)
- **SR-05** Resource limits defeat zip-bombs / pathological input. (T-01, T-02)
- **SR-06** Verified secure deletion of transient artifacts incl. opendataloader `*_images/`. (T-06)
- **SR-07** Audit logging of events, **never** content. (T-06)
- **SR-08** Dependency / SBOM management + CVE scan failing on known-critical; pinned + hash-verified. (T-08)
- **SR-09** Static, reviewed extraction + computation logic (no dynamic templates). (T-07)
- **SR-10** Encryption in transit + at rest (POC baseline; full model = GATE-D2). (supports T-06)
- **SR-12** Field minimization at extraction (agreed transaction field set only). (T-09)
- **SR-13** Individual-PII detect-and-drop pass (SSN / card-PAN Luhn / sole-prop indicators). (T-09)
- **SR-14** Output minimization (return only the agreed findings field set). (T-09, T-11)
- **SR-15** Server-side object-level authorization on profile/frontend access (BOLA). (T-11)
- **SR-16** Scrub-summary-PDF export egress control (output-min + authz + logged + consent-gated). (T-11)
- **SR-17** Per-page provenance routing gate + document-level reject of hybrid/image/untrusted docs. (T-10)
- **SR-18** Reconciliation + completeness integrity gate; `bucket-2 ≈ 0` trust invariant + trust label. (T-13)
- **SR-19** CORE validation harness, self-validated against known-answer fixtures before trusted (G9-8). (T-12)
- **SR-20** Merge-ready per-page output contract (post-MVP OCR per-page merge). (forward constraint)

**15 guardrails (G-01..G-15, anti-requirements)** — e.g. G-01 never upload to VirusTotal/public scanner;
G-04 never store real statements as fixtures; G-05 never log statement content; G-11 never partial-process
a hybrid doc; G-13 never trust an unvalidated harness metric; G-14 the SHARED computation spec is NOT
CISO-reviewed (product input only); G-15 never retain identifiers / re-identifiable derived features past
secure-delete without the counsel-gated retention decision.

**13 threats (T-01..T-13)** — copy the handoff's Threat Model table into the Phase 11 PLAN's threat-model
block; **preserve the `T-NN` IDs** so `/gsd:secure-phase` can map mitigations back to code.

**7 blocking gates** — resolve before locking the Phase 11 build. POC defaults are documented in the handoff.
- **GATE-D1-USE** (counsel) — fair-lending: the SHARED spec confirms decision-entangled use → ECOA/Reg B/CFPB §1071 + FCRA personal-guarantee path.
- **GATE-CONSENT** (counsel) — lawful basis for the third-party sender to share a business statement + embedded individual PII.
- **GATE-FRAUD-RETENTION** (counsel + leadership) — may de-identified, derived fraud-baseline features survive the SR-06 delete step? (GLBA reuse + DPDPA).
- **GATE-FIELDS** (product + user + CISO review of SHARED) — which transaction fields are needed; whether any individual identifier is genuinely required. Governs SR-12/SR-14.
- **GATE-D2** (eng + counsel) — trust/encryption model (ephemeral-in-memory A / enclave B / client-side C).
- **GATE-D3** (eng + architecture) — where parsing runs; extraction logic static vs dynamic (must be static, SR-09).
- **GATE-CDR** (eng + the vendor-risk review) — which Content-Disarm-and-Reconstruction product, or stub for POC.

> **The three counsel gates** (D1-USE / CONSENT / FRAUD-RETENTION) are non-buildable → counsel.

---

## Conflict-check vs locked project decisions (run 2026-06-17, before any state was written)

Checked the handoff's requirements + decisions against `PROJECT.md`, the ROADMAP, and Phase 10's locked
`10-CONTEXT.md` decisions (D-01..D-23) + `10-SPEC.md`.

**No BLOCKERs.** The handoff targets Phase 11 (which exists in the ROADMAP) and shares Phase 10's stack
(NestJS + Python + Postgres); Phase 10 *deliberately* deferred security to Phase 11, so the SR-set
contradicts no locked Phase-10 decision. Three warnings + two info items stand:

- **[WARNING] "MVP" is overloaded.** The handoff's SR-01..SR-20 are scoped to its *"Stage 2 — MVP."* That
  is **not** Phase 10 (internal-testing fidelity, security deferred) — it maps to **Phase 11** (the secure
  beta/MVP). Recorded so Phase 10 is not misread as non-compliant.
- **[WARNING] OCR path diverged from what Phase 10 built.** Phase 10 shipped a local scanned-OCR path
  (opendataloader **EasyOCR** hybrid, confirmed offline in 10-19; D-10/D-11/D-12). The CISO bake-off
  (file `09`) **flipped that** — chose **RapidOCR + direct native-table extraction**, deferred the OCR
  scanned-path build to **post-MVP**, and requires the secure MVP to **REJECT** hybrid/image docs per-page
  (SR-17), not OCR them. Phase 10's local OCR is acceptable at internal-testing fidelity; **Phase 11 layers
  SR-17 (per-page provenance + document-level reject)** and the future OCR engine choice over it.
- **[WARNING] Field-set / PII posture is gated.** SR-12 (field minimization) + SR-13 (detect-and-drop) +
  GATE-FIELDS require the extracted field set to be ratified and individual identifiers (SSN/PAN/sole-prop
  names) minimized. This directly constrains the **Phase 10.5 §9 identity** work: 10.5 builds identity
  matching on **synthetic** fixtures (D-23 holds); the field set must clear GATE-FIELDS + SR-12/13
  minimization **before any real data** (Phase 11).
- **[INFO→ACTION]** Decision-entangled use → fair-lending + consent + fraud-retention counsel gates →
  routed to counsel (above).
- **[INFO]** Handoff drafts `03`/`04` are superseded — not referenced anywhere in plan state.

---

## Functional vs hardening boundary (Phase 10.5 ↔ Phase 11)

The handoff's SHARED computation spec (§1–14) is the **functional** inventory; the SR-set is the
**security** overlay. They split cleanly:

| Concern | Owner |
|---|---|
| §1–§14 deterministic scrub computations (incl. the §1/§8/§9/§10-statistical/§11/§12 gaps) | **Phase 10.5** (synthetic data) |
| SR-12 / SR-13 / SR-14 PII minimization + detect-and-drop + output-min over the §1/§9 field set | **Phase 11** |
| SR-15 / SR-16 BOLA + scrub-PDF egress control over §14 outputs | **Phase 11** |
| SR-17 per-page provenance + hybrid/image document-level reject (vs Phase 10's "OCR locally") | **Phase 11** |
| SR-18 / SR-19 reconciliation-integrity invariant + self-validated CORE harness over §2/§10 | **Phase 11** (Phase 10 has the $0.01 recon gate; the bucket-2 invariant + harness self-validation are the hardening) |
| SR-01..SR-10, SR-20 sandbox / screening / deletion / SBOM / encryption / merge-ready output | **Phase 11** |
| Outcome-trained default-probability risk score | **Phase 3 modeling** (out of both) |

---

## Next

`/gsd:spec-phase 11` (input is now anchored) → `/gsd:discuss-phase 11` → `/gsd:plan-phase 11` →
`/gsd:execute-phase 11` → `/gsd:secure-phase 11` (maps T-NN mitigations to code). Resolve the three
counsel gates (GATE-D1-USE / GATE-CONSENT / GATE-FRAUD-RETENTION) before the build commits to them.

**Depends on:** Phase 10 (functional MVP) + Phase 10.5 (deterministic-scrub completion).
