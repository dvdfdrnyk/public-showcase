"""SQLAlchemy 2.0 mirror models for the Prisma-owned SUS Postgres (D-08).

Prisma (../api/prisma/schema.prisma) is the SINGLE SOURCE OF DDL TRUTH. These hand-kept
declarative models let the Python worker read/write the SAME tables; the worker NEVER
issues DDL (no create_all anywhere — see session.py). prisma-client-py is deprecated and
MUST NOT be used (RESEARCH Pitfall 5).

Each ``__tablename__`` matches a Prisma ``@@map("...")`` name EXACTLY, and each
``mapped_column`` name matches the Prisma ``@map(...)`` snake_case column name. The drift
test (tests/test_schema_drift.py) fails if any ``__tablename__`` has no matching Prisma
``@@map`` — keeping the two sides in lockstep cheaply.

Scope: the tables the parse-worker reads/writes (RESEARCH Pattern 2). org_id is carried on
every one so tenant scoping reaches into the worker. Money columns use Numeric to match
Prisma Decimal; JSON columns use postgresql JSONB-compatible JSON.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, Integer, Numeric, String
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Declarative base for the SUS mirror models (metadata is NEVER migrated)."""


class ParseJob(Base):
    # Prisma @@map("parse_job") — the DB-backed queue the worker claims via SKIP LOCKED.
    __tablename__ = "parse_job"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_file_id: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="queued")
    visible_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    worker_id: Mapped[str | None] = mapped_column(String)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    resource_proxy: Mapped[dict | None] = mapped_column(JSON)
    warnings: Mapped[dict | None] = mapped_column(JSON)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Deal(Base):
    # Prisma @@map("deal")
    __tablename__ = "deal"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    legal_name: Mapped[str] = mapped_column(String, nullable=False)
    dba: Mapped[str | None] = mapped_column(String)
    ein: Mapped[str | None] = mapped_column(String)
    naics: Mapped[str | None] = mapped_column(String)
    state: Mapped[str | None] = mapped_column(String)
    time_in_business_months: Mapped[int | None] = mapped_column(Integer)
    entity_type: Mapped[str | None] = mapped_column(String)
    merchant_info: Mapped[dict] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="Processing")
    consent_artifact_id: Mapped[str | None] = mapped_column(String)
    assigned_rep_id: Mapped[str | None] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class DealFile(Base):
    # Prisma @@map("deal_file")
    __tablename__ = "deal_file"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    file_type: Mapped[str] = mapped_column(String, nullable=False)
    path: Mapped[str] = mapped_column(String, nullable=False)
    original_name: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Statement(Base):
    # Prisma @@map("statement")
    __tablename__ = "statement"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_file_id: Mapped[str] = mapped_column(String, nullable=False)
    account: Mapped[str] = mapped_column(String, nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    beginning_balance: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    ending_balance_stated: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    bank_guess: Mapped[str | None] = mapped_column(String)
    is_scanned: Mapped[bool] = mapped_column(Boolean, nullable=False)
    parse_metadata: Mapped[dict] = mapped_column(JSON, nullable=False)
    # §1 account-holder identity fields (10.5 REQ-1, D-14). Nullable: the worker writes a
    # value ONLY when the statement prints it (null = unstated, NEVER fabricated). Synthetic
    # data only here; PII minimization/encryption is Phase 11 (GATE-FIELDS-pending).
    holder_name: Mapped[str | None] = mapped_column(String)
    holder_address: Mapped[str | None] = mapped_column(String)
    ein: Mapped[str | None] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Transaction(Base):
    # Prisma @@map("statement_txn") — OFX/STMTTRN-shaped (signed amount + explicit direction).
    __tablename__ = "statement_txn"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    statement_id: Mapped[str] = mapped_column(String, nullable=False)
    date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    type: Mapped[str] = mapped_column(String, nullable=False)
    raw_description: Mapped[str] = mapped_column(String, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    direction: Mapped[str] = mapped_column(String, nullable=False)
    balance_after: Mapped[Decimal | None] = mapped_column(Numeric)
    external_id: Mapped[str | None] = mapped_column(String)
    ach_company_id: Mapped[str | None] = mapped_column(String)


class ReconResult(Base):
    # Prisma @@map("recon_result")
    __tablename__ = "recon_result"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    statement_id: Mapped[str] = mapped_column(String, nullable=False)
    computed_closing: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    stated_closing: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    delta: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    inputs: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ScrubMetric(Base):
    # Prisma @@map("scrub_metric")
    __tablename__ = "scrub_metric"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    # statement_id — the statement this metric was computed from (file-removal feature). Nullable
    # for back-compat (a pre-migration deal-wide row carries null); the worker now always sets it
    # so the api can merge per-statement scrub + exclude a removed statement.
    statement_id: Mapped[str | None] = mapped_column(String, nullable=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    value: Mapped[dict] = mapped_column(JSON, nullable=False)
    inputs: Mapped[dict] = mapped_column(JSON, nullable=False)


class DetectedPosition(Base):
    # Prisma @@map("detected_position") — fingerprinted on funder/cadence, NEVER dollar amount (D-15).
    __tablename__ = "detected_position"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    funder_guess: Mapped[str] = mapped_column(String, nullable=False)
    cadence: Mapped[str] = mapped_column(String, nullable=False)
    estimated_payment: Mapped[Decimal | None] = mapped_column(Numeric)
    estimated_burden: Mapped[Decimal | None] = mapped_column(Numeric)
    evidence: Mapped[dict] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="detected")


class FunderSignature(Base):
    # Prisma @@map("funder_signature") — seeded test-only (D-15/D-23); fingerprint reference.
    __tablename__ = "funder_signature"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    ach_company_id: Mapped[str | None] = mapped_column(String)
    name_pattern: Mapped[str | None] = mapped_column(String)
    funder_name: Mapped[str] = mapped_column(String, nullable=False)
    test_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Discrepancy(Base):
    # Prisma @@map("discrepancy") — the ONE discriminated home for BOTH §9 consistency AND
    # §10 statistical flags (D-13). kind="statistical" rows are written WORKER-SIDE here (the
    # four §10 signals, plan 10.5-04); kind="consistency" rows are written API-SIDE (the §9
    # cross-reference, plan 10.5-05). One table, two producers — no separate §10 flag table.
    # The worker populates kind/check_name/severity/detail (+ created_at); the §9 compared_*/
    # similarity and the resolution columns are nullable so the worker side carries every
    # column it writes while the api owns resolution.
    __tablename__ = "discrepancy"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    org_id: Mapped[str] = mapped_column(String, nullable=False)
    deal_id: Mapped[str] = mapped_column(String, nullable=False)
    kind: Mapped[str] = mapped_column(String, nullable=False)
    check_name: Mapped[str] = mapped_column(String, nullable=False)
    severity: Mapped[str] = mapped_column(String, nullable=False)
    detail: Mapped[str] = mapped_column(String, nullable=False)
    compared_statement: Mapped[str | None] = mapped_column(String)
    compared_application: Mapped[str | None] = mapped_column(String)
    similarity: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String, nullable=False, default="open")
    resolution_reason: Mapped[str | None] = mapped_column(String)
    resolved_by: Mapped[str | None] = mapped_column(String)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


# The worker-touched tables, mirrored from Prisma @@map names. Imported by the drift test.
ALL_MODELS = [
    ParseJob,
    Deal,
    DealFile,
    Statement,
    Transaction,
    ReconResult,
    ScrubMetric,
    DetectedPosition,
    FunderSignature,
    Discrepancy,
]
