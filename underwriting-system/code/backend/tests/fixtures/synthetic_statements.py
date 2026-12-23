"""Synthetic, canonical-shaped statement builders (test-only, D-23).

Builders return plain dicts in the canonical OFX/STMTTRN shape mirrored by the SQLAlchemy
models (app/db/models.py: Statement + Transaction). The canonical type itself is authored
in 10-05; here we author the DATA the type will later validate, keeping the field set
consistent with the model columns:

Statement-level (mirrors `statement` table):
    { account, period_start, period_end, beginning_balance, ending_balance_stated,
      bank_guess, is_scanned, parse_metadata, transactions: [...] }

Transaction-level (mirrors `statement_txn`, OFX/STMTTRN-shaped, signed amount):
    { date, type, raw_description, amount, direction, balance_after,
      external_id, ach_company_id }

Sign convention (OFX): CREDIT amounts are positive, DEBIT amounts are negative. The
reconciliation identity (10-RESEARCH MCA Domain Reference, req 6) is therefore:

    computed_closing = opening + Σ(amount)            # amounts already signed
    delta            = computed_closing − stated_closing
    reconciled_pass  ⟺ |delta| ≤ $0.01

All money is `Decimal` so the $0.01 recon tolerance stays exact. All names, account
numbers, and ACH company IDs are obviously-fake-but-well-formed synthetic values.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

# A synthetic, well-formed-but-fake masked account number (NOT a real account). The shape
# test asserts no real-looking full account/SSN patterns appear in any fixture string.
SYNTHETIC_ACCOUNT = "XXXXXX4242"


def _d(value: str) -> Decimal:
    return Decimal(value)


def _dt(year: int, month: int, day: int) -> datetime:
    return datetime(year, month, day, tzinfo=timezone.utc)


def _txn(
    date: datetime,
    type_: str,
    raw_description: str,
    amount: Decimal,
    *,
    balance_after: Decimal | None = None,
    external_id: str | None = None,
    ach_company_id: str | None = None,
) -> dict:
    """One canonical transaction. `amount` is signed (debit negative, credit positive)."""
    return {
        "date": date,
        "type": type_,
        "raw_description": raw_description,
        "amount": amount,
        "direction": "credit" if amount > 0 else "debit",
        "balance_after": balance_after,
        "external_id": external_id,
        "ach_company_id": ach_company_id,
    }


def computed_closing(beginning_balance: Decimal, transactions: list[dict]) -> Decimal:
    """opening + Σ(signed amount). Mirrors the recon identity (req 6) for fixture asserts."""
    return beginning_balance + sum((t["amount"] for t in transactions), Decimal("0"))


def reconcile_delta(statement: dict) -> Decimal:
    """computed_closing − ending_balance_stated. Zero (±$0.01) means PASS."""
    computed = computed_closing(statement["beginning_balance"], statement["transactions"])
    return computed - statement["ending_balance_stated"]


# ---------------------------------------------------------------------------
# Clean, known-good statements (reconcile to PASS within $0.01).
# ---------------------------------------------------------------------------

# March anchors to the design-prompt screen-4 math exactly:
#   38,412.20 + 61,204.55 − 58,990.13 = 40,626.62  (PASS, matches stated ending)
_MARCH = {
    "month": "March",
    "year": 2026,
    "period_start": _dt(2026, 3, 1),
    "period_end": _dt(2026, 3, 31),
    "beginning_balance": _d("38412.20"),
    "ending_balance_stated": _d("40626.62"),
    "credits_total": _d("61204.55"),
    "debits_total": _d("58990.13"),
}

_APRIL = {
    "month": "April",
    "year": 2026,
    "period_start": _dt(2026, 4, 1),
    "period_end": _dt(2026, 4, 30),
    "beginning_balance": _d("40626.62"),
    "ending_balance_stated": _d("42990.18"),
    "credits_total": _d("59800.00"),
    "debits_total": _d("57436.44"),
}


def clean_statement(month: str = "March") -> dict:
    """A known-good statement that reconciles to PASS within $0.01.

    Builds a small set of synthetic credit + debit transactions whose signed sum,
    added to the opening balance, lands exactly on the stated ending balance. Two
    months are wired (March, April); both are designed to PASS.
    """
    spec = {"march": _MARCH, "april": _APRIL}[month.lower()]
    start = spec["period_start"]
    credits_total = spec["credits_total"]
    debits_total = spec["debits_total"]

    # Spread the totals across a few synthetic transactions so the data looks like a real
    # statement (deposits + an ACH funder debit + an NSF fee) while summing to the totals.
    deposit_a = credits_total - _d("18500.00")
    deposit_b = _d("18500.00")
    funder_debit = _d("12000.00")  # a synthetic existing-position daily-ish ACH debit block
    nsf_fee = _d("35.00")
    misc_debit = debits_total - funder_debit - nsf_fee

    bal = spec["beginning_balance"]
    txns: list[dict] = []

    bal += deposit_a
    txns.append(
        _txn(start.replace(day=3), "DEP", "MOBILE DEPOSIT", deposit_a, balance_after=bal)
    )
    bal -= funder_debit
    txns.append(
        _txn(
            start.replace(day=8),
            "DIRECTDEBIT",
            "ACH DEBIT LARKMOOR CAPITAL FUNDING",
            -funder_debit,
            balance_after=bal,
            ach_company_id="9990001111",
        )
    )
    bal += deposit_b
    txns.append(
        _txn(start.replace(day=15), "DEP", "CARD SETTLEMENT BATCH", deposit_b, balance_after=bal)
    )
    bal -= nsf_fee
    txns.append(
        _txn(start.replace(day=18), "FEE", "NSF FEE", -nsf_fee, balance_after=bal)
    )
    bal -= misc_debit
    txns.append(
        _txn(start.replace(day=24), "DEBIT", "VENDOR PAYMENT", -misc_debit, balance_after=bal)
    )

    return {
        "account": SYNTHETIC_ACCOUNT,
        "period_start": spec["period_start"],
        "period_end": spec["period_end"],
        "beginning_balance": spec["beginning_balance"],
        "ending_balance_stated": spec["ending_balance_stated"],
        "bank_guess": "Synthetic National Bank",
        "is_scanned": False,
        "parse_metadata": {
            "path": f"synthetic/{spec['month'].lower()}.pdf",
            "parser_version": "opendataloader-pdf@2.4.7",
            "latency_ms": 240,
            "resource_proxy": {"pages": 3, "peak_rss_mb": 180},
            "warnings": [],
        },
        "transactions": txns,
    }


# ---------------------------------------------------------------------------
# Injected-discrepancy statement (selling state (a): recon failure with the math visible).
# ---------------------------------------------------------------------------

# May fixture (design-prompt screen 4): stated ending 41,118.07, transactions compute to
# 39,868.07 → delta exactly −1,250.00 → recon FAIL.
_MAY_OPENING = _d("42990.18")  # carries forward from April's stated ending
_MAY_STATED_ENDING = _d("41118.07")
_MAY_COMPUTED_ENDING = _d("39868.07")  # what the transactions actually sum to
_MAY_EXPECTED_DELTA = _MAY_COMPUTED_ENDING - _MAY_STATED_ENDING  # == Decimal("-1250.00")


def injected_discrepancy_statement() -> dict:
    """The May fixture: computes to 39,868.07 vs stated 41,118.07 → delta −1,250.00 (FAIL).

    The transactions are engineered so opening + Σ(signed amount) == 39,868.07; the stated
    ending of 41,118.07 is left intentionally high, so the recon identity surfaces the
    −1,250.00 variance with the math fully visible (req 6, selling state (a)).
    """
    opening = _MAY_OPENING
    # Choose a net change that takes opening (42,990.18) down to 39,868.07.
    net_change = _MAY_COMPUTED_ENDING - opening  # == Decimal("-3122.11")

    credits_total = _d("57500.00")
    debits_total = credits_total - net_change  # debits exceed credits by |net_change|

    deposit_a = credits_total - _d("17500.00")
    deposit_b = _d("17500.00")
    funder_debit = _d("12000.00")
    nsf_fee = _d("35.00")
    misc_debit = debits_total - funder_debit - nsf_fee

    bal = opening
    txns: list[dict] = []

    bal += deposit_a
    txns.append(_txn(_dt(2026, 5, 4), "DEP", "MOBILE DEPOSIT", deposit_a, balance_after=bal))
    bal -= funder_debit
    txns.append(
        _txn(
            _dt(2026, 5, 9),
            "DIRECTDEBIT",
            "ACH DEBIT LARKMOOR CAPITAL FUNDING",
            -funder_debit,
            balance_after=bal,
            ach_company_id="9990001111",
        )
    )
    bal += deposit_b
    txns.append(
        _txn(_dt(2026, 5, 16), "DEP", "CARD SETTLEMENT BATCH", deposit_b, balance_after=bal)
    )
    bal -= nsf_fee
    txns.append(_txn(_dt(2026, 5, 19), "FEE", "NSF FEE", -nsf_fee, balance_after=bal))
    bal -= misc_debit
    txns.append(_txn(_dt(2026, 5, 26), "DEBIT", "VENDOR PAYMENT", -misc_debit, balance_after=bal))

    return {
        "account": SYNTHETIC_ACCOUNT,
        "period_start": _dt(2026, 5, 1),
        "period_end": _dt(2026, 5, 31),
        "beginning_balance": opening,
        "ending_balance_stated": _MAY_STATED_ENDING,
        "bank_guess": "Synthetic National Bank",
        "is_scanned": False,
        "parse_metadata": {
            "path": "synthetic/may.pdf",
            "parser_version": "opendataloader-pdf@2.4.7",
            "latency_ms": 255,
            "resource_proxy": {"pages": 3, "peak_rss_mb": 184},
            "warnings": [],
        },
        "transactions": txns,
        # Carried for the fixture-shape test + the recon selling state.
        "expected_computed_closing": _MAY_COMPUTED_ENDING,
        "expected_delta": _MAY_EXPECTED_DELTA,
    }


# ---------------------------------------------------------------------------
# Scanned-statement stand-in (Tier-0 routing tests; real scanned parse is 10-05).
# ---------------------------------------------------------------------------


def scanned_statement() -> dict:
    """A synthetic statement flagged is_scanned=True for Tier-0 routing tests.

    The structured-data stand-in for a scanned PDF: the actual scanned-PDF parse uses
    opendataloader hybrid OCR (tested in 10-05). Here it carries is_scanned=True and a
    parse_metadata note so the Tier-0 classifier path can be exercised. It reconciles to
    PASS so scanned-vs-digital routing is independent of the recon outcome.
    """
    stmt = clean_statement("March")
    stmt = {**stmt}
    stmt["is_scanned"] = True
    stmt["bank_guess"] = "Synthetic Community Bank"
    stmt["parse_metadata"] = {
        **stmt["parse_metadata"],
        "path": "synthetic/march_scanned.pdf",
        "ocr": "hybrid docling-fast (force-ocr)",
        "warnings": ["low_dpi_source"],
    }
    return stmt


# ---------------------------------------------------------------------------
# Unparseable sentinel (req 7: Needs-Attention path).
# ---------------------------------------------------------------------------

# A sentinel a worker test asserts against to drive the graceful parse-failure / Needs
# Attention path (req 7). It carries no transactions and an explicit failure marker; it is
# NOT a valid statement and must route to manual-entry fallback, never a silent failure.
UNPARSEABLE_MARKER = "__UNPARSEABLE_FIXTURE__"


def unparseable_marker() -> dict:
    """A sentinel statement-shaped payload that must route to Needs Attention (req 7)."""
    return {
        "account": SYNTHETIC_ACCOUNT,
        "period_start": _dt(2026, 6, 1),
        "period_end": _dt(2026, 6, 30),
        "beginning_balance": _d("0.00"),
        "ending_balance_stated": _d("0.00"),
        "bank_guess": None,
        "is_scanned": True,
        "parse_metadata": {
            "path": "synthetic/unparseable.pdf",
            "parser_version": "opendataloader-pdf@2.4.7",
            "latency_ms": 5000,
            "resource_proxy": {"pages": 0, "peak_rss_mb": 0},
            "warnings": ["no_extractable_text_layer", "ocr_yielded_zero_transactions"],
            "sentinel": UNPARSEABLE_MARKER,
        },
        "transactions": [],
        "expected_route": "needs_attention",
    }


def three_month_statements() -> list[dict]:
    """The 3 synthetic statements for the e2e fixture merchant (req 16): two PASS, one FAIL.

    March + April reconcile to PASS; May is the injected-discrepancy month (FAIL with the
    −1,250.00 variance visible) — exactly the spine end-to-end shape the design-prompt and
    SPEC req 16 expect.
    """
    return [clean_statement("March"), clean_statement("April"), injected_discrepancy_statement()]
