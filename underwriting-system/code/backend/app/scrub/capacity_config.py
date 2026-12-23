"""The SINGLE worker-tier §12 house advance band (D-10).

This module is the one authoritative worker-tier home for the §12 generic supportable-advance
band. The api-tier mirror is ``api/src/matching/scoring.config.ts`` (it holds the per-lender
advance multiple AND the api copy of this band for the api-side per-lender computation); keep the
two in sync, and treat that file as the api-tier mirror of THIS file. Do NOT define the band
anywhere else worker-side -- not in ``scrub/capacity.py``, not in ``fraud/config.py`` (that
module is §10 thresholds only), and not in the ``obligations/`` package. One authoritative home
per tier, mirroring the scoring.config.ts single-source discipline.

``scrub/capacity.py`` READS these values; it does not redefine them.
"""

from __future__ import annotations

from decimal import Decimal

# HOUSE_ADVANCE_BAND_LOW / _HIGH: the generic supportable-advance band as a multiple of true
# monthly revenue. PROVISIONAL -- these are illustrative house defaults (RESEARCH A4); they are
# expected to be re-tuned once outcome data exists, and a per-lender advance multiple (api-tier)
# overrides them per deal. They live here ONCE so the figure traces to a single named tunable.
#
#   HOUSE_ADVANCE_BAND_LOW  = 0.8x revenue -- the conservative low end of a one-month-revenue-ish
#                             advance (PROVISIONAL).
#   HOUSE_ADVANCE_BAND_HIGH = 1.5x revenue -- the aggressive high end (PROVISIONAL).
HOUSE_ADVANCE_BAND_LOW = Decimal("0.8")
HOUSE_ADVANCE_BAND_HIGH = Decimal("1.5")
