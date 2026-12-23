"""Synthetic, test-only funder-signature starter dictionary (D-15 / D-23).

The funder-signature dictionary fingerprints recurring MCA debits on STABLE fields —
ACH originator / Company Identification, payee/description text, and cadence — and NEVER on
amount (funders deliberately vary the debit by a few cents; amounts vary per merchant; see
10-RESEARCH MCA Domain Reference + Anti-Patterns).

Every entry here is SYNTHETIC and flagged `test_only=True`. The funder names are FICTIONAL
(the design-prompt forbids real MCA funder/lender brand names). The ACH company IDs are
obviously-fake-but-well-formed 10-digit synthetic values. This starter list is mock
scaffolding for Phase 10 internal-testing fidelity and MUST NOT carry into Phase 11 (D-15).

Each entry mirrors the `funder_signature` table shape (app/db/models.py: FunderSignature):
    { funder_name, ach_company_id, name_pattern, cadence, test_only }
`cadence` is the MCA rhythm signal: "daily" (every business day) or "weekly".
"""

from __future__ import annotations

# Fictional funder names only (no real MCA funder brands). Fingerprint = ach_company_id +
# name_pattern + cadence. test_only=True on every row (D-15/D-23, MUST NOT carry to Phase 11).
FUNDER_SIGNATURES: list[dict] = [
    {
        "funder_name": "Larkmoor Capital Funding",
        "ach_company_id": "9990001111",
        "name_pattern": "LARKMOOR CAPITAL",
        "cadence": "daily",
        "test_only": True,
    },
    {
        "funder_name": "Gannet Point Advance",
        "ach_company_id": "9990002222",
        "name_pattern": "GANNET POINT ADV",
        "cadence": "weekly",
        "test_only": True,
    },
    {
        "funder_name": "Hazelrow Working Capital",
        "ach_company_id": "9990003333",
        "name_pattern": "HAZELROW WC",
        "cadence": "daily",
        "test_only": True,
    },
    {
        "funder_name": "Beacon Mercantile Group",
        "ach_company_id": "9990004444",
        "name_pattern": "BEACON MERC",
        "cadence": "weekly",
        "test_only": True,
    },
    {
        "funder_name": "Lantern Bridge Funding",
        "ach_company_id": "9990005555",
        "name_pattern": "LANTERN BRIDGE",
        "cadence": "daily",
        "test_only": True,
    },
]
