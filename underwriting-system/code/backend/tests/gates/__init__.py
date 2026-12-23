"""The six independent per-stage acceptance gates for the SUS spine (SPEC req 16).

Re-exports the gate functions so a test can ``from tests.gates import stage_gates`` or pull a
named gate directly. Each gate is a PURE function over ONE stage's output artifact and returns a
``GateResult`` (pass/fail + reasons), so a regression in any single stage is caught in isolation
(T-10-67). See ``stage_gates`` for the contract of each gate.
"""

from __future__ import annotations

from tests.gates.stage_gates import (
    GateResult,
    STAGE_GATES,
    match_gate,
    package_gate,
    parse_gate,
    recon_gate,
    scrub_gate,
    track_gate,
)

__all__ = [
    "GateResult",
    "STAGE_GATES",
    "parse_gate",
    "recon_gate",
    "scrub_gate",
    "match_gate",
    "package_gate",
    "track_gate",
]
