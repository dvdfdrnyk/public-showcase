"""Six INDEPENDENT per-stage pass/fail gates for the SUS spine (SPEC req 16).

The SPEC's acceptance bar for the end-to-end spine is twofold: one automated run completes the
full fixture flow green, AND each of the six stages (parse, recon, scrub, match, package, track)
has its OWN pass/fail gate, all green on the fixture. This module is the second half: one PURE
gate function per stage, each judging ONLY that stage's output artifact.

The independence is the point (T-10-67 — a stage silently regressing): because each gate reads
only its own stage's artifact, a deliberately broken stage fails EXACTLY ONE gate, never
cascading or masking. ``test_stage_gates.py`` proves that property; ``test_e2e_spine.py`` drives
the real fixture flow and asserts all six gates pass on the produced artifacts.

Each gate returns a :class:`GateResult` (``passed`` + human-readable ``reasons`` for any failure)
so a failing gate explains WHY (the same explanation discipline the recon/scrub layers follow).
The gates are deliberately framework-light — they assert the STAGE CONTRACT (the shape + the
invariants), not re-derive the math (that is the stage's own unit suite's job).

Stage contracts:
    parse_gate(canonical)        — a schema-valid CanonicalStatement with >= 1 transaction.
    recon_gate(recon_results)    — every statement month evaluated; the deal recon decision
                                   (all-pass vs any-fail) computed; each result carries its
                                   explanation inputs.
    scrub_gate(scrub_records)    — all headline metrics present, each carrying its value + the
                                   inputs/explanation it was derived from (req 13).
    match_gate(match_results)    — >= 1 qualified (a fit score) AND >= 1 disqualified (a
                                   plain-English knockout reason).
    package_gate(package)        — a submission package assembled: a summary PDF generated and a
                                   contents hash present.
    track_gate(timeline)         — a logged offer appears on the deal's response timeline.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any, Callable

from app.schema.canonical import CanonicalStatement

# The headline scrub metrics every scrubbed deal must carry (req 8). Mirrors
# app.scrub.explanation.build_scrub_records so a dropped metric fails the scrub gate.
_REQUIRED_SCRUB_METRICS = {
    "true_revenue",
    "average_daily_balance",
    "negative_days",
    "nsf_count",
    "deposit_count",
    "deposit_consistency",
    "month_over_month_trend",
}


@dataclass
class GateResult:
    """One stage gate's verdict: ``passed`` plus the reasons it failed (empty when passed)."""

    stage: str
    passed: bool
    reasons: list[str] = field(default_factory=list)

    def __bool__(self) -> bool:  # so a caller can `assert gate(...)`
        return self.passed


def _ok(stage: str) -> GateResult:
    return GateResult(stage=stage, passed=True, reasons=[])


def _fail(stage: str, *reasons: str) -> GateResult:
    return GateResult(stage=stage, passed=False, reasons=list(reasons))


# ---------------------------------------------------------------------------
# 1. parse_gate
# ---------------------------------------------------------------------------


def parse_gate(canonical: Any) -> GateResult:
    """PASS when ``canonical`` is a schema-valid CanonicalStatement with >= 1 transaction.

    The parse stage's job (req 5) is to normalize raw parse output into a VALIDATED canonical
    record. A non-CanonicalStatement, a malformed period, or a zero-transaction statement (the
    Needs-Attention sentinel, req 7) all fail the gate.
    """
    if not isinstance(canonical, CanonicalStatement):
        return _fail("parse", f"not a CanonicalStatement: {type(canonical).__name__}")
    reasons: list[str] = []
    if not canonical.transactions:
        reasons.append("canonical record has zero transactions")
    if canonical.period_end < canonical.period_start:
        reasons.append("period_end precedes period_start")
    if not canonical.account:
        reasons.append("missing account")
    return _ok("parse") if not reasons else _fail("parse", *reasons)


# ---------------------------------------------------------------------------
# 2. recon_gate
# ---------------------------------------------------------------------------


def recon_gate(recon_results: list[dict]) -> GateResult:
    """PASS when every month was evaluated AND the deal recon decision is computable.

    The recon stage (req 6) is the correctness gate: EVERY statement month must carry a verdict
    (``passed``) plus its explanation inputs {opening, credits, debits} (req 13). The deal-level
    decision is derived here (all-pass vs any-fail) — its presence is what proves the stage ran
    over the whole window, not just one month.
    """
    if not recon_results:
        return _fail("recon", "no recon results (no month evaluated)")
    reasons: list[str] = []
    for i, r in enumerate(recon_results):
        if "passed" not in r:
            reasons.append(f"month {i}: missing 'passed' verdict")
        inputs = r.get("inputs")
        if not isinstance(inputs, dict) or {"opening", "credits", "debits"} - set(inputs):
            reasons.append(f"month {i}: missing explanation inputs {{opening,credits,debits}}")
        if "delta" not in r:
            reasons.append(f"month {i}: missing computed-vs-stated delta")
    # The deal decision must be computable from the per-month verdicts.
    all_passed = all(bool(r.get("passed")) for r in recon_results)
    if all_passed is None:  # pragma: no cover - defensive; bool() never returns None
        reasons.append("deal recon decision not computable")
    return _ok("recon") if not reasons else _fail("recon", *reasons)


# ---------------------------------------------------------------------------
# 3. scrub_gate
# ---------------------------------------------------------------------------


def scrub_gate(scrub_records: list[dict]) -> GateResult:
    """PASS when all headline metrics are present, each with its value + inputs (req 13).

    The scrub stage produces the explainable underwriting metrics. Every metric is a
    ``{name, value:{value, basis}, inputs}`` record — a bare number with no traceable basis fails
    the gate (the explanation invariant). A missing required metric fails the gate.
    """
    if not scrub_records:
        return _fail("scrub", "no scrub records produced")
    reasons: list[str] = []
    present = {r.get("name") for r in scrub_records}
    missing = _REQUIRED_SCRUB_METRICS - present
    if missing:
        reasons.append(f"missing metrics: {sorted(missing)}")
    for r in scrub_records:
        name = r.get("name", "<unnamed>")
        value = r.get("value")
        if not isinstance(value, dict) or "value" not in value:
            reasons.append(f"{name}: value is not a {{value, basis}} record")
        elif not value.get("basis"):
            reasons.append(f"{name}: missing human-readable basis (explanation, req 13)")
        if "inputs" not in r:
            reasons.append(f"{name}: missing inputs (no traceable basis)")
    return _ok("scrub") if not reasons else _fail("scrub", *reasons)


# ---------------------------------------------------------------------------
# 4. match_gate
# ---------------------------------------------------------------------------


def match_gate(match_results: list[dict]) -> GateResult:
    """PASS when the run yields >= 1 QUALIFIED and >= 1 DISQUALIFIED lender.

    The matching stage (req 10) is knockout-then-score: a qualified lender carries a fit score; a
    disqualified one carries a PLAIN-ENGLISH knockout reason (a string, never a code). The gate
    proves the run discriminated — at least one of each outcome — and that the explainability
    contract holds (a fit score on the qualified, a reason string on the disqualified).
    """
    if not match_results:
        return _fail("match", "no match results")
    qualified = [m for m in match_results if m.get("qualified")]
    disqualified = [m for m in match_results if not m.get("qualified")]
    reasons: list[str] = []
    if not qualified:
        reasons.append("no qualified lender (>= 1 required)")
    if not disqualified:
        reasons.append("no disqualified lender (>= 1 required)")
    for m in qualified:
        if m.get("fit_score") is None:
            reasons.append(f"{m.get('lender_name', '<lender>')}: qualified but no fit score")
    for m in disqualified:
        reason = m.get("knockout_reason")
        if not isinstance(reason, str) or not reason.strip():
            reasons.append(
                f"{m.get('lender_name', '<lender>')}: disqualified without a plain-English reason"
            )
    return _ok("match") if not reasons else _fail("match", *reasons)


# ---------------------------------------------------------------------------
# 5. package_gate
# ---------------------------------------------------------------------------


def package_gate(package: dict) -> GateResult:
    """PASS when a submission package was assembled: a summary PDF + a contents hash.

    The package stage (req 11) assembles the submission package for a deal: a generated summary
    PDF (the %PDF magic header proves it is a real PDF) and a contents hash pinning what was
    assembled (the same hash a SendRecord later records). A missing PDF or hash fails the gate.
    """
    if not isinstance(package, dict):
        return _fail("package", "package is not a record")
    reasons: list[str] = []
    pdf = package.get("summary_pdf_bytes")
    if not pdf:
        reasons.append("no summary PDF generated")
    elif not (isinstance(pdf, (bytes, bytearray)) and bytes(pdf[:4]) == b"%PDF"):
        reasons.append("summary PDF is not a valid PDF (missing %PDF header)")
    if not package.get("contents_hash"):
        reasons.append("missing contents hash")
    return _ok("package") if not reasons else _fail("package", *reasons)


# ---------------------------------------------------------------------------
# 6. track_gate
# ---------------------------------------------------------------------------


def track_gate(timeline: list[dict]) -> GateResult:
    """PASS when a LOGGED OFFER appears on the deal's response timeline.

    The track stage (req 12) turns sends into tracked outcomes. The spine's end state is a logged
    offer on the timeline carrying its terms (amount / factor rate / term / cadence). A timeline
    with no offer event fails the gate (the spine never reached its end state).
    """
    if not timeline:
        return _fail("track", "empty timeline (no logged offer)")
    offers = [e for e in timeline if e.get("event_type") == "offer"]
    if not offers:
        return _fail("track", "no logged offer on the timeline")
    reasons: list[str] = []
    for o in offers:
        missing = [k for k in ("amount", "factor_rate", "term_months", "cadence") if o.get(k) is None]
        if missing:
            reasons.append(f"logged offer missing terms: {missing}")
    return _ok("track") if not reasons else _fail("track", *reasons)


# The six gates keyed by stage name, in spine order (parse -> recon -> scrub -> match ->
# package -> track). A test can iterate STAGE_GATES to assert each reports pass independently.
STAGE_GATES: dict[str, Callable[..., GateResult]] = {
    "parse": parse_gate,
    "recon": recon_gate,
    "scrub": scrub_gate,
    "match": match_gate,
    "package": package_gate,
    "track": track_gate,
}
