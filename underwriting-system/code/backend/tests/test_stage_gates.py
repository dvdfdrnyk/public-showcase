"""The per-stage gates are INDEPENDENT: a broken stage fails ONLY its own gate (SPEC req 16).

Req 16 mandates six per-stage gates, each reporting pass/fail independently — so a single stage
silently regressing is caught in isolation (T-10-67), never masked by a neighbour or cascading
into a false multi-stage failure. This module proves that property directly: for EACH stage it
feeds (1) a GOOD artifact (all six gates green) and (2) a DELIBERATELY BROKEN artifact for that
ONE stage, then asserts ONLY that stage's gate flips to fail while the other five stay green.

The gates are PURE functions over their own stage artifact, so this is a fast unit suite needing
NO Java / opendataloader / DB.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.schema.canonical import CanonicalStatement, CanonicalTransaction, ParseMetadata
from tests.gates.stage_gates import (
    STAGE_GATES,
    match_gate,
    package_gate,
    parse_gate,
    recon_gate,
    scrub_gate,
    track_gate,
)

# A tiny valid PDF stand-in: the gate only checks the %PDF magic header + a hash, not the body.
_GOOD_PDF = b"%PDF-1.4\n%%EOF\n"


def _good_canonical() -> CanonicalStatement:
    return CanonicalStatement(
        account="XXXXXX4242",
        period_start=date(2026, 3, 1),
        period_end=date(2026, 3, 31),
        beginning_balance=Decimal("1000.00"),
        ending_balance_stated=Decimal("1500.00"),
        bank_guess="Synthetic National Bank",
        is_scanned=False,
        transactions=[
            CanonicalTransaction(
                date=date(2026, 3, 5),
                type="DEP",
                raw_description="MOBILE DEPOSIT",
                amount=Decimal("500.00"),
                direction="credit",
            )
        ],
        parse_metadata=ParseMetadata(
            path="synthetic/march.pdf",
            parser_version="opendataloader-pdf@2.4.7",
            latency_ms=200,
            resource_proxy={"pages": 1},
            warnings=[],
        ),
    )


def _good_recon() -> list[dict]:
    return [
        {
            "computed_closing": Decimal("1500.00"),
            "stated_closing": Decimal("1500.00"),
            "delta": Decimal("0.00"),
            "passed": True,
            "inputs": {"opening": Decimal("1000.00"), "credits": Decimal("500.00"), "debits": Decimal("0.00")},
        }
    ]


def _good_scrub() -> list[dict]:
    names = [
        "true_revenue",
        "average_daily_balance",
        "negative_days",
        "nsf_count",
        "deposit_count",
        "deposit_consistency",
        "month_over_month_trend",
    ]
    return [
        {"name": n, "value": {"value": "1", "basis": f"basis for {n}"}, "inputs": {"source": "txns"}}
        for n in names
    ]


def _good_match() -> list[dict]:
    return [
        {"lender_name": "Roomy Capital LLC", "qualified": True, "fit_score": 80, "knockout_reason": None},
        {
            "lender_name": "Fallowmere Capital Partners",
            "qualified": False,
            "fit_score": None,
            "knockout_reason": "Monthly revenue below $75k minimum",
        },
    ]


def _good_package() -> dict:
    return {"summary_pdf_bytes": _GOOD_PDF, "contents_hash": "abc123"}


def _good_track() -> list[dict]:
    return [
        {"event_type": "sent", "lender_name": "Basalt Cove Funding"},
        {
            "event_type": "offer",
            "lender_name": "Basalt Cove Funding",
            "amount": 50000,
            "factor_rate": 1.28,
            "term_months": 10,
            "cadence": "weekly",
        },
    ]


def _all_good_artifacts() -> dict:
    return {
        "parse": _good_canonical(),
        "recon": _good_recon(),
        "scrub": _good_scrub(),
        "match": _good_match(),
        "package": _good_package(),
        "track": _good_track(),
    }


def test_all_gates_pass_on_good_artifacts() -> None:
    """Sanity: every gate reports pass when its stage produced a good artifact."""
    artifacts = _all_good_artifacts()
    for stage, gate in STAGE_GATES.items():
        result = gate(artifacts[stage])
        assert result.passed, f"{stage} gate should pass on a good artifact: {result.reasons}"


# A deliberately BROKEN artifact per stage. Each breaks ONLY its own stage's contract.
def _broken_artifacts() -> dict:
    # parse: a zero-transaction canonical (the Needs-Attention sentinel shape) -> parse gate fails.
    broken_canonical = _good_canonical()
    broken_canonical = broken_canonical.model_copy(update={"transactions": []})

    # recon: a month missing its explanation inputs -> recon gate fails.
    broken_recon = [{"passed": True, "delta": Decimal("0.00")}]  # no "inputs"

    # scrub: a metric reduced to a bare number (no {value, basis}, no inputs) -> scrub gate fails.
    broken_scrub = _good_scrub()
    broken_scrub[0] = {"name": "true_revenue", "value": 12345}  # bare number, no basis/inputs

    # match: only disqualified lenders (no qualified) -> match gate fails.
    broken_match = [
        {
            "lender_name": "Strict Funding Inc",
            "qualified": False,
            "fit_score": None,
            "knockout_reason": "Monthly revenue below $75k minimum",
        }
    ]

    # package: no summary PDF generated -> package gate fails.
    broken_package = {"summary_pdf_bytes": None, "contents_hash": "abc123"}

    # track: a timeline with a send but NO logged offer -> track gate fails.
    broken_track = [{"event_type": "sent", "lender_name": "Basalt Cove Funding"}]

    return {
        "parse": broken_canonical,
        "recon": broken_recon,
        "scrub": broken_scrub,
        "match": broken_match,
        "package": broken_package,
        "track": broken_track,
    }


def test_a_broken_stage_fails_only_its_own_gate() -> None:
    """For each stage: break ONLY that stage's artifact; ONLY that gate fails, the other five pass.

    This is the independence property req 16 demands (T-10-67): a regression in one stage is
    localized to its own gate and never cascades to or is masked by another stage's gate.
    """
    good = _all_good_artifacts()
    broken = _broken_artifacts()

    for broken_stage in STAGE_GATES:
        # Build the artifact set with EXACTLY ONE stage broken.
        artifacts = dict(good)
        artifacts[broken_stage] = broken[broken_stage]

        for stage, gate in STAGE_GATES.items():
            result = gate(artifacts[stage])
            if stage == broken_stage:
                assert not result.passed, (
                    f"breaking {broken_stage} should fail the {stage} gate but it passed"
                )
                assert result.reasons, f"{stage} gate failed without a reason"
            else:
                assert result.passed, (
                    f"breaking {broken_stage} must NOT fail the independent {stage} gate "
                    f"(it reported: {result.reasons})"
                )


def test_each_gate_explains_its_failure() -> None:
    """A failing gate carries a human-readable reason (the explanation discipline)."""
    assert parse_gate("not a canonical").reasons
    assert recon_gate([]).reasons
    assert scrub_gate([]).reasons
    assert match_gate([]).reasons
    assert package_gate({}).reasons
    assert track_gate([]).reasons
