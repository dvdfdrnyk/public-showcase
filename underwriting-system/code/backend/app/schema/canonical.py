"""Canonical bank-statement schema (pydantic 2.x), mirroring OFX/STMTTRN (req 5).

This is the validated target shape every parse path normalizes to (digital + scanned),
and the contract the reconciliation gate (10-07) consumes. It mirrors the Prisma-owned
``statement`` + ``statement_txn`` tables (api/prisma/schema.prisma) and the SQLAlchemy
mirror models (app/db/models.py) field-for-field, so a validated CanonicalStatement maps
cleanly onto a Statement row + a list of Transaction rows.

Sign convention (OFX TRNAMT): a CREDIT amount is POSITIVE, a DEBIT amount is NEGATIVE.
``direction`` is the redundant-but-explicit credit/debit label required by req 5; a
validator derives/cross-checks it against the sign of ``amount`` so the two can never
silently disagree.

All money is ``Decimal`` (never float) so the $0.01 reconciliation tolerance (req 6) stays
exact. ``parse_metadata`` carries the per-job metering surface (req 13): the parse path,
parser version, wall-clock latency, a resource proxy (peak RSS / pages·duration), and any
parser warnings — the fields the parse_job row records for the metering UI.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class CanonicalTransaction(BaseModel):
    """One bank transaction, OFX/STMTTRN-shaped (signed amount + explicit direction)."""

    model_config = ConfigDict(extra="forbid")

    date: date
    # OFX TRNTYPE: CREDIT | DEBIT | DEP | INT | FEE | SRVCHG | ATM | POS | XFER |
    # CHECK | PAYMENT | DIRECTDEP | DIRECTDEBIT | OTHER. Kept a free str (parsers see
    # bank-specific labels); recon/scrub key on the signed amount + direction, not type.
    type: str
    raw_description: str
    # Signed by effect on the account: DEBIT negative, CREDIT positive (OFX TRNAMT).
    amount: Decimal
    direction: Literal["credit", "debit"]
    balance_after: Decimal | None = None
    external_id: str | None = None
    ach_company_id: str | None = None

    @model_validator(mode="after")
    def _direction_matches_sign(self) -> CanonicalTransaction:
        """Cross-check direction against the sign of amount (redundant-but-explicit, req 5).

        OFX convention: credit > 0, debit < 0. A zero amount is allowed (a $0.00 memo
        line) and may carry either label, so it is not constrained here.
        """
        if self.amount > 0 and self.direction != "credit":
            raise ValueError(
                f"positive amount {self.amount} must have direction 'credit', "
                f"got '{self.direction}'"
            )
        if self.amount < 0 and self.direction != "debit":
            raise ValueError(
                f"negative amount {self.amount} must have direction 'debit', "
                f"got '{self.direction}'"
            )
        return self


class ParseMetadata(BaseModel):
    """Per-parse metering metadata recorded on the parse_job row (req 13).

    ``extra="allow"`` (deliberately, unlike the other models): the metering surface is an
    open bag — a parser may emit additional descriptive keys (e.g. ``ocr`` = the OCR backend
    label on the scanned path, or a ``sentinel`` marker on the Needs-Attention path). The
    five named fields are the contract; anything else is preserved as advisory metering.
    """

    model_config = ConfigDict(extra="allow")

    path: str
    parser_version: str
    latency_ms: int = Field(ge=0)
    # A resource figure for the metering UI: peak RSS (MB), page count, or pages·duration.
    resource_proxy: dict
    warnings: list[str] = Field(default_factory=list)


class CanonicalStatement(BaseModel):
    """A parsed bank statement: header, balances, transactions, and parse metadata (req 5)."""

    model_config = ConfigDict(extra="forbid")

    account: str
    period_start: date
    period_end: date
    beginning_balance: Decimal
    ending_balance_stated: Decimal
    bank_guess: str | None = None
    # §1 account-holder identity (REQ-1, D-14). Populated ONLY where the statement prints the
    # field; ``None`` means the source did not print it -- NEVER fabricated. These mirror the
    # nullable ``holder_name``/``holder_address``/``ein`` columns on the ``statement`` table and
    # feed §9 (api cross-reference) and §11 (the MerchantProfile). Synthetic-only data (D-23).
    holder_name: str | None = None
    holder_address: str | None = None
    ein: str | None = None
    is_scanned: bool
    transactions: list[CanonicalTransaction] = Field(default_factory=list)
    parse_metadata: ParseMetadata

    @model_validator(mode="after")
    def _period_ordered(self) -> CanonicalStatement:
        """period_end must not precede period_start (a malformed period is invalid)."""
        if self.period_end < self.period_start:
            raise ValueError(
                f"period_end {self.period_end} precedes period_start {self.period_start}"
            )
        return self
