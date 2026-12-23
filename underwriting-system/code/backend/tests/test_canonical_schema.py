"""Tests for the canonical statement schema (req 5).

Drives the synthetic fixtures (tests/fixtures/synthetic_statements.py) through
CanonicalStatement: a valid statement validates; malformed inputs raise ValidationError;
the sign<->direction invariant (OFX) is enforced; and parse_metadata carries the metering
fields (path, parser_version, latency_ms, resource_proxy, warnings — req 13).
"""

from __future__ import annotations

from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.parsing.normalize import _line_to_txn, _parse_money, to_canonical
from app.parsing.tier0 import Tier0Result
from app.schema.canonical import (
    CanonicalStatement,
    CanonicalTransaction,
    ParseMetadata,
)
from tests.fixtures.identity_statements import (
    IDENTITY_KNOWN,
    IDENTITY_PARTIAL,
)
from tests.fixtures.synthetic_statements import (
    clean_statement,
    injected_discrepancy_statement,
    scanned_statement,
)


def _statement_kwargs(data: dict) -> dict:
    """Strip fixture-only carry fields the strict (extra=forbid) schema does not accept."""
    return {
        k: v
        for k, v in data.items()
        if k not in {"expected_computed_closing", "expected_delta", "expected_route"}
    }


def test_clean_fixture_validates() -> None:
    stmt = CanonicalStatement(**_statement_kwargs(clean_statement("March")))
    assert stmt.account == "XXXXXX4242"
    assert stmt.is_scanned is False
    assert len(stmt.transactions) == 5
    # parse_metadata carries the full metering surface (req 13).
    assert isinstance(stmt.parse_metadata, ParseMetadata)
    assert stmt.parse_metadata.path
    assert stmt.parse_metadata.parser_version
    assert stmt.parse_metadata.latency_ms >= 0
    assert isinstance(stmt.parse_metadata.resource_proxy, dict)
    assert isinstance(stmt.parse_metadata.warnings, list)


def test_injected_discrepancy_fixture_validates() -> None:
    stmt = CanonicalStatement(**_statement_kwargs(injected_discrepancy_statement()))
    assert stmt.is_scanned is False
    # All money survives as Decimal (no float coercion) so the $0.01 recon stays exact.
    assert isinstance(stmt.beginning_balance, Decimal)
    assert all(isinstance(t.amount, Decimal) for t in stmt.transactions)


def test_scanned_fixture_validates_and_is_scanned() -> None:
    stmt = CanonicalStatement(**_statement_kwargs(scanned_statement()))
    assert stmt.is_scanned is True


def test_amount_sign_drives_direction() -> None:
    credit = CanonicalTransaction(
        date="2026-03-03",
        type="DEP",
        raw_description="MOBILE DEPOSIT",
        amount=Decimal("100.00"),
        direction="credit",
    )
    assert credit.direction == "credit"
    debit = CanonicalTransaction(
        date="2026-03-08",
        type="DIRECTDEBIT",
        raw_description="ACH DEBIT",
        amount=Decimal("-50.00"),
        direction="debit",
    )
    assert debit.direction == "debit"


def test_direction_contradicting_sign_raises() -> None:
    # A negative (debit) amount mislabeled credit must be rejected (OFX invariant).
    with pytest.raises(ValidationError):
        CanonicalTransaction(
            date="2026-03-08",
            type="FEE",
            raw_description="NSF FEE",
            amount=Decimal("-35.00"),
            direction="credit",
        )


def test_missing_required_field_raises() -> None:
    data = _statement_kwargs(clean_statement("March"))
    del data["beginning_balance"]
    with pytest.raises(ValidationError):
        CanonicalStatement(**data)


def test_extra_field_rejected() -> None:
    data = _statement_kwargs(clean_statement("March"))
    data["unexpected_field"] = "nope"
    with pytest.raises(ValidationError):
        CanonicalStatement(**data)


def test_reversed_period_raises() -> None:
    data = _statement_kwargs(clean_statement("March"))
    data["period_start"], data["period_end"] = data["period_end"], data["period_start"]
    with pytest.raises(ValidationError):
        CanonicalStatement(**data)


def test_malformed_money_string_raises() -> None:
    data = _statement_kwargs(clean_statement("March"))
    data["beginning_balance"] = "not-a-number"
    with pytest.raises(ValidationError):
        CanonicalStatement(**data)


# ---------------------------------------------------------------------------
# §1 account-holder identity extraction (REQ-1, D-14): populated where the
# statement PRINTS the field, null where it does not -- NEVER fabricated.
# These drive the real parse path (to_canonical over opendataloader element
# JSON), asserting against the identity_statements ground-truth fixtures.
# ---------------------------------------------------------------------------

_IDENTITY_META = ParseMetadata(
    path="synthetic/identity.pdf",
    parser_version="opendataloader-pdf@2.4.7",
    latency_ms=200,
    resource_proxy={"pages": 1, "latency_ms": 200, "pages_x_ms": 200},
    warnings=[],
)

# A clean, schema-valid March statement body (header balances + one txn row) the
# §1 tests reuse; the per-test header preamble prepends the identity lines.
_IDENTITY_BODY = (
    "Account: XXXXXX4242 Period: 03/01/2026 - 03/31/2026 "
    "Beginning Balance: 38,412.20 Ending Balance: 40,626.62 "
    "03/03/2026 MOBILE DEPOSIT 2,214.42 40,626.62"
)


def _identity_elements(header_lines: str) -> dict:
    """An element tree whose paragraph prints ``header_lines`` then the body."""
    return {
        "file name": "identity.pdf",
        "number of pages": 1,
        "kids": [
            {
                "type": "paragraph",
                "id": 1,
                "page number": 1,
                "content": f"{header_lines} {_IDENTITY_BODY}",
            }
        ],
    }


def test_identity_known_extracts_all_three_fields() -> None:
    """IDENTITY_KNOWN: name + address + EIN all printed -> all three populated exactly."""
    exp = IDENTITY_KNOWN["expected"]
    elements = _identity_elements(
        f"Account Holder: {exp['holder_name']} "
        f"Address: {exp['holder_address']} "
        f"EIN: {exp['ein']}"
    )
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(elements, tier0, _IDENTITY_META)
    assert stmt.holder_name == exp["holder_name"]
    assert stmt.holder_address == exp["holder_address"]
    assert stmt.ein == exp["ein"]


def test_identity_partial_unstated_address_is_none() -> None:
    """IDENTITY_PARTIAL: address not printed -> holder_address is None (never fabricated)."""
    exp = IDENTITY_PARTIAL["expected"]
    assert exp["holder_address"] is None  # fixture contract: the unstated field is null
    elements = _identity_elements(
        f"Account Holder: {exp['holder_name']} EIN: {exp['ein']}"
    )
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(elements, tier0, _IDENTITY_META)
    assert stmt.holder_name == exp["holder_name"]
    assert stmt.ein == exp["ein"]
    assert stmt.holder_address is None  # unstated -> null, NOT a fabricated value


def test_identity_absent_all_three_none() -> None:
    """A source that prints NO identity fields yields all three None (never fabricated)."""
    elements = _identity_elements("")  # body only; no Account Holder / Address / EIN lines
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(elements, tier0, _IDENTITY_META)
    assert stmt.holder_name is None
    assert stmt.holder_address is None
    assert stmt.ein is None


# ---------------------------------------------------------------------------
# Money-token parsing: amounts WITHOUT thousands separators (regression).
# A comma-only money pattern captured just the last <=3 integer digits of an
# unseparated amount (6838.59 -> 838.59; 1274814.33 -> 814.33), corrupting the
# header balances AND transaction amounts on statements that omit commas.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "token,expected",
    [
        # Unseparated thousands — the regression cases (were truncated to the last 3 digits).
        ("6838.59", Decimal("6838.59")),
        ("4793.02", Decimal("4793.02")),
        ("1274814.33", Decimal("1274814.33")),
        ("$18185.72", Decimal("18185.72")),
        ("-1914.89", Decimal("-1914.89")),
        ("(1234.56)", Decimal("-1234.56")),  # accounting-negative parens, unseparated
        # Comma-grouped thousands must still parse identically.
        ("13,843.90", Decimal("13843.90")),
        ("1,274,814.33", Decimal("1274814.33")),
        ("($1,234.56)", Decimal("-1234.56")),
        # Genuine <=3-digit values are unchanged.
        ("838.59", Decimal("838.59")),
        ("0.00", Decimal("0.00")),
    ],
)
def test_parse_money_handles_unseparated_thousands(token: str, expected: Decimal) -> None:
    assert _parse_money(token) == expected


def test_to_canonical_keeps_full_amounts_without_separators() -> None:
    """End-to-end: a statement that omits thousands separators keeps every digit.

    Mirrors the field bug — $6838.59 / $4793.02 balances and a $1,274,814.33 deposit written
    WITHOUT commas previously came through as 838.59 / 793.02 / 814.33.
    """
    elements = {
        "file name": "unseparated.pdf",
        "number of pages": 1,
        "kids": [
            {
                "type": "paragraph",
                "id": 1,
                "page number": 1,
                "content": (
                    "Account: XXXXXX2721 Period: 05/01/2025 - 05/28/2025 "
                    "Beginning Balance: 6838.59 Ending Balance: 4793.02 "
                    "05/06/2025 LARGE DEPOSIT 1274814.33 1281652.92"
                ),
            }
        ],
    }
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(elements, tier0, _IDENTITY_META)
    assert stmt.beginning_balance == Decimal("6838.59")
    assert stmt.ending_balance_stated == Decimal("4793.02")
    assert len(stmt.transactions) == 1
    assert stmt.transactions[0].amount == Decimal("1274814.33")
    assert stmt.transactions[0].balance_after == Decimal("1281652.92")


def test_line_with_no_description_leaves_description_empty() -> None:
    """A date + amount + balance line (no description) yields raw_description == ""  —
    NOT the whole line. Description is optional; the parser must not shove the
    date/amount/balance into it when the statement prints none."""
    txn = _line_to_txn("2025-10-10 $4793.02 433.34", fallback_year=2025)
    assert txn is not None
    assert txn.amount == Decimal("4793.02")
    assert txn.balance_after == Decimal("433.34")
    assert txn.raw_description == ""  # no real description -> empty, not the dumped line


def test_line_with_real_description_is_preserved() -> None:
    """A line that DOES print a description keeps it (and the full unseparated amount)."""
    txn = _line_to_txn("2025-05-29 POS PURCHASE $10512.29 548.75", fallback_year=2025)
    assert txn is not None
    assert txn.raw_description == "POS PURCHASE"
    assert txn.amount == Decimal("10512.29")
