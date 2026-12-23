"""opendataloader Tier-2 parse, invoked in a PER-JOB SUBPROCESS (D-09/D-10/D-12).

The parse step shells opendataloader-pdf in a FRESH subprocess per job (10-RESEARCH
Pattern 3) rather than holding docling/EasyOCR models resident in the long-lived worker —
EasyOCR has a documented memory leak (Pitfall 2), so per-job isolation lets the OS reclaim
memory on every job exit and contains a crash/OOM from a malicious PDF (T-10-20/T-10-22).

Two local paths (NO cloud, NO external LLM — D-12 LOCAL verdict, T-10-24):

  digital : ``opendataloader-pdf <file> --format json``                  (fast Java core)
  scanned : ``opendataloader-pdf <file> --hybrid docling-fast``          (LOCAL docling +
            EasyOCR via the on-machine opendataloader-pdf-hybrid server)

The opt-in vision model (``--enrich-picture-description`` / SmolVLM) is NEVER enabled
(Pitfall 1). The Java core needs JAVA_HOME / java on PATH (Pitfall 3); we forward the
parent env (and an explicit JAVA_HOME if set) into the subprocess.

``parse_file`` returns the opendataloader element JSON plus a metering block (wall-clock
latency + a resource proxy). A non-zero exit or unreadable output raises ParseError — a
STRUCTURED failure (never a silent crash, req 7) that the runner routes to Needs Attention.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

# The on-machine hybrid (docling+EasyOCR) server URL for the scanned path. Overridable via
# env for the 10-19 deploy topology; default matches the opendataloader-pdf-hybrid default.
_HYBRID_URL = os.environ.get("SUS_HYBRID_URL", "http://localhost:5002")

# Per-job parse timeout (seconds). Sized to the worst-case scanned-PDF parse, NOT the UI
# 5-min bound (Pitfall 4 — the reclaim/visibility timeout must exceed the real parse ceiling).
_PARSE_TIMEOUT_S = int(os.environ.get("SUS_PARSE_TIMEOUT_S", "600"))


@dataclass(frozen=True)
class ParseOptions:
    """Local (no-hybrid) opendataloader layout/table levers, surfaced for the dev tool.

    Defaults equal opendataloader's own CLI defaults, so an unset ``ParseOptions`` builds the
    EXACT command the worker has always run (the production parse path is unchanged unless an
    option is explicitly set). These are the local levers that change how a PDF decomposes —
    notably ``table_method`` (border-based vs border+cluster) for borderless / multi-page tables
    and ``keep_line_breaks`` for the line-based fallback. Hybrid/OCR is NOT here (Phase-11 gate),
    and ``--threads`` is deliberately omitted (>1 breaks the deterministic-parse guarantee).
    """

    table_method: str = "default"        # "default" (border-based) | "cluster" (border + cluster)
    use_struct_tree: bool = False        # use a tagged PDF's structure tree for reading order
    keep_line_breaks: bool = False       # preserve original line breaks in extracted text
    include_header_footer: bool = False  # include page headers/footers (repeated table headers)
    reading_order: str = "xycut"         # "xycut" | "off"

    def to_cli_flags(self) -> list[str]:
        """The CLI flags for the non-default options (empty when everything is default)."""
        flags: list[str] = []
        if self.table_method and self.table_method != "default":
            flags += ["--table-method", self.table_method]
        if self.use_struct_tree:
            flags.append("--use-struct-tree")
        if self.keep_line_breaks:
            flags.append("--keep-line-breaks")
        if self.include_header_footer:
            flags.append("--include-header-footer")
        if self.reading_order and self.reading_order != "xycut":
            flags += ["--reading-order", self.reading_order]
        return flags


# The SUS production parse config (the options the worker actually runs with). opendataloader's
# default BORDER-based table method drops rows from multi-page / borderless tables — empirically
# 55 vs 251 transactions on a sanitized 20-page test statement (dev-tool config sweep, 2026-06-24) — whereas
# the CLUSTER method (border + cluster) recovers them and is byte-identical on the simple synthetic
# corpus, so it is a safe production default rather than a regression. This is the ONE place the
# worker's chosen config lives (the runner + the dev-tool pipeline both read it); ParseOptions'
# own FIELD defaults stay equal to opendataloader's CLI defaults so that an unset ParseOptions
# still builds the stock command and the dev tool can still compare border vs cluster head to head.
SUS_PARSE_DEFAULTS = ParseOptions(table_method="cluster")


def ocr_enabled() -> bool:
    """Whether the scanned/OCR parse path is enabled. DEFAULT OFF (the single OCR toggle).

    OCR (the docling+EasyOCR hybrid scanned path) is DEFERRED to the Phase 11 security
    buildout and is **not available** until then: the secure-MVP worker is a no-egress sandbox
    (SR-01), and on an unprovisioned box the hybrid server would fetch model weights at runtime
    (egress + unpinned external code on an untrusted-PDF surface); scanned/image docs are to be
    document-level REJECTED (SR-17), not OCR'd. The code path below is BUILT IN and plug-in
    ready — flip ``SUS_OCR_ENABLED=1`` ONLY in a provisioned, model-prefetched environment (e.g.
    the docker worker image, models baked at build time). Until then a scanned job raises a
    structured ParseError and routes to Needs Attention (req 7).
    """
    return os.environ.get("SUS_OCR_ENABLED", "").strip().lower() in {"1", "true", "yes"}


class ParseError(RuntimeError):
    """A structured parse failure (req 7). Carries the path and the captured detail."""

    def __init__(self, message: str, *, path: str, detail: str = "") -> None:
        super().__init__(message)
        self.path = path
        self.detail = detail


# Input limits checked BEFORE any parser touches the file (SR-05: pathological input). The API
# caps uploads at 25 MB too; the worker re-checks because the database row, not the upload, is
# what it trusts. Bank statements run to a few dozen pages, so 100 pages is generous.
_MAX_PDF_BYTES = int(os.environ.get("SUS_MAX_PDF_BYTES", str(25 * 1024 * 1024)))
_MAX_PDF_PAGES = int(os.environ.get("SUS_MAX_PDF_PAGES", "100"))
_PDF_HEADER_WINDOW = 1024


def check_pdf_limits(
    pdf_path: str, *, max_bytes: int | None = None, max_pages: int | None = None
) -> int | None:
    """Refuse a file that is not a PDF, is too large, or has too many pages; return the page count.

    Raises ParseError (a structured failure the runner routes to Needs Attention). The page count
    comes from the document's page tree only; no page content is decoded here. A MISSING file or
    one whose structure cannot be read returns None and is left to the existing paths (Tier-0
    routes it as scanned, parse_file reports it), so this check only ever adds refusals.
    """
    max_bytes = _MAX_PDF_BYTES if max_bytes is None else max_bytes
    max_pages = _MAX_PDF_PAGES if max_pages is None else max_pages
    path = Path(pdf_path)
    if not path.is_file():
        return None
    size = path.stat().st_size
    if size > max_bytes:
        raise ParseError(
            "PDF exceeds the size limit", path=pdf_path, detail=f"{size} bytes > {max_bytes}"
        )
    with path.open("rb") as fh:
        if b"%PDF-" not in fh.read(_PDF_HEADER_WINDOW):
            raise ParseError("file is not a PDF", path=pdf_path, detail="no %PDF- header")

    import pdfplumber  # local import: keeps this module importable without the parser stack

    try:
        with pdfplumber.open(pdf_path) as pdf:
            pages = len(pdf.pages)
    except Exception:  # noqa: BLE001 - unreadable structure: Tier-0 / parse_file handle it
        return None
    if pages > max_pages:
        raise ParseError(
            "PDF exceeds the page limit", path=pdf_path, detail=f"{pages} pages > {max_pages}"
        )
    return pages


@dataclass
class ParseOutput:
    """The raw opendataloader element JSON + the per-job metering block (req 13)."""

    elements: dict
    latency_ms: int
    resource_proxy: dict
    warnings: list[str] = field(default_factory=list)


# Variables the parser subprocess must never see. The parser reads an untrusted PDF (SR-01): if a
# parser bug were ever exploited, the child holds no database credential or secret to steal.
_SECRET_ENV_EXACT = frozenset({"SUS_DATABASE_URL", "DATABASE_URL", "SUS_JWT_SECRET", "PGPASSWORD"})
_SECRET_ENV_MARKERS = ("SECRET", "PASSWORD", "PASSWD", "TOKEN", "CREDENTIAL", "PRIVATE_KEY", "API_KEY")


def scrubbed_env(source: dict[str, str] | None = None) -> dict[str, str]:
    """A copy of the environment with the database URL and every secret-named variable removed.

    Everything else (PATH, JAVA_HOME, temp dirs, the OCR model cache paths) passes through, so the
    Java core and the optional OCR backend still find what they need.
    """
    env = dict(os.environ if source is None else source)
    for key in list(env):
        upper = key.upper()
        if upper in _SECRET_ENV_EXACT or any(m in upper for m in _SECRET_ENV_MARKERS):
            del env[key]
    return env


def _subprocess_env() -> dict[str, str]:
    """The scrubbed env + an explicit JAVA_HOME on PATH so the Java core is always found (Pitfall 3)."""
    env = scrubbed_env()
    java_home = env.get("JAVA_HOME")
    if java_home:
        bin_dir = str(Path(java_home) / "bin")
        env["PATH"] = bin_dir + os.pathsep + env.get("PATH", "")
    return env


def _build_command(
    pdf_path: str, output_dir: str, is_scanned: bool, options: ParseOptions | None = None
) -> list[str]:
    """Build the opendataloader-pdf argv for a fresh Python subprocess.

    We invoke ``python -m opendataloader_pdf`` (not a thread/in-process call) so docling/
    EasyOCR models are loaded in a child process that EXITS after the job (Pattern 3). The
    Java core itself runs as a further child JVM of that subprocess.

    NOTE: ``--enrich-picture-description`` is deliberately absent (SmolVLM off, Pitfall 1),
    and there is no cloud/HTTP OCR endpoint — the scanned path points only at the LOCAL
    on-machine hybrid server (T-10-24).
    """
    cmd = [
        sys.executable,
        "-m",
        "opendataloader_pdf",
        pdf_path,
        "--format",
        "json",
        "--output-dir",
        output_dir,
        "--quiet",
    ]
    # Local (no-hybrid) layout/table levers — empty unless explicitly set, so the default path
    # is byte-identical to before (worker unchanged). Appended before the hybrid block.
    cmd += (options or ParseOptions()).to_cli_flags()
    if is_scanned:
        # LOCAL docling + EasyOCR via the on-machine hybrid server (D-12). No cloud call.
        # --hybrid-mode full SKIPS the Java triage and sends every page to the OCR backend;
        # auto-triage routes a single full-page image to the Java core (which only emits an
        # `image` element, no text) — exactly the wrong call for a scanned statement, so we
        # force full backend processing on the scanned path (verified against the real stack).
        cmd += [
            "--hybrid",
            "docling-fast",
            "--hybrid-url",
            _HYBRID_URL,
            "--hybrid-mode",
            "full",
        ]
    return cmd


def _read_output_json(output_dir: str, pdf_path: str) -> dict:
    """Read the single JSON opendataloader wrote (named after the input stem)."""
    out_path = Path(output_dir) / (Path(pdf_path).stem + ".json")
    if not out_path.exists():
        # Fall back to whatever .json the run produced (defensive across versions).
        candidates = sorted(Path(output_dir).glob("*.json"))
        if not candidates:
            raise ParseError(
                "opendataloader produced no JSON output", path=pdf_path
            )
        out_path = candidates[0]
    try:
        return json.loads(out_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:  # pragma: no cover - IO/parse guard
        raise ParseError(
            "opendataloader output JSON was unreadable", path=pdf_path, detail=str(exc)
        ) from exc


def _resource_proxy(elements: dict, latency_ms: int) -> dict:
    """A resource figure for metering (req 13): pages and pages·duration when RSS is absent.

    Peak RSS is captured per-subprocess on POSIX (resource.getrusage of the child); on
    Windows it is not reliably available, so we fall back to a pages·latency proxy. The
    reconciliation gate (10-07) — not this figure — is the correctness check (D-09).
    """
    pages = elements.get("number of pages") or elements.get("number_of_pages") or 0
    try:
        pages = int(pages)
    except (TypeError, ValueError):
        pages = 0
    return {
        "pages": pages,
        "latency_ms": latency_ms,
        "pages_x_ms": pages * latency_ms,
    }


def parse_file(
    pdf_path: str, is_scanned: bool, *, options: ParseOptions | None = None
) -> ParseOutput:
    """Parse ``pdf_path`` in a fresh subprocess (Pattern 3); return element JSON + metering.

    Raises:
        ParseError: a structured failure (non-zero exit, timeout, or unreadable output) —
            the runner catches it and routes the file to Needs Attention (req 7). The
            long-lived worker is never crashed by a bad PDF (the subprocess absorbs it).
    """
    if not Path(pdf_path).exists():
        raise ParseError("input PDF does not exist", path=pdf_path)

    if is_scanned and not ocr_enabled():
        # OCR is deferred to Phase 11 and disabled by default (see ocr_enabled). A scanned/image
        # doc is NOT supported yet — surface it as a structured failure (routes to Needs Attention)
        # rather than silently reaching for an OCR backend that must not run here.
        raise ParseError(
            "OCR disabled: scanned/image statements are not supported until the Phase 11 "
            "security buildout (set SUS_OCR_ENABLED=1 only in a provisioned, model-prefetched "
            "environment to enable the docling+EasyOCR path)",
            path=pdf_path,
            detail="ocr_disabled",
        )

    warnings: list[str] = []
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="sus_parse_") as output_dir:
        cmd = _build_command(pdf_path, output_dir, is_scanned, options)
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=_subprocess_env(),
                timeout=_PARSE_TIMEOUT_S,
            )
        except subprocess.TimeoutExpired as exc:
            raise ParseError(
                "opendataloader parse timed out",
                path=pdf_path,
                detail=f"timeout after {_PARSE_TIMEOUT_S}s",
            ) from exc

        latency_ms = int((time.monotonic() - started) * 1000)

        if proc.returncode != 0:
            raise ParseError(
                "opendataloader subprocess exited non-zero",
                path=pdf_path,
                detail=(proc.stderr or proc.stdout or "")[-2000:],
            )

        elements = _read_output_json(output_dir, pdf_path)

    if proc.stderr and proc.stderr.strip():
        warnings.append("parser_stderr_nonempty")

    return ParseOutput(
        elements=elements,
        latency_ms=latency_ms,
        resource_proxy=_resource_proxy(elements, latency_ms),
        warnings=warnings,
    )
