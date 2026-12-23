"""§1 account-holder identity ground-truth fixtures (synthetic, test-only, D-23).

REQ-1: the canonical statement gains ``holder_name`` / ``holder_address`` / ``ein``,
populated by the parser ONLY where the statement prints them. A field the statement does
NOT print is ``null`` — NEVER fabricated. These fixtures carry the EXACT printed strings
alongside their expected parsed values so the worker §1-extraction test (plan 10.5-04) can
assert ``parsed == expected`` and the §9 cross-reference (plan 10.5-05) has known inputs.

All identity values are obviously-fake-but-well-formed synthetic values (D-23): a fictional
holder name, a documentation-reserved street address, and a synthetic EIN. No real PII.

Each fixture builds on the clean March statement shape from ``synthetic_statements`` and
adds the three §1 keys (so the dict mirrors the post-10.5 ``statement`` row shape), plus an
``expected`` block recording what the parser should yield (including the explicit ``None``
for the unstated field on the PARTIAL fixture).
"""

from __future__ import annotations

from tests.fixtures.synthetic_statements import clean_statement

# --- Synthetic identity values (fictional; documentation-reserved address) ----
# "Northwind Trading LLC" is a fictional business; 62704 is a real ZIP but the street number
# and name are illustrative; the EIN is a well-formed-but-fake nine-digit value. None of these
# resolve to a real entity (D-23).
_KNOWN_HOLDER_NAME = "Northwind Trading LLC"
_KNOWN_HOLDER_ADDRESS = "100 Example Ave, Springfield, IL 62704"
_KNOWN_EIN = "12-3456789"


def _identity_statement(
    *,
    holder_name: str | None,
    holder_address: str | None,
    ein: str | None,
) -> dict:
    """A clean March statement with the three §1 identity keys attached as data.

    Mirrors the post-10.5 ``statement`` row shape (the §1 columns are nullable). A ``None``
    means the source statement did NOT print that field — the worker writes null, never a
    fabricated value.
    """
    stmt = {**clean_statement("March")}
    stmt["holder_name"] = holder_name
    stmt["holder_address"] = holder_address
    stmt["ein"] = ein
    return stmt


# --- IDENTITY_KNOWN: the statement prints all three §1 fields --------------------
IDENTITY_KNOWN: dict = {
    "statement": _identity_statement(
        holder_name=_KNOWN_HOLDER_NAME,
        holder_address=_KNOWN_HOLDER_ADDRESS,
        ein=_KNOWN_EIN,
    ),
    "expected": {
        "holder_name": _KNOWN_HOLDER_NAME,
        "holder_address": _KNOWN_HOLDER_ADDRESS,
        "ein": _KNOWN_EIN,
    },
}


# --- IDENTITY_PARTIAL: the statement prints name + EIN but NOT the address -------
# The address is unstated -> the parser writes null, never fabricates one (REQ-1 acceptance).
IDENTITY_PARTIAL: dict = {
    "statement": _identity_statement(
        holder_name=_KNOWN_HOLDER_NAME,
        holder_address=None,
        ein=_KNOWN_EIN,
    ),
    "expected": {
        "holder_name": _KNOWN_HOLDER_NAME,
        "holder_address": None,  # unstated -> null, NOT fabricated
        "ein": _KNOWN_EIN,
    },
}
