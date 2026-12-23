"""Fraud signals (req 8) — named flags, not a score.

``signals.fraud_signals`` produces ``{name, detail, severity}`` flags: pdf_metadata_modified,
reconciliation_break, font_inconsistency, missing_month. A named flag with a human-readable
detail keeps the basis explainable (no opaque numeric score).
"""
