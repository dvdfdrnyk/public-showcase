"""Merchant-application parser: a signed application PDF -> a validated CanonicalApplication.

This is the SEPARATE, ADDITIVE parser for ``DealFile.fileType = 'application'`` (the bank-statement
parser in :mod:`app.parsing.normalize` is UNTOUCHED). An application is a one-page form, not a
ledger, so the strategy is **label-anchored, section-aware extraction over the digital text layer** —
not transaction-table parsing, OCR, or hardcoded x/y:

  1. Read per-WORD positioned tokens from the PDF text layer (reuse
     :func:`app.parsing.normalize._collect_pdfplumber_tokens` — pdfplumber, text-layer only, the same
     CISO guardrail: no ``.to_image()``/render, no OCR, no network egress) and group them into visual
     rows (:func:`app.parsing.normalize._group_into_rows`).
  2. **Variant detection by label signature** — pick the per-variant field map whose expected label
     tokens are present. An unknown layout matches NO variant -> a structured
     :class:`ApplicationParseError` (routed to Needs Attention; never guess).
  3. **Section-aware, label-anchored extraction** driven by the variant's field map:
       - the **Company Information** section is a two-column grid of UNIQUE labels — each field's value
         is the token(s) to the right of its label, up to the next label on the row;
       - the **Business Owner Information(1)/(2)** section is TWO side-by-side owner blocks that share
         the SAME labels, so each owner row is split at the column midpoint (x) — left -> owner 1,
         right -> owner 2 — and the same right-of-label read runs on each half;
       - the **Legal Entity** field is a CHECKBOX group: the chosen option is marked with an "X" glyph
         drawn as text, so the option immediately following the "X" token is the entity type.

Multi-variant readiness (NO hardcoding): a new form layout is a new :class:`VariantSpec` entry — data,
not code. The engine is variant-agnostic; only the field map names the labels. The reference variant
``standard-v1`` mirrors the production application form, so it doubles as the real-form variant.

PII: owner SSN / date of birth / home address are extracted onto the in-memory CanonicalApplication
but are split off at persistence (see :meth:`CanonicalApplication.to_record_details`) and never
written at rest (Phase 11 gate). Applications are confirmed digital (text layer present); the absence
of an extractable text layer is itself the Needs-Attention signal (a scanned application is Phase 11).
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.parsing.normalize import (
    _collect_pdfplumber_tokens,
    _group_into_rows,
    _parse_date,
    _parse_money,
)
from app.schema.application import (
    ApplicationBusiness,
    ApplicationOwner,
    ApplicationParseMetadata,
    ApplicationRequest,
    CanonicalApplication,
)

_PARSER_VERSION = "application-parser@1"


class ApplicationParseError(RuntimeError):
    """A structured application-parse failure (req 7) routed to Needs Attention.

    Mirrors :class:`app.parsing.normalize.NormalizationError`: carries the file path and a structured
    detail (e.g. ``no extractable text layer`` for a scanned application, or ``no matching variant``
    when the form layout is unrecognized) so the worker surfaces *why* rather than silently passing.
    """

    def __init__(self, message: str, *, path: str, detail: str = "") -> None:
        super().__init__(message)
        self.path = path
        self.detail = detail


# --------------------------------------------------------------------------- #
# Value coercion — by token kind, reusing the statement parser's date/money    #
# --------------------------------------------------------------------------- #

_SSN_RE = re.compile(r"\b\d{3}-?\d{2}-?\d{4}\b")
_EIN_RE = re.compile(r"\b\d{2}-?\d{7}\b")
_PCT_RE = re.compile(r"(\d{1,3}(?:\.\d+)?)\s*%?")
_EMAIL_RE = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


def _coerce(value: str, kind: str) -> object | None:
    """Coerce a raw value string to the field's kind, or ``None`` when it does not parse.

    ``text`` keeps the trimmed string; ``date``/``money`` reuse the statement parser's coercers;
    ``ssn``/``ein``/``email`` validate by shape; ``pct`` extracts the leading number (0..100). A value
    that does not match its kind yields ``None`` (never fabricated)."""
    v = value.strip(" \t-:")
    if not v:
        return None
    if kind == "text":
        return v
    if kind == "date":
        return _parse_date(v, fallback_year=date.today().year)
    if kind == "money":
        m = _parse_money(v)
        return abs(m) if m is not None else None
    if kind == "ssn":
        mt = _SSN_RE.search(v)
        return mt.group(0) if mt else None
    if kind == "ein":
        mt = _EIN_RE.search(v)
        return mt.group(0) if mt else None
    if kind == "email":
        mt = _EMAIL_RE.search(v)
        return mt.group(0) if mt else None
    if kind == "pct":
        mt = _PCT_RE.search(v)
        if not mt:
            return None
        try:
            pct = Decimal(mt.group(1))
        except Exception:  # noqa: BLE001
            return None
        return pct if 0 <= pct <= 100 else None
    return v


# --------------------------------------------------------------------------- #
# Field-map schema — declarative per-variant; the engine below is variant-blind #
# --------------------------------------------------------------------------- #


@dataclass(frozen=True)
class FieldSpec:
    """One label-anchored field: a canonical target, the accepted label text(s), and a value kind.

    For COMPANY fields ``target`` is a dotted path ("business.legal_name" / "request.requested_amount").
    For OWNER fields ``target`` is a bare key the owner-assembler consumes ("full_name", "ssn", ...).
    """

    target: str
    labels: tuple[str, ...]          # accepted label phrases (matched normalized)
    kind: str = "text"               # text | date | money | ssn | ein | email | pct


@dataclass(frozen=True)
class VariantSpec:
    """A complete form layout: its detection signature, section markers, and field maps."""

    variant_id: str
    signature: tuple[str, ...]            # label phrases that must ALL be present to match
    company_header: str                   # normalized text marking the Company section header row
    owner_header: str                     # normalized substring marking the owner-block header row
    auth_header: str                      # normalized text marking the authorizations header (ends owners)
    company_fields: tuple[FieldSpec, ...] = ()
    owner_fields: tuple[FieldSpec, ...] = ()
    stop_labels: tuple[str, ...] = ()     # extra label phrases that delimit values but yield no field
    entity_target: str | None = None      # canonical target for the checkbox entity (business.entity_type)
    entity_label: str = "legal entity"    # the row whose checkbox group selects the entity
    entity_options: tuple[str, ...] = ()   # the checkbox option labels, e.g. ("LLC","Corp","Sole Prop")
    # Maps a checked form option to the stored entity vocabulary — the FE EntityTypeField *values*
    # (ENTITY_TYPE_VALUES = LLC / Corp / SoleProp / Partnership), NOT the display labels — e.g.
    # ("Sole Prop","SoleProp"). An option absent here is stored as-is.
    entity_canonical: tuple[tuple[str, str], ...] = ()


def _norm(s: str) -> str:
    """Lowercase, reduce every non-alphanumeric run to a single space, and trim (label-matching key)."""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s.lower()).split())


# --------------------------------------------------------------------------- #
# The reference variant ("standard-v1") — mirrors the production application form (and the synthetic
# tools/make_demo_applications.py replica). Labels are the form's real static copy, verbatim (incl. the
# form's quirks: "Infomation", "Loan\\Advance", "E-mail Addresss"). A new form = a new VariantSpec.
# --------------------------------------------------------------------------- #

STANDARD_V1 = VariantSpec(
    variant_id="standard-v1",
    signature=("legal company name", "requested financing amount", "social security no",
               "company information"),
    company_header="company information",
    owner_header="business owner infomation",
    auth_header="authorizations",
    company_fields=(
        FieldSpec("business.legal_name", ("legal company name",)),
        FieldSpec("business.industry_name", ("industry",)),
        # Incorporation State and the physical State both carry the business state (same value).
        FieldSpec("business.state", ("incorporation state", "state")),
        FieldSpec("business.ein", ("tax id",), kind="ein"),
        FieldSpec("business.business_address", ("business address",)),
        FieldSpec("business.city", ("city",)),
        FieldSpec("business.zip", ("zip",)),
        FieldSpec("business.business_start_date", ("business start date",), kind="date"),
        FieldSpec("business.phone", ("business telephone",)),
        FieldSpec("request.requested_amount", ("requested financing amount",), kind="money"),
        FieldSpec("request.use_of_funds", ("use of funds",)),
    ),
    owner_fields=(
        FieldSpec("full_name", ("full name",)),
        FieldSpec("ownership_pct", ("ownership",), kind="pct"),
        FieldSpec("home_street", ("home address",)),
        FieldSpec("home_city", ("city",)),
        FieldSpec("home_state", ("state",)),
        FieldSpec("home_zip", ("zip",)),
        FieldSpec("phone", ("phones", "phone")),
        FieldSpec("ssn", ("social security no",), kind="ssn"),
        FieldSpec("date_of_birth", ("date of birth",), kind="date"),
        FieldSpec("email", ("e mails", "e mail addresss", "e mail address")),
    ),
    # The only extra delimiter needed: "legal entity" bounds the Tax ID value before the checkbox group.
    # (The entity options LLC/Corp/Sole Prop are NOT stops — they would clip a legal NAME ending in
    # "LLC"/"Corp"; the checkbox choice is read separately via the "X" glyph. Every other field's value
    # is already bounded by the next real field label on its row, so no other stop labels are needed.)
    stop_labels=("legal entity",),
    entity_target="business.entity_type",
    entity_label="legal entity",
    entity_options=("LLC", "Corp", "Sole Prop"),
    entity_canonical=(("LLC", "LLC"), ("Corp", "Corp"), ("Sole Prop", "SoleProp")),
)

VARIANTS: tuple[VariantSpec, ...] = (STANDARD_V1,)


# --------------------------------------------------------------------------- #
# Row-level label matching + the extraction engine (variant-agnostic)          #
# --------------------------------------------------------------------------- #

_MAX_LABEL_WORDS = 6  # longest label phrase, in PDF tokens, we will try to match at a position


def _row_text(row: dict) -> str:
    return " ".join(t["text"] for t in row["tokens"])


@dataclass
class _LabelIndex:
    """Precomputed label lookup for one field set: every known label phrase + the field producers."""

    all_labels: frozenset                 # every stop-label (fields + extra delimiters)
    field_targets: dict                    # normalized label -> FieldSpec


def _build_label_index(fields: tuple[FieldSpec, ...], stops: tuple[str, ...] = ()) -> _LabelIndex:
    field_targets: dict[str, FieldSpec] = {}
    all_labels: set[str] = set()
    for fs in fields:
        for lab in fs.labels:
            field_targets.setdefault(_norm(lab), fs)
            all_labels.add(_norm(lab))
    for s in stops:
        all_labels.add(_norm(s))
    return _LabelIndex(all_labels=frozenset(all_labels), field_targets=field_targets)


def _match_label_at(tokens: list[dict], i: int, labels: frozenset) -> int | None:
    """Length (in tokens) of the LONGEST known label whose normalized text starts at ``tokens[i]``;
    ``None`` if no label matches there. Longest-match wins so "Business Address" beats a bare prefix."""
    best: int | None = None
    for k in range(1, min(_MAX_LABEL_WORDS, len(tokens) - i) + 1):
        phrase = _norm(" ".join(t["text"] for t in tokens[i : i + k]))
        if phrase in labels:
            best = k  # keep scanning for an even longer match
    return best


def _segment_pairs(tokens: list[dict], index: _LabelIndex) -> list[tuple[FieldSpec, str]]:
    """Tokenize a row's tokens into (FieldSpec, raw value) pairs.

    Walk left-to-right; at each position match the longest known label, then take the value tokens up
    to the NEXT known label (or end). This handles a row that packs several label/value pairs (e.g.
    "City <v>  State <v>  Zip <v>"). Only labels that name a field produce a pair; stop-labels act
    purely as value delimiters.
    """
    n = len(tokens)
    out: list[tuple[FieldSpec, str]] = []
    i = 0
    while i < n:
        k = _match_label_at(tokens, i, index.all_labels)
        if k is None:
            i += 1
            continue
        label_norm = _norm(" ".join(t["text"] for t in tokens[i : i + k]))
        j = i + k
        value_toks: list[str] = []
        while j < n and _match_label_at(tokens, j, index.all_labels) is None:
            value_toks.append(tokens[j]["text"])
            j += 1
        fs = index.field_targets.get(label_norm)
        if fs is not None:
            out.append((fs, " ".join(value_toks)))
        i = j
    return out


def _extract_entity_checkbox(row: dict, options: tuple[str, ...]) -> str | None:
    """The checked entity option: the option label that immediately follows an "X" glyph (drawn as
    text inside the chosen checkbox). ``options`` are matched on their first normalized word."""
    texts = [t["text"] for t in row["tokens"]]
    first_word = {opt: _norm(opt).split()[0] for opt in options}
    for i, t in enumerate(texts):
        if t.strip() == "X":
            for j in range(i + 1, min(i + 3, len(texts))):
                nxt = _norm(texts[j])
                if not nxt:
                    continue
                for opt, fw in first_word.items():
                    if nxt == fw:
                        return opt
                break
    return None


def _owner_split_x(row: dict, owner_header: str) -> float:
    """The x at which an owner row splits into block-1 (left) | block-2 (right).

    Detected from the owner header row: the start of the SECOND owner-block title (its first token's
    x0). Falls back to the horizontal centre of the row's tokens when only one title is present."""
    head_first = _norm(owner_header).split()[0] if owner_header else "business"
    starts = [t["x0"] for t in row["tokens"] if _norm(t["text"]) == head_first]
    if len(starts) >= 2:
        return sorted(starts)[1] - 6
    xs = [t["x0"] for t in row["tokens"]] + [t["x1"] for t in row["tokens"]]
    return (min(xs) + max(xs)) / 2 if xs else 306.0


def _set_dotted(targets: dict, path: str, value: object) -> None:
    """Store a coerced value under a dotted target path ("business.legal_name" -> targets['business']…)."""
    head, _, tail = path.partition(".")
    targets.setdefault(head, {})[tail] = value


def _assemble_owner(d: dict) -> ApplicationOwner | None:
    """Build an ApplicationOwner from a per-owner field dict, or None when the block is empty.

    Splits ``full_name`` into first/last and joins the home street + city + state/zip into a single
    ``home_address`` (the sensitive field). Returns None when no name and no other field was captured
    (an unfilled owner-2 block)."""
    name = d.get("full_name")
    if not name and not any(d.get(k) for k in ("ssn", "email", "phone", "home_street")):
        return None
    first: str | None = name
    last: str | None = None
    if name and " " in name:
        sp = name.index(" ")
        first, last = name[:sp], name[sp + 1 :].strip()

    state_zip = " ".join(x for x in (d.get("home_state"), d.get("home_zip")) if x)
    home = ", ".join(x for x in (d.get("home_street"), d.get("home_city"), state_zip) if x) or None

    pct = d.get("ownership_pct")
    dob = d.get("date_of_birth")
    return ApplicationOwner(
        first_name=first or None,
        last_name=last,
        email=d.get("email"),
        phone=d.get("phone"),
        ownership_pct=pct if isinstance(pct, Decimal) else None,
        ssn=d.get("ssn"),  # type: ignore[arg-type]
        date_of_birth=dob if isinstance(dob, date) else None,
        home_address=home,
    )


def normalize_application(pdf_path: str, *, variant: VariantSpec | None = None) -> CanonicalApplication:
    """Extract a CanonicalApplication from an application PDF via section-aware, label-anchored
    extraction. Detects the variant by label signature when not given; raises ApplicationParseError
    (structured, req 7) when there is no text layer or no matching variant."""
    started = time.monotonic()
    try:
        tokens = _collect_pdfplumber_tokens(pdf_path)
    except Exception as exc:  # noqa: BLE001 — a corrupt/encrypted/non-PDF must route to Needs Attention,
        raise ApplicationParseError(  # not crash. (Multer enforces application/pdf upstream; this is defense.)
            "unreadable application PDF", path=pdf_path, detail=f"{type(exc).__name__}: {exc}"[:300]
        ) from exc
    if not tokens:
        raise ApplicationParseError(
            "no extractable text layer", path=pdf_path,
            detail="application has no digital text layer (scanned application is Phase 11, SR-17)",
        )
    rows = _group_into_rows(tokens)

    if variant is None:
        variant = detect_variant(rows)
    if variant is None:
        raise ApplicationParseError(
            "no matching variant", path=pdf_path,
            detail="form layout did not match any known application variant signature",
        )

    company_idx = _build_label_index(variant.company_fields, variant.stop_labels)
    owner_idx = _build_label_index(variant.owner_fields)
    biz_request: dict[str, dict] = {}
    owner_dicts: dict[int, dict] = {0: {}, 1: {}}
    warnings: list[str] = []

    mode: str | None = None
    mid_x: float | None = None

    for row in rows:
        text = _row_text(row).strip()
        if not text:
            continue
        nt = _norm(text)

        # Section transitions (header rows are markers, not data).
        if mode != "company" and variant.company_header and nt == variant.company_header:
            mode = "company"
            continue
        if variant.owner_header and variant.owner_header in nt:
            mode = "owner"
            mid_x = _owner_split_x(row, variant.owner_header)
            continue
        if variant.auth_header and variant.auth_header in nt:
            mode = "auth"
            continue

        if mode == "company":
            for fs, raw in _segment_pairs(row["tokens"], company_idx):
                coerced = _coerce(raw, fs.kind)
                if coerced is not None:
                    _set_dotted(biz_request, fs.target, coerced)
            if variant.entity_target and variant.entity_label in nt:
                ent = _extract_entity_checkbox(row, variant.entity_options)
                if ent:
                    ent = dict(variant.entity_canonical).get(ent, ent)  # form label -> stored vocab
                    _set_dotted(biz_request, variant.entity_target, ent)
        elif mode == "owner" and mid_x is not None:
            left = [t for t in row["tokens"] if (t["x0"] + t["x1"]) / 2 < mid_x]
            right = [t for t in row["tokens"] if (t["x0"] + t["x1"]) / 2 >= mid_x]
            for col, half in ((0, left), (1, right)):
                for fs, raw in _segment_pairs(half, owner_idx):
                    coerced = _coerce(raw, fs.kind)
                    if coerced is not None:
                        owner_dicts[col][fs.target] = coerced
        # mode == "auth" / None: nothing to extract.

    owners = [o for o in (_assemble_owner(owner_dicts[0]), _assemble_owner(owner_dicts[1])) if o]
    business = ApplicationBusiness(**biz_request.get("business", {}))
    request = ApplicationRequest(**biz_request.get("request", {}))
    latency_ms = int((time.monotonic() - started) * 1000)
    metadata = ApplicationParseMetadata(
        path=pdf_path,
        parser_version=_PARSER_VERSION,
        variant_id=variant.variant_id,
        latency_ms=latency_ms,
        warnings=warnings,
    )
    return CanonicalApplication(owners=owners, business=business, request=request, metadata=metadata)


def detect_variant(rows: list[dict]) -> VariantSpec | None:
    """Pick the variant whose full label signature is present in the document; None if none match.

    A label is 'present' when its normalized phrase appears as a contiguous token run on some row —
    the same matcher the extractor uses, so detection and extraction agree."""
    for variant in VARIANTS:
        sig = {_norm(s) for s in variant.signature}
        sig_set = frozenset(sig)
        present: set[str] = set()
        for row in rows:
            toks = row["tokens"]
            for i in range(len(toks)):
                k = _match_label_at(toks, i, sig_set)
                if k is not None:
                    present.add(_norm(" ".join(t["text"] for t in toks[i : i + k])))
        if sig <= present:
            return variant
    return None


def parse_application(pdf_path: str) -> CanonicalApplication:
    """Public entrypoint: parse an application PDF to a validated CanonicalApplication.

    Thin wrapper over :func:`normalize_application` (the text-layer read + variant detection +
    section-aware extraction). Raises :class:`ApplicationParseError` on no-text-layer / no-variant,
    so the caller routes the file to Needs Attention rather than persisting a half-built record.
    """
    return normalize_application(pdf_path)


def _cli_result(pdf_path: str) -> dict:
    """Parse one application and return the SYNCHRONOUS-parse JSON envelope (the api contract).

    On success: ``{"ok": true, "application": {<CanonicalApplication>}, "recordDetails": {<non-sensitive>},
    "sensitiveOwners": [<transient ssn/dob/home>]}`` — the api persists ``recordDetails`` and forwards
    ``sensitiveOwners`` to the FE for in-session use only (session-bound PII; never stored). On a
    structured failure: ``{"ok": false, "error": {"message": ..., "detail": ...}}``.
    """
    try:
        app = parse_application(pdf_path)
    except ApplicationParseError as exc:
        return {"ok": False, "error": {"message": str(exc), "detail": exc.detail}}
    except Exception as exc:  # noqa: BLE001 — last-resort guard: emit a structured envelope, never a traceback
        return {"ok": False, "error": {"message": "unexpected parse failure",
                                       "detail": f"{type(exc).__name__}: {exc}"[:300]}}
    return {
        "ok": True,
        "application": app.model_dump(mode="json"),
        "scalars": app.to_scalars(),
        "recordDetails": app.to_record_details(),
        "sensitiveOwners": app.sensitive_owners(),
        "autofill": app.to_autofill(),
    }


if __name__ == "__main__":  # `python -m app.parsing.application <pdf>` -> the api parse contract (JSON)
    import argparse
    import json
    import sys

    ap = argparse.ArgumentParser(description="Parse a merchant application PDF (JSON envelope out).")
    ap.add_argument("pdf", help="path to the application PDF")
    args = ap.parse_args()
    result = _cli_result(args.pdf)
    print(json.dumps(result))
    sys.exit(0 if result.get("ok") else 1)
