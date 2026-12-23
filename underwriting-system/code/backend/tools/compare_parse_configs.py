#!/usr/bin/env python3
"""Diagnose table fragmentation: run ONE PDF through several LOCAL opendataloader configs.

A complex multi-page statement can lose its table on later pages under the DEFAULT
(border-based) table method — rows degrade into paragraphs/lists, and the normalizer's
table strategy then misses them. This runs the SAME PDF through several LOCAL (no-hybrid)
parse configs and reports how the document decomposes — in particular how many
transaction-like DATE tokens land inside TABLE CELLS vs. loose PARAGRAPH/LIST text.

More dates in cells (fewer in loose text) == the table stayed intact == less fragmentation.
If `--table-method cluster` (or `--use-struct-tree`) pulls most dates back into cells, a
parse-layer config fix beats a heuristic normalize.py blob-reassembly. If nothing helps
locally, the vendor's documented fix is hybrid mode (Phase-11-gated here).

Run:
    cd "code/backend"
    export JAVA_HOME=$HOME/jdks/jdk-21...   # JDK on PATH (digital Java core)
    uv run python tools/compare_parse_configs.py path/to/statement.pdf

Synthetic data only (D-23). No hybrid/OCR backend is invoked.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path


def _env() -> dict[str, str]:
    """Parent env + JAVA_HOME/bin on PATH so the Java core is found (mirrors parse.py)."""
    env = dict(os.environ)
    jh = env.get("JAVA_HOME")
    if jh:
        env["PATH"] = str(Path(jh) / "bin") + os.pathsep + env.get("PATH", "")
    return env

_DATE = re.compile(r"\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\b")

# Local-only configs (no --hybrid). Order matters only for display.
# NOTE: the SUS production default is now `--table-method cluster` (SUS_PARSE_DEFAULTS); the empty
# config below is opendataloader's stock BORDER method, kept here as the baseline to compare against.
_CONFIGS: dict[str, list[str]] = {
    "border (opendataloader stock)": [],
    "table-method=cluster (SUS default)": ["--table-method", "cluster"],
    "use-struct-tree": ["--use-struct-tree"],
    "keep-line-breaks": ["--keep-line-breaks"],
    "include-header-footer": ["--include-header-footer"],
    "cluster + struct-tree": ["--table-method", "cluster", "--use-struct-tree"],
    "cluster + keep-line-breaks": ["--table-method", "cluster", "--keep-line-breaks"],
    "kitchen sink (local)": ["--table-method", "cluster", "--use-struct-tree",
                             "--keep-line-breaks", "--include-header-footer"],
}


def _run(pdf: str, extra: list[str], out_dir: str):
    cmd = [sys.executable, "-m", "opendataloader_pdf", pdf, "--format", "json",
           "--output-dir", out_dir, "--quiet", *extra]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", env=_env())
    if proc.returncode != 0:
        return None, (proc.stderr or proc.stdout or "").strip()[-300:]
    out = sorted(Path(out_dir).glob("*.json"))
    if not out:
        return None, "no JSON produced"
    return json.loads(out[0].read_text(encoding="utf-8")), None


def _walk(node: dict, in_cell: bool, s: dict) -> None:
    t = node.get("type")
    if t == "table":
        s["tables"] += 1
    elif t in ("table row", "table_row"):
        s["table_rows"] += 1
    elif t == "paragraph":
        s["paragraphs"] += 1
    elif t == "list":
        s["lists"] += 1
    elif t in ("list item", "list_item"):
        s["list_items"] += 1

    own = " ".join(str(node.get(k, "")) for k in ("content", "text")).strip()
    if own:
        n = len(_DATE.findall(own))
        s["dates_in_cells" if in_cell else "dates_in_text"] += n

    cell = in_cell or t in ("table cell", "table_cell")
    for v in node.values():
        if isinstance(v, list):
            for item in v:
                if isinstance(item, dict):
                    _walk(item, cell, s)


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: compare_parse_configs.py <pdf>")
        return 2
    pdf = sys.argv[1]
    if not Path(pdf).exists():
        print(f"no such file: {pdf}")
        return 2
    print(f"PDF: {pdf}\n")
    cols = ("tables", "table_rows", "paragraphs", "lists", "list_items",
            "dates_in_cells", "dates_in_text")
    print(f"{'config':<28}" + "".join(f"{c:>15}" for c in cols))
    print("-" * (28 + 15 * len(cols)))
    for name, extra in _CONFIGS.items():
        with tempfile.TemporaryDirectory() as d:
            elements, err = _run(pdf, extra, d)
        if elements is None:
            print(f"{name:<28}  ERROR: {err}")
            continue
        s = {c: 0 for c in cols}
        _walk(elements, False, s)
        print(f"{name:<28}" + "".join(f"{s[c]:>15}" for c in cols))
    print("\nRead: higher dates_in_cells (lower dates_in_text) = table stayed intact "
          "= less fragmentation.")
    print("If a local config pulls most dates into cells, a parse-config fix beats a "
          "normalize.py heuristic.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
