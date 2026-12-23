"""One-page summary-sheet PDF for a scrubbed deal (req 8) — reportlab, pure-Python.

``generate_summary_pdf`` renders a single institutional summary sheet: the headline scrub
metrics (true revenue, ADB, negative days, NSF count, deposits per month, MoM trend), the
detected-positions table (funder / cadence / estimated payment / estimated burden / status),
and the per-month reconciliation verdicts. It is a DATA PDF only (no design-token CSS fidelity
needed; weasyprint is deferred per RESEARCH Open Q3) and is assembled into the full submission
package in 10-13.

Voice rules (req 14): declarative copy, no exclamation marks, no em dashes, no emoji. The
generated text is kept ASCII-clean so the PDF content stays plain and reviewable.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# A conservative ASCII sanitizer so no em dash / emoji slips into the PDF text (req 14).
_REPLACEMENTS = {
    "—": "-",  # em dash -> hyphen
    "–": "-",  # en dash -> hyphen
    "’": "'",  # right single quote -> apostrophe
    "‘": "'",
    "“": '"',
    "”": '"',
    "!": ".",  # no exclamation marks
}


def _clean(text: Any) -> str:
    """Render a value as declarative, ASCII-clean text (no !/em-dash/emoji per req 14)."""
    s = str(text)
    for bad, good in _REPLACEMENTS.items():
        s = s.replace(bad, good)
    # Strip any remaining non-ASCII (emoji / exotic punctuation) defensively.
    return s.encode("ascii", "ignore").decode("ascii")


def _metric_value(record: dict) -> str:
    """Pull the headline value out of a ScrubMetric-shaped record's value payload."""
    value = record.get("value")
    if isinstance(value, dict):
        return _clean(value.get("value", ""))
    return _clean(value)


# The §8/§9/§12 profile-section metric names (read from the SAME canonical scrub_records the
# matcher reads -- D-13: the PDF renders the consolidated profile data, never a summary box).
_OBLIGATION_METRIC_NAMES = ("fixed_obligations_total", "dscr_proxy")
_CAPACITY_METRIC_NAMES = (
    "supportable_advance_low",
    "supportable_advance_high",
    "residual_payment_capacity",
    "holdback_capacity",
)


def _records_by_name(scrub_records: list[dict]) -> dict[str, dict]:
    """Index the ScrubMetric-shaped records by name for the §8/§12 section lookups."""
    return {rec.get("name", ""): rec for rec in scrub_records}


def generate_summary_pdf(
    deal_id: str,
    scrub_records: list[dict],
    positions: list[dict],
    recon_results: list[dict],
    out_path: str,
    consistency_checks: list[dict] | None = None,
) -> str:
    """Render the one-page summary sheet to ``out_path`` and return the path.

    Args:
        deal_id: the deal this sheet summarizes (shown in the header).
        scrub_records: the ScrubMetric-shaped records ({name, value:{value, basis}, inputs}). This
            is the SAME canonical profile data the matcher reads (D-13) -- the §8 obligation/DSCR
            and §12 capacity sections are rendered from these records, never from a summary box.
        positions: detected positions ({funder_guess, cadence, estimated_payment, ...}).
        recon_results: per-month recon verdicts ({month?, passed, delta?}).
        out_path: the filesystem path to write the PDF to.
        consistency_checks: the §9 identity/consistency check results
            ({check, bucket, similarity, compared:{statement, application}, detail}) the api
            computed (D-03). Each carries BOTH compared values + the similarity % (D-02). Optional
            -- when absent the §9 section is omitted (a deal not yet cross-referenced).

    Returns the ``out_path`` (the caller persists it to SubmissionPackage.summaryPath in 10-13).
    """
    doc = SimpleDocTemplate(
        out_path,
        pagesize=letter,
        topMargin=0.7 * inch,
        bottomMargin=0.7 * inch,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        title=_clean(f"Scrub Summary {deal_id}"),
    )

    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=styles["Heading1"], fontSize=16, spaceAfter=4)
    h2 = ParagraphStyle("h2", parent=styles["Heading2"], fontSize=11, spaceBefore=10, spaceAfter=4)
    body = ParagraphStyle("body", parent=styles["Normal"], fontSize=8, leading=10)

    flow: list = []
    flow.append(Paragraph(_clean("Merchant Scrub Summary"), h1))
    flow.append(Paragraph(_clean(f"Deal: {deal_id}"), body))
    flow.append(Spacer(1, 6))

    # --- Headline scrub metrics ------------------------------------------------------------
    flow.append(Paragraph(_clean("Derived metrics"), h2))
    metric_rows = [["Metric", "Value", "Basis"]]
    for rec in scrub_records:
        name = _clean(rec.get("name", ""))
        value = _metric_value(rec)
        basis = ""
        if isinstance(rec.get("value"), dict):
            basis = _clean(rec["value"].get("basis", ""))
        metric_rows.append([name, value, Paragraph(basis, body)])
    metric_table = Table(metric_rows, colWidths=[1.6 * inch, 1.3 * inch, 4.1 * inch])
    metric_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f2937")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d1d5db")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f3f4f6")]),
            ]
        )
    )
    flow.append(metric_table)

    # --- Detected positions ----------------------------------------------------------------
    flow.append(Paragraph(_clean("Detected positions (review)"), h2))
    if positions:
        pos_rows = [["Funder", "Cadence", "Est. payment", "Est. burden", "Status"]]
        for p in positions:
            pos_rows.append(
                [
                    _clean(p.get("funder_guess", "")),
                    _clean(p.get("cadence", "")),
                    _clean(p.get("estimated_payment", "")),
                    _clean(p.get("estimated_burden", "")),
                    _clean(p.get("status", "")),
                ]
            )
        pos_table = Table(pos_rows, colWidths=[2.4 * inch, 1.0 * inch, 1.3 * inch, 1.3 * inch, 1.0 * inch])
        pos_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f2937")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d1d5db")),
                ]
            )
        )
        flow.append(pos_table)
    else:
        flow.append(Paragraph(_clean("No existing positions detected."), body))

    # --- Per-month reconciliation ----------------------------------------------------------
    flow.append(Paragraph(_clean("Reconciliation by month"), h2))
    recon_rows = [["Month", "Result", "Delta"]]
    for i, r in enumerate(recon_results, start=1):
        month = _clean(r.get("month", f"Month {i}"))
        result = "PASS" if r.get("passed") else "FAIL"
        delta = _clean(r.get("delta", ""))
        recon_rows.append([month, result, delta])
    recon_table = Table(recon_rows, colWidths=[2.0 * inch, 1.5 * inch, 3.5 * inch])
    recon_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f2937")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d1d5db")),
            ]
        )
    )
    flow.append(recon_table)

    by_name = _records_by_name(scrub_records)

    def _section_table(rows: list[list], col_widths: list[float]) -> Table:
        t = Table(rows, colWidths=col_widths)
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f2937")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d1d5db")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f3f4f6")]),
                ]
            )
        )
        return t

    # --- Section 8: fixed-obligations summary + DSCR (from the canonical scrub records) -----
    flow.append(Paragraph(_clean("Obligations and DSCR (section 8)"), h2))
    obligation_rows = [["Metric", "Value", "Basis"]]
    has_obligation = False
    for name in _OBLIGATION_METRIC_NAMES:
        rec = by_name.get(name)
        if rec is None:
            continue
        has_obligation = True
        basis = _clean(rec["value"].get("basis", "")) if isinstance(rec.get("value"), dict) else ""
        obligation_rows.append([_clean(name), _metric_value(rec), Paragraph(basis, body)])
    if has_obligation:
        flow.append(_section_table(obligation_rows, [1.8 * inch, 1.3 * inch, 3.9 * inch]))
    else:
        flow.append(Paragraph(_clean("No obligation or DSCR data available."), body))

    # --- Section 9: identity and consistency discrepancies (with the similarity %) ----------
    flow.append(Paragraph(_clean("Identity and consistency (section 9)"), h2))
    if consistency_checks:
        consistency_rows = [["Check", "Result", "Similarity", "Statement", "Application"]]
        for c in consistency_checks:
            compared = c.get("compared", {}) if isinstance(c.get("compared"), dict) else {}
            consistency_rows.append(
                [
                    _clean(c.get("check", "")),
                    _clean(c.get("bucket", "")),
                    _clean(f"{c.get('similarity', '')}%"),
                    Paragraph(_clean(compared.get("statement", "")), body),
                    Paragraph(_clean(compared.get("application", "")), body),
                ]
            )
        flow.append(
            _section_table(
                consistency_rows,
                [1.4 * inch, 0.9 * inch, 0.9 * inch, 1.9 * inch, 1.9 * inch],
            )
        )
    else:
        flow.append(Paragraph(_clean("No consistency checks have been run for this deal."), body))

    # --- Section 12: generic funding capacity (from the canonical scrub records) ------------
    flow.append(Paragraph(_clean("Funding capacity (section 12)"), h2))
    capacity_rows = [["Metric", "Value", "Basis"]]
    has_capacity = False
    for name in _CAPACITY_METRIC_NAMES:
        rec = by_name.get(name)
        if rec is None:
            continue
        has_capacity = True
        basis = _clean(rec["value"].get("basis", "")) if isinstance(rec.get("value"), dict) else ""
        capacity_rows.append([_clean(name), _metric_value(rec), Paragraph(basis, body)])
    if has_capacity:
        flow.append(_section_table(capacity_rows, [1.8 * inch, 1.3 * inch, 3.9 * inch]))
    else:
        flow.append(Paragraph(_clean("No funding-capacity estimate available."), body))

    flow.append(Spacer(1, 10))
    flow.append(
        Paragraph(
            _clean(
                "This summary is derived from the canonical transactions. Each derived number "
                "stores the inputs it was computed from. The obligations, consistency, and "
                "capacity sections read the same consolidated profile data the matching engine "
                "reads. Detected positions are shown for review."
            ),
            body,
        )
    )

    doc.build(flow)
    return out_path
