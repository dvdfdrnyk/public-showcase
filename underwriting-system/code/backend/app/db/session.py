"""SQLAlchemy 2.0 engine + session against the Prisma-owned SUS Postgres.

The Python worker reads/writes the SAME tables Prisma owns (D-08); it NEVER issues
DDL. ``Base.metadata.create_all`` is FORBIDDEN here — Prisma is the single source of
schema truth and the only thing that migrates. These models are kept in lockstep with
schema.prisma by hand, and the drift test (tests/test_schema_drift.py) fails if they
diverge.

The connection URL comes from SUS_DATABASE_URL. Per project policy this MUST be the
dedicated SUS DB on :5434 — never :5432 or :5433 (other local databases). We read it
lazily so importing this module (e.g. for the drift test, which never opens a connection)
does not require a live DB or the env var to be set.
"""

from __future__ import annotations

import os

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker


def _normalize_url(raw: str) -> str:
    """Force the psycopg v3 driver.

    Prisma / the .env.example document the URL as ``postgresql://...`` (no driver
    qualifier). SQLAlchemy defaults that to psycopg2; we run psycopg v3, so rewrite the
    scheme to ``postgresql+psycopg://`` unless an explicit driver is already present.
    """
    if raw.startswith("postgresql+"):
        return raw
    if raw.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw[len("postgresql://") :]
    if raw.startswith("postgres://"):
        return "postgresql+psycopg://" + raw[len("postgres://") :]
    return raw


def get_database_url() -> str:
    """Resolve SUS_DATABASE_URL → a psycopg3 SQLAlchemy URL, or raise if unset."""
    raw = os.environ.get("SUS_DATABASE_URL")
    if not raw:
        raise RuntimeError(
            "SUS_DATABASE_URL is required (the dedicated SUS Postgres on :5434, e.g. "
            "postgresql://sus:sus@localhost:5434/sus). Never unset, never :5432/:5433."
        )
    return _normalize_url(raw)


def create_sus_engine() -> Engine:
    """Build a SQLAlchemy 2.0 engine bound to the SUS DB (psycopg3 driver)."""
    return create_engine(get_database_url(), pool_pre_ping=True, future=True)


# Lazy singletons: the engine/sessionmaker are built on first use so importing this
# module (drift test, type checks) never touches the network or requires the env var.
_engine: Engine | None = None
_Session: sessionmaker[Session] | None = None


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        _engine = create_sus_engine()
    return _engine


def get_sessionmaker() -> sessionmaker[Session]:
    global _Session
    if _Session is None:
        _Session = sessionmaker(bind=get_engine(), expire_on_commit=False, future=True)
    return _Session


def session_scope() -> Session:
    """Open a new Session bound to the SUS engine. Caller manages the transaction."""
    return get_sessionmaker()()
