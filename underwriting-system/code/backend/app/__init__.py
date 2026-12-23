"""Standard Underwriting System - document-processing backend (Phase 10 scaffold).

Pipeline stages (from the product feature list, section 3):

  parsing/        Tier 0 classification (digital-native vs scanned, bank id), Tier 1 per-bank
                  template parsers, Tier 2 generic OCR/VLM extraction
  schema/         the canonical statement schema (account, period, beginning/ending balances,
                  transactions, parse metadata)
  reconciliation/ per-month: beginning + credits - debits vs stated ending, $0.01 tolerance
  fraud/          PDF-metadata, reconciliation-break, missing-month, font-inconsistency signals
  scrub/          derived metrics, existing-position detection, the explanation layer
  db/             multi-tenant persistence (Postgres), org-scoped, no cross-tenant reads

The web framework and parsing/OCR libraries are spec/build decisions; this package is a stub.
Handles merchant PII + bank-statement data. Never touches funds.
"""
