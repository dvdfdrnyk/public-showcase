"""Synthetic, test-only fixture corpora for Phase 10 (SUS).

EVERYTHING under this package is SYNTHETIC and TEST-ONLY (D-23). No real bank-statement
data, no real PII (SSNs, EINs, account numbers, names), and no real MCA funder/lender brand
names ever live here. The values are obviously-fake-but-well-formed so the parsing/recon/
scrub/matching code can be exercised deterministically without touching real merchant data.

These fixtures MUST NOT carry into Phase 11 (D-15/D-23) — the funder-signature starter list
and seed deals are mock scaffolding for the internal-testing fidelity Phase 10 ships at.

Modules:
- synthetic_statements: canonical OFX/STMTTRN-shaped statement builders (clean / injected
  discrepancy / scanned / unparseable marker).
- selling_states: the five SPEC req-15 anchor-state corpora (recon_failure, fraud_flag,
  disqualification, duplicate_guard, multi_offer).
- funder_signatures: the synthetic test-only funder-signature starter dictionary (D-15).
"""
