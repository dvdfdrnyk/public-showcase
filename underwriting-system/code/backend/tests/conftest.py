"""Shared pytest fixtures for the SUS Python worker test suite (synthetic, test-only, D-23).

These expose the synthetic corpora authored under tests/fixtures/ as pytest fixtures so the
later worker plans (recon 10-06, scrub 10-07, matching/cross-tenant 10-04, the spine e2e
10-16) assert against ONE central, deterministic, synthetic data source. No real PII ever
enters here (D-23); everything is mock scaffolding that MUST NOT carry into Phase 11.

Fixtures:
    clean_statement_data          — a known-good statement that reconciles to PASS.
    injected_discrepancy_data     — the May fixture (delta −1,250.00 → recon FAIL).
    scanned_statement_data        — a synthetic is_scanned=True statement (Tier-0 routing).
    two_org_seed                  — org A + org B, one deal each, for cross-tenant isolation.
    e2e_merchant                  — one merchant + 3 statements for the spine e2e (req 16).
    funder_signatures             — the synthetic test-only funder-signature starter list.
    selling_states                — the five SPEC req-15 anchor-state corpora.
"""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from tests.fixtures.funder_signatures import FUNDER_SIGNATURES
from tests.fixtures.selling_states import SELLING_STATES
from tests.fixtures.synthetic_statements import (
    clean_statement as _clean_statement,
    injected_discrepancy_statement as _injected_discrepancy_statement,
    scanned_statement as _scanned_statement,
    three_month_statements as _three_month_statements,
)


def _dt(year: int, month: int, day: int) -> datetime:
    return datetime(year, month, day, tzinfo=timezone.utc)


@pytest.fixture
def clean_statement_data() -> dict:
    """A known-good statement that reconciles to PASS within $0.01 (March)."""
    return _clean_statement("March")


@pytest.fixture
def injected_discrepancy_data() -> dict:
    """The May fixture: computed 39,868.07 vs stated 41,118.07 → delta −1,250.00 (FAIL)."""
    return _injected_discrepancy_statement()


@pytest.fixture
def scanned_statement_data() -> dict:
    """A synthetic is_scanned=True statement for Tier-0 digital-vs-scanned routing tests."""
    return _scanned_statement()


@pytest.fixture
def funder_signatures() -> list[dict]:
    """The synthetic, test-only funder-signature starter dictionary (D-15)."""
    return [dict(sig) for sig in FUNDER_SIGNATURES]


@pytest.fixture
def selling_states() -> dict:
    """The five SPEC req-15 selling-state anchor corpora."""
    return SELLING_STATES


@pytest.fixture
def two_org_seed() -> dict:
    """Two orgs (A + B), one deal each, for the cross-tenant isolation test (10-04, req 1).

    A query issued in org A's context must never return org B's rows. This seed gives the
    isolation test two clearly-separated tenants with non-overlapping deal ids and org ids,
    each carrying a synthetic merchant. All names/EINs are fictional and well-formed.
    """
    return {
        "org_a": {
            "org_id": "org_aaaa1111",
            "deal": {
                "id": "deal_a0001",
                "org_id": "org_aaaa1111",
                "legal_name": "Northgate Provisions LLC",
                "dba": "Northgate Cafe",
                "ein": "00-0000001",  # synthetic placeholder EIN (not a real EIN)
                "state": "NY",
                "status": "Processing",
            },
        },
        "org_b": {
            "org_id": "org_bbbb2222",
            "deal": {
                "id": "deal_b0001",
                "org_id": "org_bbbb2222",
                "legal_name": "Westbrook Auto Works Inc",
                "dba": "Westbrook Auto",
                "ein": "00-0000002",  # synthetic placeholder EIN (not a real EIN)
                "state": "TX",
                "status": "Processing",
            },
        },
    }


@pytest.fixture
def e2e_merchant() -> dict:
    """One fixture merchant + 3 synthetic statements for the spine end-to-end run (req 16).

    intake -> parse -> reconcile -> scrub -> match -> package -> logged offer. Two months
    (March, April) reconcile PASS; May is the injected-discrepancy month (FAIL with the
    −1,250.00 variance visible) so the e2e exercises both the happy path and the recon gate.
    """
    return {
        "org_id": "org_aaaa1111",
        "merchant": {
            "id": "deal_e2e001",
            "org_id": "org_aaaa1111",
            "legal_name": "Northgate Provisions LLC",
            "dba": "Northgate Cafe",
            "ein": "00-0000001",  # synthetic placeholder EIN (not a real EIN)
            "naics": "722511",
            "state": "NY",
            "time_in_business_months": 28,
            "entity_type": "LLC",
            "consent_artifact_id": "consent_e2e_synthetic",
            "status": "Processing",
        },
        "statements": _three_month_statements(),
    }
