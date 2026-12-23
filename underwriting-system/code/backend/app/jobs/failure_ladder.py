"""The graceful parse-failure retry ladder -> Needs Attention / manual entry (req 7).

The SPEC's acceptance bar for parse failures is GRACEFUL FAILURE — NOT a fixed auto-parse-
rate gate (Pitfall 7). Every parse attempt resolves to a TERMINAL outcome that is visible
and (where it failed) recoverable; nothing is ever left silently broken or spinning. The
ladder, top to bottom:

  Rung 1 — Tier-1 template miss -> reroute to the Tier-2 generic path.
           Per D-11 the spine has ONLY the generic path (per-bank templates are a later
           wave), so a template miss is a documented PASSTHROUGH, not a terminal failure:
           the structured ``ParseAttempt`` records ``template_failed`` but the outcome is
           decided by whether the GENERIC path then succeeded. This rung is written as a
           pluggable stage so a future template tier slots in without reworking the ladder.

  Rung 2 — Generic-path failure (a ParseError, a NormalizationError / empty-or-garbage
           extraction) -> ``needs_attention`` with ``manual_entry_available=True`` and a
           STRUCTURED reason. Never a silent crash; the broker re-uploads or hand-keys.

  Rung 3 — Parsed-but-recon-FAILED -> ``needs_attention``. Reconciliation is the correctness
           gate (D-09 — there is NO per-element confidence, so "the numbers add up" is the
           only trust signal); a clean parse whose math is off is surfaced for review with
           the computed-vs-stated delta visible (selling-state (a)). Manual entry is offered.

The ladder NEVER invents a synthetic confidence score (D-09 — "confidence-routing if
available" resolves to NOT available). The terminal-within-5-minutes guarantee is enforced
upstream by the 10-05 visibility-timeout backstop; this module guarantees that whenever a
job IS processed, its outcome is one of ``complete`` / ``needs_attention`` / ``failed`` —
never a lingering ``in_progress``.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

# Terminal parse_job states. ``needs_attention`` is a new terminal state (req 7) added
# alongside the existing complete/failed; parse_job.status is a free String in Prisma
# (schema.prisma comment updated to document it), so no DDL migration is required.
COMPLETE = "complete"
NEEDS_ATTENTION = "needs_attention"
FAILED = "failed"

_TERMINAL_STATES = frozenset({COMPLETE, NEEDS_ATTENTION, FAILED})


@dataclass(frozen=True)
class ParseAttempt:
    """The structured result of one file's parse attempt — the ladder's input.

    Captures WHAT happened at each rung without the ladder having to re-run anything:
      - ``template_failed``: the Tier-1 template tier missed (always True in the spine, D-11).
      - ``generic_succeeded``: the Tier-2 generic path produced a schema-valid statement.
      - ``recon_passed``: reconciliation passed at $0.01 (only meaningful when generic
        succeeded); ``None`` when recon was not reached.
      - ``recon_delta``: the computed-vs-stated delta when recon ran (for the reason string).
      - ``error``: the structured failure (ParseError / NormalizationError) when the generic
        path failed — its message/path/detail feed the Needs-Attention reason.
    """

    template_failed: bool = True
    generic_succeeded: bool = False
    recon_passed: bool | None = None
    recon_delta: Decimal | None = None
    error: Exception | None = None


@dataclass(frozen=True)
class Outcome:
    """A TERMINAL ladder outcome. Note: NO ``confidence`` field (D-09)."""

    state: str
    manual_entry_available: bool
    reason: str

    @property
    def terminal(self) -> bool:
        """Always True — every Outcome is one of the terminal states (invariant)."""
        return self.state in _TERMINAL_STATES

    def as_dict(self) -> dict:
        """A JSON-safe view for the parse_job ``warnings`` reason column (no confidence key)."""
        return {
            "state": self.state,
            "manual_entry_available": self.manual_entry_available,
            "reason": self.reason,
        }


def _error_reason(error: Exception) -> str:
    """Build a structured, human-readable reason from a ParseError / NormalizationError."""
    path = getattr(error, "path", None)
    detail = getattr(error, "detail", "")
    parts = [type(error).__name__, str(error)]
    if path:
        parts.append(f"path={path}")
    if detail:
        parts.append(f"detail={detail}")
    return " | ".join(p for p in parts if p)


def route_outcome(attempt: ParseAttempt) -> Outcome:
    """Map a ParseAttempt to a TERMINAL Outcome (the graceful failure ladder, req 7).

    Decision order (top rung first):
      1. Generic path FAILED (after the template passthrough) -> needs_attention + manual entry.
      2. Generic path SUCCEEDED but reconciliation FAILED -> needs_attention + manual entry
         (recon is the correctness gate, D-09; the delta is surfaced).
      3. Generic path SUCCEEDED and reconciliation PASSED -> complete.

    Never returns a non-terminal state; never fabricates a confidence score.
    """
    # Rung 1 is implicit: ``template_failed`` is recorded but does NOT decide the outcome —
    # control falls straight through to the generic path (D-11 passthrough).

    # Rung 2: the generic path failed (parse exception, empty/garbage extraction, or a
    # normalization failure). Recoverable Needs-Attention with a manual-entry fallback.
    if not attempt.generic_succeeded:
        reason = (
            _error_reason(attempt.error)
            if attempt.error is not None
            else "generic parse path produced no schema-valid statement"
        )
        return Outcome(
            state=NEEDS_ATTENTION,
            manual_entry_available=True,
            reason=f"parse failed; routed to manual entry — {reason}",
        )

    # Rung 3: parsed cleanly but the numbers don't reconcile (D-09 — recon is the gate).
    if attempt.recon_passed is False:
        delta = attempt.recon_delta
        delta_str = f" (delta {delta})" if delta is not None else ""
        return Outcome(
            state=NEEDS_ATTENTION,
            manual_entry_available=True,
            reason=(
                "statement parsed but failed reconciliation"
                f"{delta_str}; routed for review with the computed-vs-stated math visible"
            ),
        )

    # Happy path: parsed + reconciled.
    return Outcome(
        state=COMPLETE,
        manual_entry_available=False,
        reason="parsed and reconciled",
    )
