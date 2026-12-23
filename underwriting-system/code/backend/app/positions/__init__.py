"""Existing-position ("stacking") detection (D-15).

``detect`` fingerprints recurring MCA debits against a synthetic/test-only funder-signature
dictionary on STABLE fields — ACH Company ID, description name-pattern, and cadence — and NEVER
on amount (funders deliberately vary the debit). Each match is emitted as a "detected, review"
position (D-16) carrying the funder guess, cadence, an estimated payment (estimation only), the
estimated combined burden, and the fingerprint evidence.
"""
