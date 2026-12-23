"""The five SPEC req-15 "selling-state" anchor corpora (synthetic, test-only, D-23).

`SELLING_STATES` is a dict keyed by the five anchor states the SPEC's acceptance gate
demands, each a structured payload engineered to trigger EXACTLY ONE state. Every later
worker / API / FE plan asserts against these. All data is synthetic and fictional.

Keys:
    recon_failure   — (a) reconciliation failure WITH the math visible (the May fixture).
    fraud_flag      — (b) a fraud flag from PDF metadata (modified-after-date + editor).
    disqualification— (c) a plain-English knockout (monthly revenue below the lender floor).
    duplicate_guard — (d) a lender locked for a merchant inside the resubmission window.
    multi_offer     — (e) >=2 offers compared side by side (amount/factor/term/cadence).
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from tests.fixtures.synthetic_statements import (
    injected_discrepancy_statement,
    reconcile_delta,
)


def _dt(year: int, month: int, day: int) -> datetime:
    return datetime(year, month, day, tzinfo=timezone.utc)


# --- (a) Reconciliation failure with the math visible -----------------------
# The May injected-discrepancy statement: computed 39,868.07 vs stated 41,118.07 → −1,250.00.
_recon_stmt = injected_discrepancy_statement()
_recon_failure = {
    "anchor_state": "recon_failure",
    "statement": _recon_stmt,
    "expected": {
        "passed": False,
        "computed_closing": _recon_stmt["expected_computed_closing"],  # Decimal("39868.07")
        "stated_closing": _recon_stmt["ending_balance_stated"],        # Decimal("41118.07")
        "delta": _recon_stmt["expected_delta"],                        # Decimal("-1250.00")
        # Sanity: the live recon identity over the fixture txns reproduces the delta.
        "recon_identity_delta": reconcile_delta(_recon_stmt),
    },
}


# --- (b) Fraud flag ---------------------------------------------------------
# PDF metadata says the file was modified after the statement date by a PDF editor → flag.
_fraud_flag = {
    "anchor_state": "fraud_flag",
    "statement_parse_metadata": {
        "path": "synthetic/tampered_may.pdf",
        "producer": "PDF Editor 6.1",
        "statement_date": "2026-05-31",
        "file_modified_date": "2026-06-03",
        "modified_after_statement_date": True,
    },
    "expected": {
        "fraud_flag": "pdf_metadata_modified",
        # The Warning-panel copy the design-prompt screen 4 renders (sentence case, no em dash).
        "reason": (
            "PDF metadata: file modified after statement date, "
            "producer 'PDF Editor 6.1'. Manual review recommended."
        ),
        "severity": "warning",
    },
}


# --- (c) Plain-English disqualification -------------------------------------
# A merchant whose monthly revenue is below the lender's $75k floor → knockout.
_disqualification = {
    "anchor_state": "disqualification",
    "merchant": {
        "legal_name": "Northgate Provisions LLC",
        "monthly_revenue": Decimal("61200.00"),  # below the floor
        "industry_naics": "722511",  # full-service restaurants (synthetic)
        "existing_positions": 1,
    },
    "lender_criteria": {
        "lender_name": "Fallowmere Capital Partners",
        "min_monthly_revenue": Decimal("75000.00"),
        "restricted_industries": [],
        "max_existing_positions": 3,
    },
    "expected": {
        "qualified": False,
        "knockout_reason": "Monthly revenue below $75k minimum",
        "failed_criterion": "min_monthly_revenue",
    },
}


# --- (d) Duplicate-submission guard -----------------------------------------
# A prior send record for (merchant, lender) inside the resubmission window → locked with an
# unlock date. Mirrors design-prompt screen 6: "Received this file 5/22, window opens 6/21."
_duplicate_guard = {
    "anchor_state": "duplicate_guard",
    "send_record": {
        "merchant_legal_name": "Northgate Provisions LLC",
        "lender_name": "Basalt Cove Funding",
        "sent_at": _dt(2026, 5, 22),
        "resubmission_window_days": 30,
    },
    "as_of": _dt(2026, 5, 28),
    "expected": {
        "locked": True,
        "unlock_date": _dt(2026, 6, 21),  # sent_at + 30 days
        "reason": "Received this file 5/22, resubmission window opens 6/21.",
    },
}


# --- (e) Multi-offer comparison ---------------------------------------------
# >=2 logged offers compared side by side (amount / factor / term / cadence). Numbers anchor
# to design-prompt screen 9: 45k/1.32/8mo/daily, 50k/1.28/10mo/weekly, 40k/1.35/6mo/daily.
_multi_offer = {
    "anchor_state": "multi_offer",
    "merchant_legal_name": "Northgate Provisions LLC",
    "offers": [
        {
            "lender_name": "Fallowmere Capital Partners",
            "amount": Decimal("45000.00"),
            "factor_rate": Decimal("1.32"),
            "term_months": 8,
            "cadence": "daily",
        },
        {
            "lender_name": "Basalt Cove Funding",
            "amount": Decimal("50000.00"),
            "factor_rate": Decimal("1.28"),
            "term_months": 10,
            "cadence": "weekly",
        },
        {
            "lender_name": "Beacon Mercantile Group",
            "amount": Decimal("40000.00"),
            "factor_rate": Decimal("1.35"),
            "term_months": 6,
            "cadence": "daily",
        },
    ],
    "expected": {
        "offer_count": 3,
        # Best offer = LOWEST FACTOR RATE (owner-CONFIRMED v1, review closed 2026-06-12):
        # Basalt Cove at 1.28 beats Fallowmere 1.32 and Beacon 1.35. (Tiebreak chain: factor
        # rate -> total payback -> term -> id.) The API also returns best_offer_criterion =
        # "lowest_factor_rate" (drives the screen-9 label). Per-org customizable weighting is
        # deferred to Phase 11.
        "best_offer_lender": "Basalt Cove Funding",
        "best_offer_criterion": "lowest_factor_rate",
        "comparison_columns": ["amount", "factor_rate", "term_months", "cadence"],
    },
}


SELLING_STATES: dict[str, dict] = {
    "recon_failure": _recon_failure,
    "fraud_flag": _fraud_flag,
    "disqualification": _disqualification,
    "duplicate_guard": _duplicate_guard,
    "multi_offer": _multi_offer,
}
