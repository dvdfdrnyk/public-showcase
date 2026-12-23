"""Schema-drift guard: SQLAlchemy mirror vs the Prisma source of truth (D-08).

Prisma owns ALL DDL (../api/prisma/schema.prisma). The Python worker reads/writes the
same tables via hand-kept SQLAlchemy models (app/db/models.py). This test reads the Prisma
schema as TEXT, extracts every ``@@map("...")`` table name, and asserts every SQLAlchemy
``__tablename__`` exists as one of those Prisma @@map names — so the test FAILS the moment a
mirror table name drifts from Prisma (RESEARCH Pattern 2, the cheap CI drift guard).

No DB is touched: the models import without a connection (session.py is lazy), and the
Prisma side is parsed as a string. prisma-client-py is deprecated and intentionally absent
(RESEARCH Pitfall 5).
"""

from __future__ import annotations

import re
from pathlib import Path

from app.db import models

# backend/tests/ -> backend/ -> mca-parser/ -> mca-parser/api/prisma/schema.prisma
SCHEMA_PATH = (
    Path(__file__).resolve().parents[2] / "api" / "prisma" / "schema.prisma"
)


def _prisma_mapped_tables() -> set[str]:
    """Every snake_case table name declared via Prisma @@map("...")."""
    text = SCHEMA_PATH.read_text(encoding="utf-8")
    return set(re.findall(r'@@map\("([^"]+)"\)', text))


def _sqlalchemy_tablenames() -> set[str]:
    """Every SQLAlchemy __tablename__ on a mapped model in app.db.models."""
    names: set[str] = set()
    for obj in vars(models).values():
        tablename = getattr(obj, "__tablename__", None)
        if isinstance(tablename, str):
            names.add(tablename)
    return names


def test_prisma_schema_file_exists():
    assert SCHEMA_PATH.is_file(), f"Prisma schema not found at {SCHEMA_PATH}"


def test_prisma_declares_the_21_sus_models():
    # Sanity floor: the Prisma side must carry the full SUS model set. Originally 19 (10-02);
    # 10-18 added the 20th model `OrgSetting` (@@map("org_setting")) for retention-policy config.
    # `User.deactivatedAt` (10-18) is a column on the existing app_user table, not a new model.
    # OrgSetting/User are NOT worker-touched, so the SQLAlchemy mirror intentionally omits them
    # (the mirror is a subset of worker tables — see test_worker_touched_tables_are_mirrored).
    #
    # 10.5 added the 21st model `Discrepancy` (@@map("discrepancy")) — the ONE discriminated
    # home for BOTH §9 consistency flags AND §10 statistical flags (D-13). A §10 flag persists
    # as a Discrepancy row (kind="statistical"), NOT a separate table, so there is no 22nd model.
    # The §1 holder_name/holder_address/ein additions are columns on the existing statement
    # table (not a new model), and the §11 MerchantProfile is an assembled DTO (RESEARCH A7),
    # not a Prisma model — so neither bumps the count.
    assert len(_prisma_mapped_tables()) == 21


def test_every_sqlalchemy_table_exists_in_prisma_schema():
    """The drift assertion: no mirror __tablename__ without a matching Prisma @@map."""
    prisma_tables = _prisma_mapped_tables()
    sqlalchemy_tables = _sqlalchemy_tablenames()

    assert sqlalchemy_tables, "no SQLAlchemy models discovered in app.db.models"

    drifted = sqlalchemy_tables - prisma_tables
    assert not drifted, (
        "SQLAlchemy __tablename__(s) have no matching Prisma @@map "
        f"(schema drift): {sorted(drifted)}. Prisma owns DDL — update schema.prisma "
        "or fix the mirror in app/db/models.py."
    )


def test_worker_touched_tables_are_mirrored():
    """The tables the parse-worker reads/writes must all be present in the mirror."""
    expected = {
        "parse_job",
        "deal",
        "deal_file",
        "statement",
        "statement_txn",
        "recon_result",
        "scrub_metric",
        "detected_position",
        "funder_signature",
    }
    missing = expected - _sqlalchemy_tablenames()
    assert not missing, f"worker-touched tables missing from the mirror: {sorted(missing)}"
