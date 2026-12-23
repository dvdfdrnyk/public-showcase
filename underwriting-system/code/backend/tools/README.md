# `backend/tools/` — PDF-parser test helpers

Standalone, repeatable harnesses for exercising the SUS bank-statement parse pipeline on real
PDFs, for developers. They drive the **production code path**
(`app/parsing/tier0` → `app/parsing/parse` → `app/parsing/normalize`) — no mocks.

> Synthetic data only (Phase 10 decision **D-23** / CISO §3.2). Never point these at real
> customer statements or commit any real PII. The default corpus is fully synthetic.

## Prerequisites (this machine / Windows)

- **uv** on PATH: `export PATH="$HOME/.local/bin:$PATH"` (the worker venv is `backend/.venv`, built with `uv sync`).
- **JAVA_HOME** pointing at a JDK (JDK 25 here is fine). The digital path shells the opendataloader
  Java core; `parse.py` forces `JAVA_HOME/bin` onto the subprocess PATH, so a stale system `java`
  (e.g. Java 8) is ignored.
- No database, API, or OCR server is needed for the **digital** path.

## The test PDFs (synthetic corpus)

`tools/corpus/` — 5 synthetic statements, each as:

- `stmt_NN.borndigital.pdf` — real text layer → **digital path** (fast Java core, no OCR).
- `ground_truth/stmt_NN.json` — exact field values + transactions the PDF was built from.

(The original corpus also held degraded scans at 50 to 150 dpi for the OCR path; they are left
out of this copy to keep it small.)

Both tools take `--corpus DIR` / a PDF path arg, so they can be pointed at any other synthetic
statements, for example the demo set in `tools/demo-statements/`.

## Tools

### `parse_pdf.py` — parse one PDF, show the extraction

```bash
cd "code/backend"
export PATH="$HOME/.local/bin:$PATH"
uv run python tools/parse_pdf.py                          # default: stmt_01.borndigital.pdf
uv run python tools/parse_pdf.py /path/to/your.pdf --full # any PDF; --full = whole element tree
uv run python tools/parse_pdf.py <scanned.pdf> --scanned  # force OCR path (needs :5002, see below)
```

Prints the Tier-0 classification (digital vs scanned + advisory bank guess), parse latency/pages,
and the flattened element tree (heading → account/period/balances → transaction table rows).

### `diff_corpus.py` — diff all born-digital statements vs ground truth

```bash
cd "code/backend"
export PATH="$HOME/.local/bin:$PATH"
uv run python tools/diff_corpus.py --verbose
```

For each `stmt_NN.borndigital.pdf`: runs the real parse, reads the opendataloader output, and
compares header (account / opening / closing) + every transaction (date / amount / balance) to
`ground_truth/stmt_NN.json`. Exits non-zero on any mismatch (usable as a regression check).

**Last known-good result (2026-06-19): 5/5 PASS on parse fidelity.**

### `devserver.py` — local web dev tool (full pipeline, in the browser)

```bash
cd "code/backend"
export PATH="$HOME/.local/bin:$PATH"
uv run python tools/devserver.py            # then open http://127.0.0.1:5099
uv run python tools/devserver.py --port 5123 # pick another port
```

A dependency-free (stdlib `http.server` only — no Flask/FastAPI/Streamlit) browser tool that drives
the **full production pipeline** for one PDF and lays every stage out visually:

1. Tier-0 classification (digital vs scanned + bank guess)
2. parse metering (latency / pages / warnings) + the raw opendataloader element tree (collapsible)
3. the `CanonicalStatement` (header, identity fields, and the transaction table)
4. the `$0.01` reconciliation gate, with the `opening + credits − debits` math shown
5. scrub metrics (§8): true revenue + the excluded credits, ADB, negative days, NSF, deposit count
6. §8 obligation buckets + the DSCR proxy
7. §12 generic supportable-advance band (reads `scrub.capacity_config`)
8. §10 / fraud signals as named flags

Pick a statement from the corpus dropdown, **drag-and-drop a PDF** onto the drop zone, or click
**choose a file…** to open the OS file explorer. A picked/dropped file is read in the browser and
its bytes are uploaded (browsers do not expose the real local path); the server parses it from a
temp file and **deletes the temp immediately** (nothing persisted — synthetic-only, D-23). The
**Parse path** toggle (Auto / Digital / Scanned) overrides the Tier-0 verdict. Binds to `127.0.0.1`
only (local dev tool, never exposed). A scanned doc surfaces an **"OCR disabled"** panel rather than
reaching for the OCR backend (see the OCR section below).

**Batch tab — run a whole folder.** The **"Batch — a folder"** tab parses every PDF beneath a
chosen directory (nested-by-company is fine; `webkitdirectory` opens the same OS picker in folder
mode) and aggregates the results — the same statistics as `corpus_stats.py` below, since both call
the shared `corpus_stats.summarize()`. Each file is uploaded → parsed → deleted (nothing persisted).
It shows a live runtime timer, an Overview (digital/scanned split, outcome counts, latency/pages/txn
distributions, reconciliation), the normalize-failures-by-missing-header-field breakdown, a
**per-company outcomes + processing-time** table, and a filterable / sortable / paginated (20 rows
default) per-file table with stable input-row numbers. A **Stop** button interrupts a long run (you
still get stats for the parsed subset), and there is a soft warning above ~10 files. **Download CSV /
JSON** (in the results card header) export client-side — the files land in your browser's downloads,
not the repo.

### `pipeline.py` — the engine (also a JSON CLI)

`devserver.py` is a thin wrapper over `tools/pipeline.run_pipeline(pdf_path, force=None)`, which runs
all eight stages with **no database and no mocks** (every downstream stage has a pure compute
entrypoint) and returns a JSON-serializable dict. Use it directly for a one-shot JSON dump or from a
test:

```bash
uv run python tools/pipeline.py [PDF] [--digital|--scanned]   # prints the full pipeline as JSON
```

### `corpus_stats.py` — batch-run a folder, collect statistics

The many-file companion to `parse_pdf.py`. Point it at a single PDF, a directory (recursed —
nested-by-company is fine), or a glob, and it runs the full `pipeline.run_pipeline` over every PDF
and aggregates what shows where the parser needs work. Same engine as the dev tool's **Batch** tab
(both share `summarize()` / `row_from_result()`), and the CLI also writes the report files.

```bash
cd "code/backend"
export PATH="$HOME/.local/bin:$PATH"
uv run python tools/corpus_stats.py /path/to/test-data            # recurse a nested tree
uv run python tools/corpus_stats.py statement.pdf                 # a single file
uv run python tools/corpus_stats.py "data/**/*.pdf"               # an explicit glob
uv run python tools/corpus_stats.py data --digital --out reports  # force digital, custom out dir
```

Records per file + aggregated: digital/scanned split; parse latency + pages; outcome
(`ok` / `ocr_gated` / `normalize_error` / `parse_error` / `crash`); **normalize failures bucketed by
the exact missing header field(s)**; reconciliation pass/fail (the strongest extraction-correctness
proxy without ground truth); transaction count (+ ok-but-zero-txn); bank-guess histogram; and a
**per-company outcomes + processing-time** rollup. Prints a console summary and writes
`corpus-stats.csv` (one row per PDF) + `corpus-stats.json` (rows + summary) to `--out` (default cwd).

> Output files embed filenames + folder/company names, so they are **gitignored** — keep the corpus
> synthetic (D-23). Future stats worth adding (per-field accuracy vs ground truth, cross-statement
> month coverage, running-balance continuity, etc.) are noted at the top of `corpus_stats.py`.

## Known findings (not bugs in these tools)

- **Normalize header vocabulary — FIXED.** `_BEGIN_RE`/`_END_RE` now accept both
  "beginning/ending balance" and "opening/closing balance" (real banks use both). The header
  reconstructs cleanly on this corpus.

- **Normalize table traversal — FIXED.** Previously `normalize` walked the element tree only via
  the `"kids"` key, but live opendataloader nests a structured table's rows under **`"rows"`** —
  so tabular statements yielded **zero** transactions (masked because the worker's integration-test
  PDF uses canvas-drawn text, no table, which the line-segmentation fallback handled). `_child_dicts`
  now makes `_collect_text`/`_iter_tables`/`_table_rows` walk ANY list-valued key and match rows/
  cells by element type, so both the recorded `"kids"` shape and live `"rows"` shape reconstruct
  identically. `diff_corpus.py` is now **5/5 on parse AND normalize** (canonical txns match GT
  date+amount+balance); full non-integration worker suite stays 160 passed.

## OCR / scanned path — DISABLED + UNSUPPORTED until Phase 11

**OCR is off by default and not available until at least the Phase 11 security buildout.** The
scanned/OCR code path (the local docling + EasyOCR `opendataloader-pdf-hybrid` server on `:5002`)
is **built in and plug-in-ready on purpose** — so it's trivial to switch on later — but it must
**not** be available now.

**Single toggle: `SUS_OCR_ENABLED`** (default off). Source of truth: `app/parsing/parse.py::ocr_enabled()`.

| `SUS_OCR_ENABLED` | Worker runtime (`app.main`) | A scanned/image PDF | `parse_pdf.py --scanned` |
|---|---|---|---|
| unset / `0` (default) | hybrid server **not started** | `parse_file` raises a structured **"OCR disabled"** ParseError → routes to **Needs Attention** | **refuses** (exit 3) |
| `1` (provisioned env only) | hybrid server started on `:5002` | OCR runs (docling+EasyOCR) | runs the scanned path |

**Why off:** on a box without the model cache the hybrid server **downloads EasyOCR/docling weights
at runtime on the first scanned parse** — network **egress + unpinned external code** on the most
attacker-exposed surface (untrusted PDFs). That's the vulnerability the deferral targets: the
secure-MVP worker is a **no-egress sandbox** (SR-01), and scanned/image docs are to be
**document-level REJECTED** (SR-17), not OCR'd. SR-17 (per-page provenance + reject, OCR engine
likely → **RapidOCR**) is **Phase 11**, not yet implemented — today the worker still *routes* to OCR
when enabled, so leaving it off is what keeps scanned docs out.

**To enable later (Phase 11 / a provisioned, model-prefetched env only):** set `SUS_OCR_ENABLED=1`.
The only sanctioned host is the **docker worker image**, where models are **prefetched at BUILD
time** (`backend/Dockerfile`, `docling-tools models download … easyocr` → `DOCLING_ARTIFACTS_PATH`)
so parsing is **fully offline**. Do **not** set it on an unprovisioned dev box (that triggers the
runtime download above). **For local testing, use the digital path only.**
