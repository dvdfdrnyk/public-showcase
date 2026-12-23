"""§10 statistical-fraud thresholds — the SINGLE SOURCE OF TRUTH (D-10).

This module is the Python analog of the api's ``scoring.config.ts`` single-source pattern:
every §10 statistical-signal tunable lives here ONCE so a threshold can be changed in exactly
one place and the change flips the flag outcome on the same fixture (REQ-5 acceptance). The
signal functions in ``app.fraud.signals`` read these constants (imported as ``cfg``) and NEVER
inline a threshold number.

PROVISIONAL thresholds, NOT in-app editable in 10.5 (D-10); calibration deferred (post-volume).
The defaults below are first-cut provisional values chosen from the §10 RESEARCH open questions;
they are intentionally conservative (a §10 flag is advisory and never blocks parsing, so a false
positive costs a reviewer a glance, not a rejected deal). Each carries a one-line rationale.

DETERMINISM (D-15): every value is a ``Decimal`` or ``int`` constant — no float arithmetic
intent anywhere, so the Benford / rounding math stays exact. The Benford test is hand-rolled in
``Decimal`` (the expected first-digit frequencies are constants log10(1+1/d) and the MAD is pure
Decimal arithmetic) so NO third-party statistics package is imported; pulling in a stats library
would be an unjustified dependency for a closed-form test.
"""

from __future__ import annotations

from decimal import Decimal

# --- Benford leading-digit deviation -----------------------------------------------------------

# Provisional 100. Benford's law is a LARGE-sample tool (RESEARCH A1): below this the observed
# first-digit distribution is too noisy to judge conformity, so the signal emits a low-confidence
# info flag (surfacing the actual sample count) rather than a misleading deviation/clean verdict.
# 100 is the minimum the §10 ground-truth corpus (statistical_statements.py, plan 10.5-01) is
# authored against — its 120-amount tampered fixture must clear the bar and fire the deviation,
# while a thin slice of it stays low-confidence (so the determinism contract holds either way).
BENFORD_MIN_SAMPLE: int = 100

# Provisional MAD (mean absolute deviation) conformity bound (RESEARCH A2). The observed vs
# expected first-digit-frequency MAD is compared to this; above it the distribution is judged a
# material departure from Benford and a ``benford_deviation`` warning fires. Nigrini's commonly
# cited "nonconformity" band for first-digit MAD begins around 0.015; we set a deliberately loose
# provisional bound so only a GROSS departure (a fabricated high-digit-heavy ledger) trips it.
BENFORD_MAD_THRESHOLD: Decimal = Decimal("0.015")

# Which transaction amounts feed the leading-digit test (RESEARCH A3). "deposits" restricts the
# sample to credit (positive) amounts — the inflows a fabricated revenue ledger pads — which is
# the §10 fraud surface of interest; "all" would pool debits in and dilute the signal. Documented
# choice: deposits-only. The magnitude (abs) of each selected amount supplies the leading digit.
BENFORD_SET: str = "deposits"

# --- Rounding-anomaly clustering ---------------------------------------------------------------

# What counts as a "round number": an amount that is an exact multiple of this unit. Real deposits
# land on arbitrary cents; a fabricated ledger clusters on whole hundreds. Decimal so the
# multiple test (amount % ROUNDING_UNIT == 0) is exact.
ROUNDING_UNIT: Decimal = Decimal("100")

# Provisional fraction: when MORE than this share of the sampled amounts are exact multiples of
# ROUNDING_UNIT, the ``rounding_anomaly`` flag fires. A genuine statement has only an occasional
# round figure; an improbable cluster (here > 50%) is the tell. Strictly-greater-than comparison.
ROUNDING_CLUSTER_PCT: Decimal = Decimal("0.5")

# --- Cross-month template reuse ----------------------------------------------------------------

# How many of a deal's statements must share a byte-identical structural fingerprint (producer +
# page count + dominant font + element-count bucket) before ``template_reuse`` fires. Provisional
# 2: two months that should be independently produced sharing an improbably-identical fingerprint
# is the born-digital analog of "identical scanned statements" (D-11). Same-bank statements
# legitimately share STRUCTURE, so this signal is lower severity (info) — a review prompt, not an
# accusation.
TEMPLATE_FINGERPRINT_MIN_MATCHES: int = 2
