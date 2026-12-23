"""§10 statistical-fraud ground-truth fixtures (synthetic, test-only, D-23).

REQ-5: four deterministic behavioral signals plus a clean control, each carrying its
expected firing(s) so the plan-04 worker test asserts ``computed_fires == expected.fires``:

    BENFORD_TAMPERED     -> leading-digit distribution skewed away from Benford's law, on a
                            sample at/above the configured minimum so it is NOT low-confidence.
    ROUNDING_CLUSTERED   -> an improbable cluster of round-number amounts.
    IMPOSSIBLE_BALANCE   -> a printed running balance that jumps with no corresponding
                            transaction (the recompute diverges from the printed balance_after).
    TEMPLATE_REUSED      -> three statements for ONE deal sharing an improbably-identical
                            producer + font fingerprint in parse_metadata.
    CLEAN_STATISTICAL    -> a clean control that fires NONE of the four.

DETERMINISM (D-15): every amount, date, and fingerprint is hard-coded DATA — no wall-clock
read and no randomness. The leading-digit and rounding distributions are spelled out
explicitly so the same fixture always produces the same signal outcome.

CROSS-MONTH SHAPE: ``TEMPLATE_REUSED`` (and the cross-month signals generally) carry a LIST
OF 3 statements for one deal, because the per-deal §10 compute in plan 04 runs the four
signals over ALL of a deal's reconciled statements. Each statement pins its own period-start
date as DATA (no wall-clock).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal


def _d(value: str) -> Decimal:
    return Decimal(value)


def _txn(
    day: date,
    raw_description: str,
    amount: Decimal,
    *,
    balance_after: Decimal | None = None,
) -> dict:
    """One canonical-shaped transaction (signed amount; debit negative, credit positive)."""
    return {
        "date": day,
        "type": "CREDIT" if amount > 0 else "DEBIT",
        "raw_description": raw_description,
        "amount": amount,
        "direction": "credit" if amount > 0 else "debit",
        "balance_after": balance_after,
        "external_id": None,
        "ach_company_id": None,
    }


# ---------------------------------------------------------------------------
# BENFORD_TAMPERED — leading digits skewed away from Benford (sample >= min).
# ---------------------------------------------------------------------------
# Benford's law expects leading digit 1 ~30.1%, 2 ~17.6%, ... 9 ~4.6%. A fabricated ledger
# over-represents the high digits. We hard-code 120 credit amounts (>= a provisional
# BENFORD_MIN_SAMPLE of ~100, so NOT low-confidence) whose leading digit is almost always 8
# or 9 — a gross departure from the expected distribution. Amounts are deterministic.
def _benford_tampered_txns() -> list[dict]:
    txns: list[dict] = []
    # 60 amounts leading with 8, 60 leading with 9 — flat where Benford expects a steep decay.
    for i in range(60):
        cents = f"{i % 100:02d}"
        txns.append(_txn(date(2026, 3, 1), "MOBILE DEPOSIT", _d(f"8{i % 10}.{cents}")))
    for i in range(60):
        cents = f"{i % 100:02d}"
        txns.append(_txn(date(2026, 3, 2), "MOBILE DEPOSIT", _d(f"9{i % 10}.{cents}")))
    return txns


BENFORD_TAMPERED: dict = {
    "period_start": date(2026, 3, 1),
    "period_end": date(2026, 3, 31),
    "transactions": _benford_tampered_txns(),
    "expected": {"fires": ["benford_deviation"]},
}


# ---------------------------------------------------------------------------
# ROUNDING_CLUSTERED — an improbable cluster of round-number amounts.
# ---------------------------------------------------------------------------
# Real deposits land on arbitrary cents; a fabricated ledger clusters on whole hundreds.
# Twelve credits, every one an exact multiple of 100.00 -> the rounding-anomaly flag fires.
def _rounding_clustered_txns() -> list[dict]:
    amounts = [
        "500.00", "1200.00", "800.00", "2500.00", "300.00", "1500.00",
        "700.00", "900.00", "4000.00", "600.00", "1100.00", "2000.00",
    ]
    return [
        _txn(date(2026, 4, 1 + (i % 28)), "MOBILE DEPOSIT", _d(a))
        for i, a in enumerate(amounts)
    ]


ROUNDING_CLUSTERED: dict = {
    "period_start": date(2026, 4, 1),
    "period_end": date(2026, 4, 30),
    "transactions": _rounding_clustered_txns(),
    "expected": {"fires": ["rounding_anomaly"]},
}


# ---------------------------------------------------------------------------
# IMPOSSIBLE_BALANCE — a printed running balance that jumps with no transaction.
# ---------------------------------------------------------------------------
# The recompute (opening + Σ signed amount) is carried forward per transaction and compared
# to the printed `balance_after`. Here the printed balance on day 3 jumps +5,000 with NO
# corresponding transaction amount -> the recompute diverges -> impossible_sequence fires.
def _impossible_balance() -> dict:
    opening = _d("10000.00")
    txns = [
        # day 1: +2,000 deposit. computed 12,000; printed 12,000 (matches).
        _txn(date(2026, 5, 1), "MOBILE DEPOSIT", _d("2000.00"), balance_after=_d("12000.00")),
        # day 2: -1,000 debit. computed 11,000; printed 11,000 (matches).
        _txn(date(2026, 5, 2), "VENDOR PAYMENT", _d("-1000.00"), balance_after=_d("11000.00")),
        # day 3: +500 deposit. computed 11,500 BUT printed 16,500 -> +5,000 phantom jump.
        _txn(date(2026, 5, 3), "MOBILE DEPOSIT", _d("500.00"), balance_after=_d("16500.00")),
    ]
    return {"opening": opening, "transactions": txns}


_impossible = _impossible_balance()
IMPOSSIBLE_BALANCE: dict = {
    "period_start": date(2026, 5, 1),
    "period_end": date(2026, 5, 31),
    "beginning_balance": _impossible["opening"],
    "transactions": _impossible["transactions"],
    "expected": {
        "fires": ["impossible_sequence"],
        # The FIRST divergent printed day the recompute localizes (running_balance.first_break).
        "first_break": date(2026, 5, 3),
    },
}


# ---------------------------------------------------------------------------
# TEMPLATE_REUSED — 3 statements for ONE deal, identical producer + font fingerprint.
# ---------------------------------------------------------------------------
# The born-digital analog of "identical scanned statements" (D-11): three months that should
# be independently produced share a byte-identical producer string AND font fingerprint. The
# per-deal §10 compute runs over the LIST of 3 statements for the deal.
_SHARED_FINGERPRINT = {
    "producer": "LedgerForge 3.2 (build 8841)",
    "font_elements": ["Helvetica:9", "Helvetica-Bold:11", "Courier:8"],
}


def _template_statement(period_start: date, period_end: date) -> dict:
    return {
        "period_start": period_start,
        "period_end": period_end,
        "parse_metadata": {
            "path": f"synthetic/template_{period_start.isoformat()}.pdf",
            "parser_version": "opendataloader-pdf@2.4.7",
            "latency_ms": 240,
            "resource_proxy": {"pages": 3, "peak_rss_mb": 180},
            "warnings": [],
            # The improbably-identical fingerprint shared across all three months.
            "producer": _SHARED_FINGERPRINT["producer"],
            "font_elements": list(_SHARED_FINGERPRINT["font_elements"]),
        },
    }


TEMPLATE_REUSED: dict = {
    # A LIST of 3 statements for ONE deal (the per-deal compute site runs over all of them).
    "statements": [
        _template_statement(date(2026, 3, 1), date(2026, 3, 31)),
        _template_statement(date(2026, 4, 1), date(2026, 4, 30)),
        _template_statement(date(2026, 5, 1), date(2026, 5, 31)),
    ],
    "expected": {"fires": ["template_reuse"]},
}


# ---------------------------------------------------------------------------
# CLEAN_STATISTICAL — a clean control that fires NONE of the four signals.
# ---------------------------------------------------------------------------
# Benford-plausible leading-digit spread, non-round cents, printed balances that match the
# recompute, and three months with DISTINCT producer fingerprints. Sample >= the Benford min.
def _clean_txns() -> list[dict]:
    # A leading-digit mix that roughly follows Benford (more 1s than 9s), arbitrary cents.
    amounts = [
        "118.37", "142.09", "176.55", "189.21", "203.84", "231.47",
        "267.92", "318.06", "344.71", "412.58", "489.13", "523.66",
        "118.42", "134.90", "151.28", "162.73", "201.55", "245.19",
        "289.34", "301.77", "356.40", "118.91", "133.05", "172.64",
    ]
    return [
        _txn(date(2026, 6, 1 + (i % 28)), "MOBILE DEPOSIT", _d(a))
        for i, a in enumerate(amounts)
    ]


def _clean_statements() -> list[dict]:
    producers = [
        "BankCore Statements 11.4",
        "FirstLedger PDF 7.0",
        "StatementGen 2.9",
    ]
    fonts = [
        ["Times:10", "Times-Bold:12"],
        ["Arial:9", "Arial-Bold:11", "Arial-Italic:9"],
        ["Helvetica:10", "Courier:8"],
    ]
    starts = [date(2026, 6, 1), date(2026, 7, 1), date(2026, 8, 1)]
    ends = [date(2026, 6, 30), date(2026, 7, 31), date(2026, 8, 31)]
    out: list[dict] = []
    for i in range(3):
        out.append(
            {
                "period_start": starts[i],
                "period_end": ends[i],
                "parse_metadata": {
                    "path": f"synthetic/clean_{starts[i].isoformat()}.pdf",
                    "parser_version": "opendataloader-pdf@2.4.7",
                    "latency_ms": 240,
                    "resource_proxy": {"pages": 3, "peak_rss_mb": 180},
                    "warnings": [],
                    "producer": producers[i],
                    "font_elements": fonts[i],
                },
            }
        )
    return out


CLEAN_STATISTICAL: dict = {
    "transactions": _clean_txns(),
    "statements": _clean_statements(),
    "expected": {"fires": []},
}
