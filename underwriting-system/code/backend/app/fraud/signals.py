"""Fraud signals as NAMED flags, not a score (req 8).

Fraud detection surfaces a list of named flags so a broker sees exactly which corroborating
signal fired and why. There is deliberately NO numeric fraud score: a score hides the basis,
whereas a named flag with a human-readable detail keeps the signal explainable (the same
explanation discipline the scrub metrics follow). The flags:

    pdf_metadata_modified — the file was modified AFTER the statement date (an explicit boolean
                            OR derived from statement_date vs file_modified_date), or a PDF EDITOR
                            (not a bank statement generator) produced it. Selling-state (b).
    reconciliation_break  — any statement month FAILED the $0.01 recon gate (corroborates a
                            tampering or extraction problem; the recon delta + the localized
                            break day from the 10-07 running balance are the basis).
    font_inconsistency    — font metadata variance across the document, computed from the
                            opendataloader per-element (font, size) distribution (an anomalous
                            run is a likely pasted-in region); a legacy font_anomaly boolean is
                            also honored. Surfaced WHERE the element metadata is available.
    missing_month         — a gap in the consecutive 3-month sequence (a month was withheld),
                            including a gap that crosses a year boundary.

Each flag is ``{name, detail, severity}``. The detail copy is declarative — no exclamation
marks, no em dashes, no emoji (req 14).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.fraud import config as _cfg
from app.reconciliation.running_balance import recompute_running


# PDF producers that indicate an editor rather than a bank's statement generator. The producer
# string is advisory; the modified-after-date signal is the stronger basis. The token list is
# matched case-insensitively against the producer string (substring), so "Foxit PhantomPDF
# Editor" and "PDF Editor 6.1" both resolve to an editor.
_EDITOR_PRODUCER_TOKENS = (
    "EDITOR",
    "ACROBAT",
    "PHOTOSHOP",
    "ILLUSTRATOR",
    "FOXIT",
    "PHANTOMPDF",
    "PDF-XCHANGE",
    "NITRO",
    "PDFTK",
    "GHOSTSCRIPT",
)


def _flag(name: str, detail: str, severity: str = "warning") -> dict:
    return {"name": name, "detail": detail, "severity": severity}


def _parse_iso_date(value) -> date | None:
    """Best-effort parse of an ISO date / datetime string into a date (None if unparseable)."""
    if not value:
        return None
    if isinstance(value, date):
        return value
    s = str(value).strip()
    if not s:
        return None
    # Take the date portion of an ISO datetime ("2026-06-03T..." or "2026-06-03 ...").
    head = s.replace("T", " ").split(" ", 1)[0]
    try:
        return date.fromisoformat(head)
    except ValueError:
        return None


def _modified_after_statement(parse_metadata: dict) -> bool:
    """True when the file was modified after the statement date.

    Honors an explicit ``modified_after_statement_date`` boolean when present; otherwise DERIVES
    it by comparing ``file_modified_date`` against ``statement_date`` (both ISO), so a broadened
    metadata shape that carries the two dates but not the pre-computed boolean is still detected.
    """
    if "modified_after_statement_date" in parse_metadata:
        return bool(parse_metadata.get("modified_after_statement_date"))
    stmt = _parse_iso_date(parse_metadata.get("statement_date"))
    modified = _parse_iso_date(parse_metadata.get("file_modified_date"))
    if stmt is not None and modified is not None:
        return modified > stmt
    return False


def _pdf_metadata_modified(parse_metadata: dict) -> dict | None:
    """Flag a PDF whose metadata indicates post-statement modification or an editor producer."""
    if not parse_metadata:
        return None
    producer = str(parse_metadata.get("producer", ""))
    modified_after = _modified_after_statement(parse_metadata)
    producer_is_editor = any(tok in producer.upper() for tok in _EDITOR_PRODUCER_TOKENS)
    if not (modified_after or producer_is_editor):
        return None
    parts = []
    if modified_after:
        parts.append("file modified after statement date")
    if producer:
        parts.append(f"producer '{producer}'")
    detail = "PDF metadata: " + ", ".join(parts) + ". Manual review recommended."
    return _flag("pdf_metadata_modified", detail)


def _reconciliation_break(recon_results: list[dict]) -> dict | None:
    """Flag when any statement month failed the recon gate; the delta + localized day are the basis.

    Each failed month may carry a ``break_day`` (the day the running balance first diverged, from
    the 10-07 running-balance localization) and a ``period`` label; both are surfaced in the detail
    so the broker sees WHERE the statement broke, not just THAT it broke.
    """
    failed = [r for r in (recon_results or []) if not r.get("passed", True)]
    if not failed:
        return None
    deltas = [str(r.get("delta", "")) for r in failed if r.get("delta") is not None]
    delta_text = f" Variance {', '.join(deltas)}." if deltas else ""
    break_days = [str(r.get("break_day")) for r in failed if r.get("break_day")]
    break_text = f" Running balance first diverged on {', '.join(break_days)}." if break_days else ""
    detail = (
        f"{len(failed)} statement month(s) did not reconcile within the tolerance."
        f"{delta_text}{break_text} Manual review recommended."
    )
    return _flag("reconciliation_break", detail)


def _missing_month(statement_months: list[date]) -> dict | None:
    """Flag a gap in the consecutive-month sequence (a withheld month)."""
    if not statement_months or len(statement_months) < 2:
        return None
    # Normalize to (year, month) and find gaps in the consecutive sequence.
    months = sorted({(d.year, d.month) for d in statement_months})
    missing: list[str] = []
    for i in range(len(months) - 1):
        y, m = months[i]
        ny, nm = months[i + 1]
        # walk month-by-month from (y,m) to (ny,nm)
        cur_y, cur_m = y, m
        while True:
            cur_m += 1
            if cur_m > 12:
                cur_m = 1
                cur_y += 1
            if (cur_y, cur_m) == (ny, nm):
                break
            missing.append(f"{cur_y}-{cur_m:02d}")
    if not missing:
        return None
    detail = (
        f"Gap in the statement sequence. Month(s) missing: {', '.join(missing)}. "
        "A complete consecutive series is expected."
    )
    return _flag("missing_month", detail)


# A (font, size) combination is an anomalous "run" when it accounts for at least one element but
# no more than this fraction of the body. A pasted-in row in a different font is rare relative to
# the dominant statement body; a structural header font recurs often enough to clear this ceiling.
_FONT_ANOMALY_MAX_SHARE = 0.10
# Below this many total elements the distribution is too small to judge an anomaly reliably.
_FONT_MIN_ELEMENTS = 10


def _font_distribution_anomaly(font_elements: list[dict]) -> list[str] | None:
    """Detect an anomalous (font, size) run within the element distribution.

    Compares the per-element (font, size) distribution: the dominant combination is the statement
    body; a combination that appears but accounts for <= _FONT_ANOMALY_MAX_SHARE of all elements
    (and is not the dominant one) is an anomalous run — a likely pasted-in / edited region. Returns
    the distinct anomalous font names, or None when the distribution is uniform / too small / only
    naturally varied (a recurring header font is above the share ceiling, so it is not flagged).
    """
    elements = [e for e in (font_elements or []) if isinstance(e, dict) and e.get("font")]
    total = len(elements)
    if total < _FONT_MIN_ELEMENTS:
        return None
    counts = Counter((str(e.get("font")), e.get("size")) for e in elements)
    dominant_combo, _ = counts.most_common(1)[0]
    anomalous_fonts: list[str] = []
    for (font, _size), count in counts.items():
        if (font, _size) == dominant_combo:
            continue
        if count / total <= _FONT_ANOMALY_MAX_SHARE:
            anomalous_fonts.append(font)
    if not anomalous_fonts:
        return None
    return sorted(set(anomalous_fonts))


def _font_inconsistency(parse_metadata: dict) -> dict | None:
    """Flag font metadata variance where the parser surfaced it (an element-level signal).

    Two inputs are supported. Preferred: ``font_elements`` — a list of per-element
    ``{font, size}`` records from the opendataloader parse output (10-05); an anomalous run is
    computed from the (font, size) distribution. Legacy: a pre-computed ``font_anomaly`` boolean
    (+ optional ``fonts`` list) is still honored for back-compat with the 10-09 shape.
    """
    if not parse_metadata:
        return None

    anomalous = _font_distribution_anomaly(parse_metadata.get("font_elements") or [])
    if anomalous:
        detail = (
            "Font metadata varies within the document "
            f"(anomalous font run: {', '.join(anomalous)}). "
            "This can indicate an edited region. Manual review recommended."
        )
        return _flag("font_inconsistency", detail)

    if parse_metadata.get("font_anomaly"):
        fonts = parse_metadata.get("fonts") or []
        distinct = sorted(set(str(f) for f in fonts))
        detail = (
            "Font metadata varies within the document"
            + (f" (fonts: {', '.join(distinct)})" if distinct else "")
            + ". This can indicate an edited region. Manual review recommended."
        )
        return _flag("font_inconsistency", detail)
    return None


# ===========================================================================================
# §10 statistical / behavioral signals (REQ-5, D-10/D-11). Each is DETERMINISTIC (no wall-clock,
# no randomness — D-15), ADVISORY (returns a flag or None, never raises / blocks parsing), and
# reads every threshold from app.fraud.config (cfg) so a config change flips the outcome (REQ-5
# acceptance). The Benford test is hand-rolled in Decimal (no third-party stats package).
# ===========================================================================================

# Benford expected first-digit frequencies are the closed-form constants log10(1 + 1/d) for
# d in 1..9. We precompute them as exact Decimals (12 significant digits is far beyond the MAD
# precision we compare at) so the test pulls in no math/stats library.
_BENFORD_EXPECTED: dict[int, Decimal] = {
    1: Decimal("0.301029995664"),
    2: Decimal("0.176091259056"),
    3: Decimal("0.124938736608"),
    4: Decimal("0.096910013008"),
    5: Decimal("0.079181246048"),
    6: Decimal("0.066946789631"),
    7: Decimal("0.057991946978"),
    8: Decimal("0.051152522447"),
    9: Decimal("0.045757490561"),
}


def _amount_of(txn) -> Decimal | None:
    """Read a transaction's signed amount whether it is a dict or an object (None if absent)."""
    if isinstance(txn, dict):
        value = txn.get("amount")
    else:
        value = getattr(txn, "amount", None)
    if value is None:
        return None
    return value if isinstance(value, Decimal) else Decimal(str(value))


def _leading_digit(amount: Decimal) -> int | None:
    """The first significant digit (1..9) of |amount|, or None for a zero / sub-unit-only value."""
    for ch in str(abs(amount)):
        if ch.isdigit() and ch != "0":
            return int(ch)
    return None


def _benford_amounts(txns, cfg) -> list[Decimal]:
    """Select the amount set the leading-digit test runs over, per cfg.BENFORD_SET."""
    selected: list[Decimal] = []
    for txn in txns or []:
        amount = _amount_of(txn)
        if amount is None:
            continue
        if cfg.BENFORD_SET == "deposits" and amount <= 0:
            continue  # deposits-only: skip debits / zero memos
        selected.append(amount)
    return selected


def _benford_deviation(txns, cfg=_cfg) -> dict | None:
    """Benford leading-digit conformity over the selected amounts (hand-rolled, Decimal).

    Below ``cfg.BENFORD_MIN_SAMPLE`` the sample is too small for a reliable leading-digit test, so
    we emit a low-confidence INFO flag surfacing the actual count (T-105-08: never a misleading
    green). Otherwise we compute the observed first-digit distribution as pure integer counts, take
    the mean absolute deviation (MAD) from the expected log10(1+1/d) frequencies in Decimal, and
    return a ``benford_deviation`` warning when MAD exceeds ``cfg.BENFORD_MAD_THRESHOLD``.
    """
    amounts = _benford_amounts(txns, cfg)
    digits = [d for d in (_leading_digit(a) for a in amounts) if d is not None]
    n = len(digits)
    if n < cfg.BENFORD_MIN_SAMPLE:
        return _flag(
            "benford_low_confidence",
            (
                f"Sample of {n} is below the {cfg.BENFORD_MIN_SAMPLE} minimum for a reliable "
                "leading-digit test. Marked low confidence."
            ),
            "info",
        )
    counts = Counter(digits)
    total = Decimal(n)
    abs_devs = [
        abs(Decimal(counts.get(d, 0)) / total - _BENFORD_EXPECTED[d]) for d in range(1, 10)
    ]
    mad = sum(abs_devs, Decimal("0")) / Decimal(9)
    if mad > cfg.BENFORD_MAD_THRESHOLD:
        return _flag(
            "benford_deviation",
            (
                f"Leading-digit distribution over {n} amounts deviates from the expected "
                f"Benford pattern (mean absolute deviation {mad:.4f} exceeds the "
                f"{cfg.BENFORD_MAD_THRESHOLD} bound). Manual review recommended."
            ),
        )
    return None


@dataclass(frozen=True)
class _BalanceTxn:
    """The minimal dated/signed/printed shape recompute_running walks (adapts dict or object)."""

    date: date
    amount: Decimal
    balance_after: Decimal | None


def _as_balance_txn(txn) -> _BalanceTxn | None:
    """Adapt a dict- or object-shaped transaction to the recompute_running input shape."""
    if isinstance(txn, dict):
        day, amount, printed = txn.get("date"), txn.get("amount"), txn.get("balance_after")
    else:
        day = getattr(txn, "date", None)
        amount = getattr(txn, "amount", None)
        printed = getattr(txn, "balance_after", None)
    if day is None or amount is None:
        return None
    amount = amount if isinstance(amount, Decimal) else Decimal(str(amount))
    if printed is not None and not isinstance(printed, Decimal):
        printed = Decimal(str(printed))
    return _BalanceTxn(date=day, amount=amount, balance_after=printed)


def _impossible_sequence(opening: Decimal, txns_in_order) -> dict | None:
    """Flag a printed running balance that diverges from the recompute (a phantom jump).

    Reuses the existing balance walk (reconciliation/running_balance.recompute_running): we carry
    the opening balance forward over the signed amounts and compare to each printed balance_after.
    The FIRST divergent printed day (``first_break``) localizes an impossible sequence — a printed
    balance that changed with no corresponding transaction.
    """
    adapted = [t for t in (_as_balance_txn(x) for x in (txns_in_order or [])) if t is not None]
    if not adapted:
        return None
    opening = opening if isinstance(opening, Decimal) else Decimal(str(opening))
    result = recompute_running(opening, adapted)
    first_break = result.get("first_break")
    if first_break is None:
        return None
    return _flag(
        "impossible_sequence",
        (
            f"The printed running balance diverges from the recomputed balance on "
            f"{first_break.isoformat()}, indicating a balance change with no corresponding "
            "transaction. Manual review recommended."
        ),
    )


def _rounding_anomaly(txns, cfg=_cfg) -> dict | None:
    """Flag an improbable cluster of round-number amounts (exact multiples of cfg.ROUNDING_UNIT)."""
    amounts = [a for a in (_amount_of(t) for t in (txns or [])) if a is not None and a != 0]
    if not amounts:
        return None
    unit = cfg.ROUNDING_UNIT
    round_count = sum(1 for a in amounts if abs(a) % unit == 0)
    fraction = Decimal(round_count) / Decimal(len(amounts))
    if fraction > cfg.ROUNDING_CLUSTER_PCT:
        pct = (fraction * Decimal(100)).quantize(Decimal("0.1"))
        return _flag(
            "rounding_anomaly",
            (
                f"{round_count} of {len(amounts)} amounts ({pct}%) are exact multiples of "
                f"{unit}, an improbable cluster of round figures. Manual review recommended."
            ),
        )
    return None


def _statement_fingerprint(parse_metadata: dict) -> tuple | None:
    """Build a (producer, page_count, dominant_font, element_count_bucket) structural fingerprint.

    A born-digital statement's structure is captured by its producer string, page count, the most
    common font, and the (bucketed) number of font elements. Two months that should be produced
    independently sharing a byte-identical fingerprint is the analog of identical scanned
    statements (D-11). Returns None when there is no usable metadata to fingerprint.
    """
    if not parse_metadata:
        return None
    producer = str(parse_metadata.get("producer", "") or "")
    resource_proxy = parse_metadata.get("resource_proxy") or {}
    page_count = resource_proxy.get("pages")
    font_elements = parse_metadata.get("font_elements") or []
    # The font_elements may be plain strings ("Helvetica:9") or {font,size} dicts; normalize both.
    fonts: list[str] = []
    for el in font_elements:
        if isinstance(el, dict):
            fonts.append(f"{el.get('font')}:{el.get('size')}")
        else:
            fonts.append(str(el))
    dominant_font = Counter(fonts).most_common(1)[0][0] if fonts else None
    # Bucket the element count so a one-element difference does not break an otherwise-shared
    # template (provisional bucket width of 5).
    element_count_bucket = len(fonts) // 5
    if not producer and dominant_font is None and page_count is None:
        return None
    return (producer, page_count, dominant_font, element_count_bucket)


def _template_reuse(per_statement_metadata: list[dict], cfg=_cfg) -> dict | None:
    """Flag when cfg.TEMPLATE_FINGERPRINT_MIN_MATCHES+ statements share an identical fingerprint.

    Lower severity (info): same-bank statements legitimately share structure, so this is a review
    prompt, not an accusation. Runs over ALL of a deal's statements (the per-deal compute site).
    """
    fingerprints = [
        fp for fp in (_statement_fingerprint(m) for m in (per_statement_metadata or [])) if fp
    ]
    if len(fingerprints) < cfg.TEMPLATE_FINGERPRINT_MIN_MATCHES:
        return None
    counts = Counter(fingerprints)
    top_fp, top_n = counts.most_common(1)[0]
    if top_n >= cfg.TEMPLATE_FINGERPRINT_MIN_MATCHES:
        return _flag(
            "template_reuse",
            (
                f"{top_n} statements share an identical producer and font fingerprint "
                f"(producer '{top_fp[0]}'), which is improbable for independently produced "
                "months. Manual review recommended."
            ),
            "info",
        )
    return None


def statistical_signals_for_deal(
    statements: list[dict], *, recon_results: list[dict] | None = None
) -> list[dict]:
    """Run the four §10 signals over ALL of a deal's reconciled statements (BLOCKER 2 fix).

    This is the per-deal compute site: template-reuse runs over the full per-statement metadata
    list; Benford runs over the POOLED transaction sample across the deal; impossible-sequence and
    rounding run per statement and are deduped (the same signal firing on two statements yields a
    single flag with the first-firing detail). Every input (period dates, opening balances) is
    DATA carried on the statement dicts — never wall-clock (D-15). Advisory: returns a list and
    never raises (a malformed statement is skipped, not fatal).

    Args:
        statements: the deal's statements, each a dict carrying ``transactions`` (signed-amount
            canonical txns), an optional ``beginning_balance``/``opening`` (for impossible-sequence)
            and a ``parse_metadata`` dict (for template-reuse).
        recon_results: the per-statement recon verdicts (accepted for parity with the orchestrator;
            the §10 signals here operate on the statement data directly).

    Returns a list of ``{name, detail, severity}`` flags (deduped by name).
    """
    flags: list[dict] = []

    pooled_txns: list = []
    metadata_list: list[dict] = []
    for stmt in statements or []:
        try:
            txns = (stmt.get("transactions") if isinstance(stmt, dict) else None) or []
            pooled_txns.extend(txns)
            meta = (stmt.get("parse_metadata") if isinstance(stmt, dict) else None) or {}
            if meta:
                metadata_list.append(meta)

            # Per-statement signals: impossible-sequence (needs an opening) + rounding.
            opening = None
            if isinstance(stmt, dict):
                opening = stmt.get("beginning_balance", stmt.get("opening"))
            if opening is not None and txns:
                seq = _impossible_sequence(opening, txns)
                if seq is not None:
                    flags.append(seq)
            if txns:
                rounding = _rounding_anomaly(txns, _cfg)
                if rounding is not None:
                    flags.append(rounding)
        except Exception:  # noqa: BLE001 - advisory: a malformed statement is skipped, not fatal
            continue

    # Deal-level signals: Benford over the pooled sample + template-reuse over all metadata.
    try:
        if pooled_txns:
            benford = _benford_deviation(pooled_txns, _cfg)
            # Only the deviation (warning) is a deal-level §10 flag; the low-confidence info note is
            # informative but is also surfaced so a thin deal is never silently treated as clean.
            if benford is not None:
                flags.append(benford)
        if metadata_list:
            template = _template_reuse(metadata_list, _cfg)
            if template is not None:
                flags.append(template)
    except Exception:  # noqa: BLE001 - advisory
        pass

    # Dedupe by flag name (a per-statement signal firing twice yields one flag).
    deduped: dict[str, dict] = {}
    for f in flags:
        deduped.setdefault(f["name"], f)
    return list(deduped.values())


def fraud_signals(
    *,
    statement_months: list[date],
    recon_results: list[dict],
    parse_metadata: dict,
    transactions: list | None = None,
    opening: Decimal | None = None,
    per_statement_metadata: list[dict] | None = None,
) -> list[dict]:
    """Produce the named fraud flags for a deal (req 8).

    Args:
        statement_months: the period-start date of each parsed statement (for the gap check).
        recon_results: one dict per month with at least ``{"passed": bool}`` (and ``delta`` +
            optional ``break_day`` for the failed-month basis) — the recon verdicts from the
            reconciliation gate.
        parse_metadata: the statement parse metadata — ``producer`` / ``statement_date`` +
            ``file_modified_date`` (or a pre-computed ``modified_after_statement_date``) /
            ``font_elements`` (per-element ``{font, size}``) or a legacy ``font_anomaly`` boolean.
        transactions: the statement's signed-amount transactions (the §10 Benford + rounding +
            impossible-sequence inputs). Optional/defaulted so the existing doc-metadata callers
            (test_fraud.py / test_fraud_breadth.py) are unaffected when they omit it.
        opening: the beginning balance for the impossible-sequence balance walk (optional).
        per_statement_metadata: the per-statement metadata list for the cross-month template-reuse
            signal (optional). The richer per-deal compute lives in
            :func:`statistical_signals_for_deal`; here the four §10 candidates are appended only
            from the inputs that happen to be supplied so a single-statement caller still benefits.

    Returns a list of ``{name, detail, severity}`` flags. An empty list means no signal fired.
    """
    candidates = [
        _pdf_metadata_modified(parse_metadata),
        _reconciliation_break(recon_results),
        _font_inconsistency(parse_metadata),
        _missing_month(statement_months),
        # §10 statistical/behavioral candidates (REQ-5). cfg-gated, advisory: each returns a flag
        # or None and only appends to the list — it NEVER blocks parsing. Appended only when its
        # input is supplied so the existing doc-metadata callers stay green (additive signature).
        _benford_deviation(transactions, _cfg) if transactions else None,
        _rounding_anomaly(transactions, _cfg) if transactions else None,
        _impossible_sequence(opening, transactions) if (opening is not None and transactions) else None,
        _template_reuse(per_statement_metadata, _cfg) if per_statement_metadata else None,
    ]
    return [f for f in candidates if f is not None]
