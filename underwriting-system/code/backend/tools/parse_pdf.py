#!/usr/bin/env python3
"""Parse ONE PDF through the real SUS worker pipeline and show the extraction.

Drives the production code path (no mocks):
  1. tier0.classify()  -> digital-native vs scanned (+ advisory bank guess)
  2. parse.parse_file() -> opendataloader element JSON + metering (latency / pages)
  3. flattens the element tree into readable `[type] content` lines.

Usage (from anywhere; `app` + the corpus are self-resolved):
  cd "code/backend"
  export PATH="$HOME/.local/bin:$PATH"        # uv on PATH (Windows/this machine)
  uv run python tools/parse_pdf.py [PDF_PATH] [--scanned|--digital] [--full]

With no PDF_PATH it parses the first born-digital corpus statement.

Paths:
  - digital path works whenever JAVA_HOME points at a JDK (JDK 25 on this machine); the
    worker forces JAVA_HOME onto the subprocess PATH, so a stale system `java` is ignored.
  - the scanned path (--scanned) additionally needs the LOCAL docling+EasyOCR hybrid server
    on :5002 (env SUS_HYBRID_URL). NOTE: per-page reject of scanned/image docs (SR-17) is a
    Phase-11 hardening item and is NOT implemented here — the current code OCRs scanned PDFs.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

# Make `app` importable regardless of cwd (backend root is this file's grandparent).
_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.parsing.parse import parse_file, ParseError  # noqa: E402
from app.parsing import tier0  # noqa: E402

# Default synthetic corpus (POC scratch fixtures; see tools/README.md). Override with a path arg.
_CORPUS = _BACKEND_ROOT / "tools" / "corpus"
_DEFAULT_PDF = _CORPUS / "stmt_01.borndigital.pdf"


def _child_elements(node: dict):
    """Yield every nested element dict under any list-valued key (kids, cells, rows, ...)."""
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict) and ("type" in item or "kids" in item or "content" in item):
                    yield item


def flatten(node: dict, depth: int = 0, out: list[str] | None = None) -> list[str]:
    """Walk the opendataloader element tree, emitting `<type>: <content>` lines."""
    if out is None:
        out = []
    for el in _child_elements(node):
        etype = el.get("type", "?")
        content = el.get("content") or el.get("text") or ""
        content = " ".join(str(content).split())
        out.append(f"{'  ' * depth}[{etype}] {content[:160]}" if content else f"{'  ' * depth}[{etype}]")
        flatten(el, depth + 1, out)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", nargs="?", default=str(_DEFAULT_PDF), help="PDF to parse")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--scanned", action="store_true", help="force the OCR/hybrid path (needs :5002)")
    g.add_argument("--digital", action="store_true", help="force the fast digital path")
    ap.add_argument("--full", action="store_true", help="print the full flattened tree (else first 30 lines)")
    args = ap.parse_args()

    if not Path(args.pdf).exists():
        print(f"ERROR: no such file: {args.pdf}", file=sys.stderr)
        return 2

    verdict = tier0.classify(args.pdf)
    print(f"FILE        {args.pdf}")
    print(f"CLASSIFY    is_scanned={verdict.is_scanned}  bank_guess={verdict.bank_guess!r}")

    is_scanned = verdict.is_scanned
    if args.scanned:
        is_scanned = True
    if args.digital:
        is_scanned = False

    if is_scanned and os.environ.get("SUS_OCR_ENABLED", "").strip().lower() not in {"1", "true", "yes"}:
        print(
            "\nOCR is DISABLED + UNSUPPORTED until the Phase 11 security buildout (the single\n"
            "toggle is SUS_OCR_ENABLED, default off). On a box without the model cache the hybrid\n"
            "server fetches EasyOCR/docling weights at runtime (network egress + unpinned external\n"
            "code on an untrusted-PDF surface - the SR-01 no-egress concern that drove the deferral).\n"
            "Exercise OCR only via the docker worker image (models prefetched at BUILD time, fully\n"
            "offline). To enable on a sanctioned, already-provisioned box: SUS_OCR_ENABLED=1.\n"
            "For local testing, use --digital.",
            file=sys.stderr,
        )
        return 3

    path_label = "scanned (hybrid docling+EasyOCR, needs :5002)" if is_scanned else "digital (fast Java core)"
    print(f"PARSE PATH  {path_label}")

    try:
        out = parse_file(args.pdf, is_scanned=is_scanned)
    except ParseError as e:
        print(f"\nPARSE ERROR: {e}\n  detail: {(e.detail or '')[:1000]}", file=sys.stderr)
        return 1

    print(f"\nPARSE OK    latency={out.latency_ms} ms   pages={out.resource_proxy.get('pages')}")
    if out.warnings:
        print(f"WARNINGS    {out.warnings}")

    lines = flatten(out.elements)
    print(f"\nEXTRACTED {len(lines)} elements:")
    shown = lines if args.full else lines[:30]
    for ln in shown:
        print("  " + ln)
    if not args.full and len(lines) > 30:
        print(f"  ... (+{len(lines) - 30} more; pass --full to see all)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
