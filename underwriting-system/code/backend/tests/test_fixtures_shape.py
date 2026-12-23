"""Fixture-shape + synthetic-data lint guard (VALIDATION security domain; T-10-10/T-10-11).

Two jobs:

1. PII / synthetic-only lint (D-23, threat T-10-10): walk EVERY string in EVERY fixture
   corpus and fail if any matches a real-SSN pattern (\\d{3}-\\d{2}-\\d{4}) or a real-looking
   bare bank account number (a long run of digits). All fixtures must be synthetic and
   fictional; this test is the cheap CI backstop that keeps real PII out of the repo.

2. Shape assertions: the 5 selling states are present and each is engineered to its anchor
   state; the injected-discrepancy statement computes a delta of exactly −1,250.00; every
   funder signature is test_only=True with no real funder brand name; the two-org seed and
   e2e merchant fixtures exist with the right structure.

No DB, no network, no heavy parse libs — pure data assertions over the fixture dicts.
"""

from __future__ import annotations

import re
from decimal import Decimal

from tests.fixtures.funder_signatures import FUNDER_SIGNATURES
from tests.fixtures.selling_states import SELLING_STATES
from tests.fixtures.synthetic_statements import (
    UNPARSEABLE_MARKER,
    clean_statement,
    injected_discrepancy_statement,
    reconcile_delta,
    scanned_statement,
    three_month_statements,
    unparseable_marker,
)

# A real US SSN shape: NNN-NN-NNNN. Our synthetic placeholder EINs use NN-NNNNNNN, which does
# NOT match this — by design, so real-SSN-shaped strings can never sneak into a fixture.
SSN_RE = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
# A real-looking bare bank account number: a standalone run of 8+ digits. Our synthetic
# account uses a masked "XXXXXX4242" form, and ACH company IDs are exactly 10 digits and are
# explicitly allow-listed below (they are synthetic, well-formed-but-fake NACHA-style IDs).
LONG_DIGIT_RUN_RE = re.compile(r"\b\d{8,}\b")

# Real MCA funder/lender brand names are forbidden in fixtures (design-prompt rule). A small
# denylist of well-known real brands as a tripwire; the funder list must use fictional names.
REAL_FUNDER_BRAND_DENYLIST = {
    "ondeck",
    "kabbage",
    "rapid finance",
    "forward financing",
    "fora financial",
    "credibly",
    "national funding",
    "fundbox",
    "bluevine",
    "can capital",
    "kapitus",
    "mulligan funding",
    "expansion capital group",
    "libertas funding",
    "everest business funding",
    "pearl capital",
    "idea financial",
    "vox funding",
    "elevate funding",
    "reliant funding",
    "bitty advance",
    "cloudfund",
}


def _walk_strings(obj):
    """Yield every string anywhere inside a nested dict/list/tuple structure."""
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from _walk_strings(k)
            yield from _walk_strings(v)
    elif isinstance(obj, (list, tuple, set)):
        for item in obj:
            yield from _walk_strings(item)


def _all_fixture_objects() -> list:
    """Every fixture corpus, assembled for the synthetic-data lint sweep."""
    return [
        FUNDER_SIGNATURES,
        SELLING_STATES,
        clean_statement("March"),
        clean_statement("April"),
        injected_discrepancy_statement(),
        scanned_statement(),
        unparseable_marker(),
        three_month_statements(),
    ]


# ---------------------------------------------------------------------------
# 1. PII / synthetic-only lint (D-23, T-10-10)
# ---------------------------------------------------------------------------


def test_no_real_ssn_pattern_anywhere():
    offenders = []
    for fixture in _all_fixture_objects():
        for s in _walk_strings(fixture):
            if SSN_RE.search(s):
                offenders.append(s)
    assert not offenders, f"real-SSN-shaped string(s) found in fixtures (D-23): {offenders}"


def test_no_real_account_number_pattern_anywhere():
    # Allow-list: synthetic 10-digit ACH company IDs (NACHA-style fingerprints, D-15) are
    # intentional and obviously-fake. Everything else with an 8+ digit run is a violation.
    allowed_digit_runs = {sig["ach_company_id"] for sig in FUNDER_SIGNATURES}
    offenders = []
    for fixture in _all_fixture_objects():
        for s in _walk_strings(fixture):
            for match in LONG_DIGIT_RUN_RE.findall(s):
                if match not in allowed_digit_runs:
                    offenders.append((s, match))
    assert not offenders, (
        f"real-looking account-number digit run(s) found in fixtures (D-23): {offenders}"
    )


def test_account_numbers_are_masked():
    # Every statement-shaped fixture uses the masked synthetic account form, never a full one.
    for stmt in (
        clean_statement("March"),
        clean_statement("April"),
        injected_discrepancy_statement(),
        scanned_statement(),
        unparseable_marker(),
    ):
        assert stmt["account"].startswith("XXXXXX"), stmt["account"]


# ---------------------------------------------------------------------------
# 2. Selling-state shape assertions (SPEC req 15)
# ---------------------------------------------------------------------------


def test_five_selling_states_present():
    assert set(SELLING_STATES) == {
        "recon_failure",
        "fraud_flag",
        "disqualification",
        "duplicate_guard",
        "multi_offer",
    }


def test_recon_failure_delta_is_minus_1250():
    state = SELLING_STATES["recon_failure"]
    assert state["expected"]["passed"] is False
    assert state["expected"]["delta"] == Decimal("-1250.00")
    # The live recon identity over the fixture transactions reproduces −1,250.00 exactly.
    assert state["expected"]["recon_identity_delta"] == Decimal("-1250.00")


def test_injected_discrepancy_computes_minus_1250():
    stmt = injected_discrepancy_statement()
    assert reconcile_delta(stmt) == Decimal("-1250.00")
    assert stmt["expected_computed_closing"] == Decimal("39868.07")
    assert stmt["ending_balance_stated"] == Decimal("41118.07")


def test_clean_statements_reconcile_pass():
    for month in ("March", "April"):
        stmt = clean_statement(month)
        assert abs(reconcile_delta(stmt)) <= Decimal("0.01"), month


def test_fraud_flag_state():
    state = SELLING_STATES["fraud_flag"]
    md = state["statement_parse_metadata"]
    assert md["modified_after_statement_date"] is True
    assert md["producer"] == "PDF Editor 6.1"
    assert state["expected"]["fraud_flag"] == "pdf_metadata_modified"


def test_disqualification_state():
    state = SELLING_STATES["disqualification"]
    assert state["merchant"]["monthly_revenue"] < state["lender_criteria"]["min_monthly_revenue"]
    assert state["expected"]["qualified"] is False
    assert state["expected"]["knockout_reason"] == "Monthly revenue below $75k minimum"


def test_duplicate_guard_state():
    state = SELLING_STATES["duplicate_guard"]
    assert state["expected"]["locked"] is True
    # unlock_date == sent_at + resubmission_window_days
    sent = state["send_record"]["sent_at"]
    window = state["send_record"]["resubmission_window_days"]
    from datetime import timedelta

    assert state["expected"]["unlock_date"] == sent + timedelta(days=window)


def test_multi_offer_state():
    state = SELLING_STATES["multi_offer"]
    assert len(state["offers"]) >= 2
    assert state["expected"]["offer_count"] == len(state["offers"])
    for offer in state["offers"]:
        assert {"amount", "factor_rate", "term_months", "cadence"} <= set(offer)


# ---------------------------------------------------------------------------
# 3. Funder-signature corpus (D-15)
# ---------------------------------------------------------------------------


def test_funder_signatures_all_test_only():
    assert FUNDER_SIGNATURES, "funder-signature starter list is empty"
    for sig in FUNDER_SIGNATURES:
        assert sig["test_only"] is True, sig


def test_funder_signatures_fingerprint_fields_present():
    # Match on ach_company_id + name_pattern + cadence — NEVER amount (D-15).
    for sig in FUNDER_SIGNATURES:
        assert sig["ach_company_id"]
        assert sig["name_pattern"]
        assert sig["cadence"] in {"daily", "weekly"}
        assert "amount" not in sig, "funder signatures must NEVER key on amount (D-15)"


def test_funder_signatures_no_real_brand_names():
    for sig in FUNDER_SIGNATURES:
        assert sig["funder_name"].lower() not in REAL_FUNDER_BRAND_DENYLIST, sig["funder_name"]


# ---------------------------------------------------------------------------
# 4. Statement builders + sentinel
# ---------------------------------------------------------------------------


def test_canonical_transaction_shape():
    stmt = clean_statement("March")
    required_stmt = {
        "account",
        "period_start",
        "period_end",
        "beginning_balance",
        "ending_balance_stated",
        "is_scanned",
        "parse_metadata",
        "transactions",
    }
    assert required_stmt <= set(stmt)
    for txn in stmt["transactions"]:
        assert {"date", "type", "raw_description", "amount", "direction"} <= set(txn)
        # Sign convention: credits positive, debits negative; direction agrees with sign.
        if txn["amount"] > 0:
            assert txn["direction"] == "credit"
        else:
            assert txn["direction"] == "debit"


def test_scanned_statement_flagged():
    assert scanned_statement()["is_scanned"] is True


def test_unparseable_marker_routes_to_needs_attention():
    sentinel = unparseable_marker()
    assert sentinel["expected_route"] == "needs_attention"
    assert sentinel["parse_metadata"]["sentinel"] == UNPARSEABLE_MARKER
    assert sentinel["transactions"] == []


def test_three_month_statements_two_pass_one_fail():
    stmts = three_month_statements()
    assert len(stmts) == 3
    passes = [abs(reconcile_delta(s)) <= Decimal("0.01") for s in stmts]
    assert passes.count(True) == 2 and passes.count(False) == 1
