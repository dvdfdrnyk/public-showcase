#!/usr/bin/env python3
"""A dependency-free local web dev tool for the SUS bank-statement parser.

Drives the PRODUCTION pipeline (tools/pipeline.run_pipeline -> the real app.parsing /
app.reconciliation / app.scrub / app.obligations / app.fraud code) and renders every stage in
the browser: Tier-0 classification, parse metering + the raw element tree, the CanonicalStatement,
the $0.01 reconciliation gate (with the math), the scrub metrics, the §8 DSCR proxy, the §12
supportable-advance band, and the §10 / fraud flags.

Stdlib only (``http.server``) — no Flask / FastAPI / Streamlit, honoring the repo's no-new-dep
discipline. Binds to 127.0.0.1 ONLY (a local dev tool, never exposed), answers only a loopback Host
header (a DNS-rebinding page is refused) and parses server-side paths only inside the synthetic
corpus folder.

Run:
    cd "code/backend"
    export PATH="$HOME/.local/bin:$PATH"     # uv on PATH (this machine)
    uv run python tools/devserver.py                 # then open http://127.0.0.1:5099
    uv run python tools/devserver.py --port 5123     # pick another port

> Synthetic data only (D-23 / CISO 3.2). Never upload a real customer statement. OCR/scanned is
> off by default and deferred to Phase 11 (the tool surfaces scanned docs as "OCR disabled").
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

# Reject an upload larger than this (synthetic statements are tiny; this just bounds memory).
_MAX_UPLOAD_BYTES = 25 * 1024 * 1024

_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.parsing.parse import ParseOptions  # noqa: E402
from tools.pipeline import CORPUS, geometry_probe, geometry_sweep, run_pipeline  # noqa: E402
from tools.corpus_stats import (  # noqa: E402  (shared so the Batch tab + CLI never drift)
    CSV_COLUMNS,
    base_row,
    page_count,
    row_from_result,
    summarize,
)

_HOST = "127.0.0.1"
_DEFAULT_PORT = 5099


def _parse_options_from_query(qs: dict) -> ParseOptions:
    """Build ParseOptions from the request query (whitelisted; unknown values -> defaults).

    Lets the dev tool drive the local opendataloader layout/table levers per request so the
    whole pipeline can be inspected under each config. Hybrid/OCR is never reachable here.
    """
    def first(key: str, default: str = "") -> str:
        return (qs.get(key) or [default])[0]

    def flag(key: str) -> bool:
        return first(key).strip().lower() in {"1", "true", "yes", "on"}

    table_method = first("table_method", "default").strip().lower()
    if table_method not in {"default", "cluster"}:
        table_method = "default"
    reading_order = first("reading_order", "xycut").strip().lower()
    if reading_order not in {"xycut", "off"}:
        reading_order = "xycut"
    return ParseOptions(
        table_method=table_method,
        use_struct_tree=flag("use_struct_tree"),
        keep_line_breaks=flag("keep_line_breaks"),
        include_header_footer=flag("include_header_footer"),
        reading_order=reading_order,
    )


def _corpus_listing() -> dict:
    """List the synthetic corpus PDFs (born-digital + scanned), for the picker dropdown."""
    statements: list[dict] = []
    if CORPUS.exists():
        for pdf in sorted(CORPUS.glob("*.pdf")):
            name = pdf.name
            kind = "digital" if ".borndigital." in name else "scanned" if ".scan" in name else "other"
            statements.append({"name": name, "path": str(pdf), "kind": kind})
    return {"corpus_dir": str(CORPUS), "exists": CORPUS.exists(), "statements": statements}


# ---------------------------------------------------------------------------
# The single-page UI (inline HTML/CSS/JS; no external assets)
# ---------------------------------------------------------------------------

_PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SUS Parser Dev Tool</title>
<style>
  :root {
    --bg:#0f1115; --panel:#171a21; --panel2:#1e222b; --line:#2a2f3a;
    --ink:#e6e9ef; --muted:#9aa3b2; --accent:#5ea0ff; --ok:#3fb950; --bad:#f85149; --warn:#d29922;
    --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink);
         font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  header { padding:14px 20px; border-bottom:1px solid var(--line); display:flex;
           align-items:baseline; gap:14px; flex-wrap:wrap; }
  header h1 { font-size:16px; margin:0; font-weight:600; }
  header .sub { color:var(--muted); font-size:12px; }
  .warn-banner { background:#3a2d10; color:#f0d58c; border:1px solid #6b521a;
                 padding:8px 20px; font-size:12.5px; }
  main { max-width:1100px; margin:0 auto; padding:20px; }
  /* controls live inside the section-0 card body, so no own card chrome — just the layout */
  .controls { display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end; }
  .controls label { display:block; font-size:11px; text-transform:uppercase;
                    letter-spacing:.04em; color:var(--muted); margin-bottom:5px; }
  select, input[type=text] { background:var(--panel2); color:var(--ink);
            border:1px solid var(--line); border-radius:7px; padding:8px 10px; font-size:13px; }
  input[type=text] { width:340px; font-family:var(--mono); }
  .grow { flex:1 1 280px; }
  .seg { display:flex; gap:0; border:1px solid var(--line); border-radius:7px; overflow:hidden; }
  .seg button { background:var(--panel2); color:var(--muted); border:0; padding:8px 12px;
                font-size:12.5px; cursor:pointer; }
  /* no font-weight change on select: a bold label is wider than its normal self, which would
     reflow the row by a sub-pixel amount (varies by word); the accent bg already signals select */
  .seg button.on { background:var(--accent); color:#05121f; }
  .go { background:var(--accent); color:#05121f; border:0; border-radius:7px; padding:9px 18px;
        font-size:13px; font-weight:600; cursor:pointer; }
  .go:disabled { opacity:.5; cursor:default; }
  .hint { color:var(--muted); font-size:12px; margin-top:8px; }
  /* parser-config option row (checkboxes, normal case — overrides the uppercase .controls label) */
  .optrow { display:flex; gap:16px; align-items:center; flex-wrap:wrap; padding-top:6px; }
  .optrow label.chk { display:inline-flex; gap:6px; align-items:center; text-transform:none;
                      letter-spacing:0; margin:0; color:var(--ink); font-size:12.5px; cursor:pointer; }
  .optrow input[type=checkbox] { margin:0; accent-color:var(--accent); width:14px; height:14px; }
  .cfgnote { color:var(--muted); font-size:11.5px; margin-top:8px; }
  /* collapsible help box (default closed): explains every parser option + its suggested use case */
  .opthelp { margin-top:10px; border:1px solid var(--line); border-radius:8px;
             background:var(--panel2); padding:10px 12px; font-size:12px; line-height:1.5; }
  .opthelp > summary { cursor:pointer; color:var(--ink); font-size:12px; font-weight:600;
                       list-style-position:inside; }
  .opthelp > summary .uw { color:var(--muted); font-weight:400; }
  .opthelp[open] > summary { margin-bottom:10px; }
  .opthelp .grp { color:var(--muted); font-size:10.5px; text-transform:uppercase;
                  letter-spacing:.06em; margin:0 0 6px; }
  .opthelp .grp + .grp { margin-top:12px; }
  .opthelp dl { margin:0; display:grid; grid-template-columns:max-content 1fr;
                gap:5px 12px; align-items:baseline; }
  .opthelp dt { font-family:var(--mono); color:var(--accent); font-size:11.5px;
                white-space:nowrap; }
  .opthelp dd { margin:0; color:var(--ink); overflow-wrap:anywhere; }
  .opthelp dd .uw { color:var(--muted); }
  /* collapse to a single stacked column on narrow viewports so nothing scrolls sideways */
  @media (max-width:560px) {
    .opthelp dl { grid-template-columns:1fr; gap:2px; }
    .opthelp dt { margin-top:6px; }
  }
  /* two cards side by side (collapses to one column when narrow) */
  .cardrow { display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:16px; margin-top:16px; }
  .cardrow > .card { margin-top:0; }
  .dz { display:block; margin-top:14px; border:2px dashed var(--line); border-radius:10px;
        padding:22px 16px; text-align:center; color:var(--muted); cursor:pointer;
        transition:border-color .15s,background .15s; }
  /* visually hidden but still RENDERED (not display:none) so label-for reliably opens the dialog */
  .vh { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden;
        clip:rect(0 0 0 0); white-space:nowrap; border:0; }
  .dz:hover { border-color:var(--accent); }
  .dz.over { border-color:var(--accent); background:rgba(94,160,255,.08); color:var(--ink); }
  .dz strong { color:var(--ink); }
  .dz .pick { color:var(--accent); text-decoration:underline; }
  .dz .fname { display:block; margin-top:6px; font-family:var(--mono); font-size:12px; color:var(--accent); }
  section.card { background:var(--panel); border:1px solid var(--line); border-radius:10px;
                 margin-top:16px; overflow:hidden; }
  section.card > h2 { margin:0; font-size:13px; padding:11px 16px; background:var(--panel2);
                      border-bottom:1px solid var(--line); display:flex; gap:10px; align-items:center; }
  section.card > .body { padding:14px 16px; }
  .pill { font-size:11px; padding:2px 8px; border-radius:20px; font-weight:600; }
  .pill.ok { background:rgba(63,185,80,.15); color:var(--ok); }
  .pill.bad { background:rgba(248,81,73,.15); color:var(--bad); }
  .pill.warn { background:rgba(210,153,34,.15); color:var(--warn); }
  .pill.info { background:rgba(94,160,255,.15); color:var(--accent); }
  .kv { display:grid; grid-template-columns:max-content 1fr; gap:4px 18px; font-size:13px; }
  .kv dt { color:var(--muted); }
  .kv dd { margin:0; font-family:var(--mono); }
  table { width:100%; border-collapse:collapse; font-size:12.5px; }
  th,td { text-align:left; padding:6px 9px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:600; font-size:11px; text-transform:uppercase; }
  td.num { text-align:right; font-family:var(--mono); }
  td.credit { color:var(--ok); } td.debit { color:var(--bad); }
  .tree { font-family:var(--mono); font-size:12px; white-space:pre; overflow-x:auto;
          max-height:320px; overflow-y:auto; background:var(--panel2); border-radius:7px; padding:10px; }
  .tree .t { color:var(--accent); }
  details > summary { cursor:pointer; color:var(--muted); font-size:12px; }
  .flag { border:1px solid var(--line); border-radius:7px; padding:9px 11px; margin-bottom:8px; }
  .flag .name { font-family:var(--mono); font-size:12.5px; font-weight:600; }
  .flag .detail { color:var(--muted); font-size:12.5px; margin-top:3px; }
  .empty { color:var(--muted); font-style:italic; }
  .note { color:var(--muted); font-size:12px; margin-top:10px; font-style:italic; }
  .err { color:var(--bad); font-family:var(--mono); font-size:13px; white-space:pre-wrap; }
  .gate { color:var(--warn); font-size:13px; }
  .mono { font-family:var(--mono); }
  .tabs { display:flex; gap:6px; margin-bottom:-1px; }
  /* inactive tab = the darker panel (recedes); active tab = the header color with bold accent text */
  .tab { background:var(--panel); color:var(--muted); border:1px solid var(--line); border-bottom:0;
         border-radius:8px 8px 0 0; padding:9px 16px; font-size:13px; cursor:pointer; }
  .tab.on { background:var(--panel2); color:var(--accent); border-color:var(--line); font-weight:700; }
  .pane[hidden] { display:none; }
  .stat-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; }
  .stat { background:var(--panel2); border:1px solid var(--line); border-radius:8px; padding:10px 12px; }
  .stat .n { font-size:20px; font-family:var(--mono); }
  .stat .l { color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.04em; }
  .progress { font-family:var(--mono); font-size:12px; color:var(--muted); max-height:160px;
              overflow-y:auto; background:var(--panel2); border-radius:7px; padding:8px 10px; margin-top:14px; }
  td.bad { color:var(--bad); } td.ok2 { color:var(--ok); } td.warn2 { color:var(--warn); }
  .dlbtn { background:var(--panel2); color:var(--ink); border:1px solid var(--line); border-radius:7px;
           padding:7px 14px; font-size:12.5px; cursor:pointer; margin-right:8px; }
  /* fixed layout + colgroup widths => columns never reflow when sorting / filtering / paging */
  #ftable { table-layout:fixed; width:100%; min-width:780px; }
  #ftable th, #ftable td { overflow:hidden; }
  #ftable td { overflow-wrap:anywhere; word-break:break-word; vertical-align:top; }
  #ftable th { text-overflow:ellipsis; }
</style>
</head>
<body>
<header>
  <h1>SUS Parser Dev Tool</h1>
  <span class="sub">drives the production pipeline &middot; classify &rarr; parse &rarr; normalize &rarr; reconcile &rarr; scrub &rarr; §8 / §12 / §10</span>
</header>
<div class="warn-banner">
  <strong>Synthetic data only (D-23).</strong> Never point this at a real customer statement.
  OCR / scanned parsing is off by default and deferred to Phase&nbsp;11 — scanned docs surface as "OCR disabled".
</div>
<main>
  <div class="tabs">
    <button class="tab on" data-pane="single">Single statement</button>
    <button class="tab" data-pane="batch">Batch — a folder</button>
  </div>

  <div id="pane-single" class="pane">
  <section class="card" style="margin-top:0; border-top-left-radius:0">
    <h2>0 &middot; Input — pick a corpus statement, or drop / choose a local PDF</h2>
    <div class="body">
      <div class="controls">
        <div class="grow">
          <label for="corpus">Corpus statement</label>
          <select id="corpus" class="grow" style="width:100%"></select>
        </div>
        <div>
          <label>Parse path</label>
          <div class="seg" id="force">
            <button data-f="" class="on">Auto</button>
            <button data-f="digital">Digital</button>
            <button data-f="scanned">Scanned</button>
          </div>
        </div>
        <button class="go" id="go">Parse corpus statement</button>
      </div>
      <div class="controls" style="margin-top:12px; align-items:flex-start">
        <div>
          <label>Table method</label>
          <div class="seg" id="tableMethod">
            <button data-v="default">Default (border)</button>
            <button data-v="cluster" class="on">Cluster (border+cluster)</button>
          </div>
        </div>
        <div class="grow">
          <label>Parser options (local opendataloader; no OCR/hybrid)</label>
          <div class="optrow">
            <label class="chk"><input type="checkbox" id="optStructTree"> use-struct-tree</label>
            <label class="chk"><input type="checkbox" id="optLineBreaks"> keep-line-breaks</label>
            <label class="chk"><input type="checkbox" id="optHeaderFooter"> include-header-footer</label>
          </div>
        </div>
      </div>
      <div class="optrow" style="margin-top:4px">
        <label class="chk"><input type="checkbox" id="optGeoProbe"> <strong>geometry probe (PII-safe)</strong>
          &mdash; on the next <em>upload</em>, report table column x-positions only (no statement text)</label>
      </div>
      <div class="optrow" style="margin-top:4px">
        <label class="chk"><input type="checkbox" id="optSweep"> <strong>option sweep (PII-safe)</strong>
          &mdash; on the next <em>upload</em>, parse under several option combos and compare structure +
          reconciliation (counts &amp; verdict only, no statement text)</label>
      </div>
      <div class="cfgnote">These re-run the parse stage under different local layout settings —
        use them to inspect how the element tree / transactions change. Threads stay at 1 (deterministic);
        hybrid/OCR is Phase-11-gated. The config used is echoed in the Parse-metering card.</div>
      <details class="opthelp">
        <summary>What do these options do? <span class="uw">— option help &amp; use-cases (click to expand)</span></summary>
        <p class="grp">Table method</p>
        <dl>
          <dt>Default (border)</dt>
          <dd>opendataloader's stock border-based table detection — finds tables by their drawn cell
            borders. Fast and exact on simple, single-page statements with clearly ruled tables.
            Weakness: it drops rows from borderless or multi-page tables (on a 20-page multi-column test statement it
            captured only 55 of ~251 transactions).
            <span class="uw">Use when: comparing against cluster, or a simple statement you know is fully ruled.</span></dd>
          <dt>Cluster (border+cluster)</dt>
          <dd>border detection PLUS a clustering pass that groups text into rows even without drawn
            borders and recovers rows that continue across pages. This is the SUS production default.
            <span class="uw">Use when: real multi-page bank statements (the 20-page test went 55 &rarr; 251
            transactions, 4.5&times;). Safe on simple statements too (identical output on the synthetic
            corpus), so there's rarely a reason to turn it off.</span></dd>
        </dl>
        <p class="grp">Checkboxes (local opendataloader levers; all off by default)</p>
        <dl>
          <dt>use-struct-tree</dt>
          <dd>reads a tagged PDF's structure tree for reading order instead of geometric XY-cut layout
            analysis.
            <span class="uw">Use when: a born-digital PDF carries proper accessibility tags AND its
            reading order comes out scrambled. No effect on untagged PDFs (most bank statements) —
            leave off unless a specific PDF reads out of order.</span></dd>
          <dt>keep-line-breaks</dt>
          <dd>preserves the original line breaks in extracted text instead of reflowing them to spaces.
            <span class="uw">Use when: a statement collapses into paragraph text and the line-based
            fallback (one transaction per line) is in play. With cluster (which already tabularizes) it
            usually changes nothing — useful mainly for diagnosing blob-style statements.</span></dd>
          <dt>include-header-footer</dt>
          <dd>keeps page headers/footers (repeated column headers, page numbers, bank address) that are
            normally stripped.
            <span class="uw">Use when: a multi-page table repeats its header row each page and you want
            to confirm those repeats are captured/handled. Usually adds noise — leave off for normal
            parsing.</span></dd>
        </dl>
      </details>
      <div class="hint" id="corpusHint"></div>
      <input type="file" id="file" accept="application/pdf,.pdf" class="vh">
      <label class="dz" id="drop" for="file">
        <strong>Drop a PDF here</strong>, or <span class="pick">choose a file…</span>
        <span class="fname" id="fname"></span>
      </label>
    </div>
  </section>
  <div id="out"></div>
  </div>

  <div id="pane-batch" class="pane" hidden>
  <section class="card" style="margin-top:0; border-top-left-radius:0">
    <h2>0 &middot; Batch input — point at a folder of test PDFs (nested by company is fine)
      <span id="batchTimer" style="margin-left:auto; color:var(--muted); font-family:var(--mono); font-size:12px; font-weight:400"></span></h2>
    <div class="body">
      <div class="controls">
        <div>
          <label>Parse path</label>
          <div class="seg" id="bforce">
            <button data-f="" class="on">Auto</button>
            <button data-f="digital">Digital</button>
            <button data-f="scanned">Scanned</button>
          </div>
        </div>
        <button class="go" id="bgo" disabled>Run batch</button>
        <button class="go" id="bstop" style="display:none; background:var(--bad); color:#fff">Stop</button>
      </div>
      <!-- webkitdirectory turns the SAME OS file-explorer dialog into a folder picker; the browser
           then hands us every PDF beneath it (nested subfolders kept via webkitRelativePath). -->
      <input type="file" id="dir" webkitdirectory directory multiple class="vh">
      <label class="dz" id="bdrop" for="dir">
        <strong>Choose a folder…</strong> — the OS picker opens in folder mode; every PDF beneath it is parsed.
        <span class="fname" id="dirname"></span>
      </label>
      <div class="hint">Reads recursively. Scanned PDFs report <span class="mono">ocr_gated</span>
        (OCR is Phase-11-deferred). Each file is uploaded, parsed, and deleted — nothing persisted. Synthetic data only (D-23).</div>
    </div>
  </section>
  <div id="batchProgress" style="display:none" class="progress"></div>
  <div id="batchOut"></div>
  </div>
</main>
<script>
const $ = s => document.querySelector(s);
let force = "";

async function loadCorpus() {
  const r = await fetch("/api/corpus");
  const d = await r.json();
  const sel = $("#corpus");
  sel.innerHTML = "";
  if (!d.statements.length) {
    sel.innerHTML = "<option value=''>(no corpus found)</option>";
    $("#corpusHint").textContent = "Corpus dir not found: " + d.corpus_dir + " — use the path field.";
    return;
  }
  for (const s of d.statements) {
    const o = document.createElement("option");
    o.value = s.path; o.textContent = s.name + "  [" + s.kind + "]";
    sel.appendChild(o);
  }
  $("#corpusHint").textContent = d.statements.length + " synthetic statements in " + d.corpus_dir;
}

$("#force").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  force = b.dataset.f;
  [...$("#force").children].forEach(x => x.classList.toggle("on", x === b));
});

// Local parser-config levers (mirror the server's ParseOptions). cfgQuery() rides on every
// parse request (corpus + upload) so the whole pipeline re-runs under the chosen settings.
// Default to the SUS production parse config (cluster) so the tool mirrors the worker; toggle to
// border to compare. Mirrors SUS_PARSE_DEFAULTS / run_pipeline's None-path on the server.
let parseCfg = { table_method: "cluster", use_struct_tree: false, keep_line_breaks: false, include_header_footer: false };
$("#tableMethod").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  parseCfg.table_method = b.dataset.v;
  [...$("#tableMethod").children].forEach(x => x.classList.toggle("on", x === b));
});
$("#optStructTree").addEventListener("change", e => { parseCfg.use_struct_tree = e.target.checked; });
$("#optLineBreaks").addEventListener("change", e => { parseCfg.keep_line_breaks = e.target.checked; });
$("#optHeaderFooter").addEventListener("change", e => { parseCfg.include_header_footer = e.target.checked; });
// Geometry-probe mode: route the next UPLOAD to the PII-safe column-geometry endpoint instead of
// the full pipeline (reports token x-positions only — no statement text).
let geoProbe = false;
$("#optGeoProbe").addEventListener("change", e => { geoProbe = e.target.checked; if (geoProbe) { sweep = false; $("#optSweep").checked = false; } });
let sweep = false;
$("#optSweep").addEventListener("change", e => { sweep = e.target.checked; if (sweep) { geoProbe = false; $("#optGeoProbe").checked = false; } });
function cfgQuery() {
  return "&table_method=" + encodeURIComponent(parseCfg.table_method)
    + "&use_struct_tree=" + (parseCfg.use_struct_tree ? 1 : 0)
    + "&keep_line_breaks=" + (parseCfg.keep_line_breaks ? 1 : 0)
    + "&include_header_footer=" + (parseCfg.include_header_footer ? 1 : 0);
}

$("#go").addEventListener("click", run);

function setBusy(label) {
  $("#go").disabled = true;
  $("#out").innerHTML = "<section class='card'><div class='body'>" + esc(label) + "</div></section>";
}

async function run() {
  const path = $("#corpus").value;
  if (!path) return;
  $("#fname").textContent = "";
  setBusy("Parsing corpus statement…");
  try {
    const r = await fetch("/api/parse?path=" + encodeURIComponent(path) + "&force=" + encodeURIComponent(force) + cfgQuery());
    render(await r.json());
  } catch (e) {
    $("#out").innerHTML = card("Error", "<div class='err'>" + esc(String(e)) + "</div>");
  } finally {
    $("#go").disabled = false;
  }
}

// A chosen file (via the OS file explorer) or a dropped file is read in the browser and its bytes
// are POSTed to the server (browsers do not expose the real local path). Same flow for both.
async function runUpload(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name)) {
    $("#out").innerHTML = card("Not a PDF", "<div class='err'>" + esc(file.name) + " is not a .pdf file.</div>");
    return;
  }
  $("#fname").textContent = file.name;
  const endpoint = sweep ? "/api/geometry-sweep" : geoProbe ? "/api/geometry-upload" : "/api/parse-upload";
  setBusy((sweep ? "Uploading + sweeping options of " : geoProbe ? "Uploading + probing geometry of " : "Uploading + parsing ") + file.name + " (sweep parses several configs — may take ~1 min)…");
  try {
    const buf = await file.arrayBuffer();
    const r = await fetch(endpoint + "?" + cfgQuery().slice(1), {
      method: "POST",
      headers: {
        "Content-Type": "application/pdf",
        "X-Filename": encodeURIComponent(file.name),
        "X-Force": force,
      },
      body: buf,
    });
    const d = await r.json();
    if (sweep) renderSweep(d); else if (geoProbe) renderGeometry(d); else render(d);
  } catch (e) {
    $("#out").innerHTML = card("Error", "<div class='err'>" + esc(String(e)) + "</div>");
  } finally {
    $("#go").disabled = false;
  }
}

// Render the PII-safe geometry probe. Stashes the raw result on window so it can be read
// programmatically (the probe carries NO statement text — only token x-positions + kind).
function renderGeometry(d) {
  window.__lastGeometry = d;
  if (!d || !d.ok) {
    $("#out").innerHTML = card("Geometry probe", "<div class='err'>" + esc(JSON.stringify(d, null, 2)) + "</div>", pill("failed", "bad"));
    return;
  }
  const head = kv([
    ["bbox available", String(d.bbox_available)],
    ["tables", d.n_tables],
    ["parse config", d.parse_options ? d.parse_options.table_method : "?"],
    ["path", d.classify ? d.classify.path_used : "?"],
  ]);
  const body = head
    + "<div class='note'>" + esc(d.note) + "</div>"
    + "<details open style='margin-top:10px'><summary>raw geometry JSON (numbers only)</summary>"
    + "<div class='tree' style='margin-top:8px; max-height:480px'>" + esc(JSON.stringify(d.tables, null, 2)) + "</div></details>";
  $("#out").innerHTML = card("Geometry probe (PII-safe)", body,
    pill(d.bbox_available ? "bbox available" : "no token bbox", d.bbox_available ? "ok" : "bad"));
}

// Render the PII-safe option sweep. Stashes the raw result on window for programmatic reading.
function renderSweep(d) {
  window.__lastSweep = d;
  if (!d || !d.ok) {
    $("#out").innerHTML = card("Option sweep", "<div class='err'>" + esc(JSON.stringify(d, null, 2)) + "</div>", pill("failed", "bad"));
    return;
  }
  const head = "<tr><th>config</th><th>tokens</th><th>rows</th><th>date in-band</th><th>txn rows</th>"
    + "<th>txns</th><th>recon</th><th style='text-align:right'>delta</th></tr>";
  const body = d.configs.map(c => {
    const g = c.geometry, dt = g ? g.date_tokens : null, rc = g ? g.row_classes : {};
    const recon = c.reconciliation;
    const verdict = c.error ? "parse err" : (c.normalize && !c.normalize.ok) ? "no recon"
      : recon ? (recon.passed ? "PASS" : "FAIL") : "–";
    return "<tr>"
      + "<td>" + esc(c.config) + "</td>"
      + "<td class='num'>" + (g ? g.n_tokens : "–") + "</td>"
      + "<td class='num'>" + (g ? g.n_rows : "–") + "</td>"
      + "<td class='num'>" + (dt ? dt.in_date_band + "/" + dt.total : "–") + "</td>"
      + "<td class='num'>" + (rc && rc.txn != null ? rc.txn : "–") + "</td>"
      + "<td class='num'>" + (c.normalize && c.normalize.ok ? c.normalize.txn_count : "–") + "</td>"
      + "<td>" + pill(verdict, verdict === "PASS" ? "ok" : "bad") + "</td>"
      + "<td class='num'>" + (recon ? esc(money(recon.delta)) : "–") + "</td>"
      + "</tr>";
  }).join("");
  $("#out").innerHTML = card("Option sweep (PII-safe)",
    "<div class='note'>" + esc(d.note) + "</div><table style='margin-top:10px'><thead>" + head
    + "</thead><tbody>" + body + "</tbody></table>"
    + "<details style='margin-top:10px'><summary>raw sweep JSON (numbers only)</summary>"
    + "<div class='tree' style='margin-top:8px; max-height:480px'>" + esc(JSON.stringify(d.configs, null, 2)) + "</div></details>",
    pill("digital", "ok"));
}

// File picker + drag-and-drop. The drop zone is a <label for="file">, so a click opens the OS
// file explorer natively (no fragile programmatic .click()); the change handler does the upload.
const drop = $("#drop"), fileInput = $("#file");
fileInput.addEventListener("change", e => { const f = e.target.files[0]; if (f) runUpload(f); fileInput.value = ""; });
["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "dragend"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => {
  e.preventDefault(); drop.classList.remove("over");
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) runUpload(f);
});
// Stop the browser from navigating to a file dropped anywhere outside the zone.
["dragover", "drop"].forEach(ev => window.addEventListener(ev, e => e.preventDefault()));

function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function card(title, bodyHtml, pill){ return "<section class='card'><h2>"+esc(title)+(pill||"")+"</h2><div class='body'>"+bodyHtml+"</div></section>"; }
function pill(text, cls){ return "<span class='pill "+cls+"'>"+esc(text)+"</span>"; }
function kv(pairs){ return "<dl class='kv'>"+pairs.map(([k,v])=>"<dt>"+esc(k)+"</dt><dd>"+esc(v)+"</dd>").join("")+"</dl>"; }
// Compact summary of the parser config that produced this result (echoed by the server).
function optsSummary(o){
  if (!o) return "default";
  const p = ["table=" + (o.table_method || "default")];
  if (o.use_struct_tree) p.push("struct-tree");
  if (o.keep_line_breaks) p.push("keep-line-breaks");
  if (o.include_header_footer) p.push("header/footer");
  if (o.reading_order && o.reading_order !== "xycut") p.push("reading-order=" + o.reading_order);
  return p.join(", ");
}
// Display-only thousands separators for money / quantity figures. Values arrive as exact-decimal
// STRINGS (the server keeps Decimal precision; pipeline.py jsonable-stringifies them), so we group
// the integer part with commas via regex and NEVER parse to a JS Number (which would drift the
// precision). Sign / parens / decimal tail are preserved; anything that isn't plainly numeric
// (EINs, ratios with extra chars, empty, null) passes through untouched.
function money(v){
  if (v == null || v === "") return v;
  const m = String(v).match(/^(\s*[-(]?\$?)(\d+)(\.\d+)?(\)?\s*)$/);
  if (!m) return v;
  return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (m[3] || "") + (m[4] || "");
}

function render(d) {
  // Stash the full result so the parse can be VERIFIED programmatically (mirrors __lastGeometry).
  // A PII-safe evaluate_script reads this and returns ONLY aggregate numbers (counts, recon totals,
  // balance-chain + date-continuity counts) — individual transaction text/values never leave here.
  window.__lastParse = d;
  if (!d.ok) {
    let html = card("1 · Classification", kv([
      ["is_scanned", d.classify?d.classify.is_scanned:"?"],
      ["bank_guess", d.classify?d.classify.bank_guess:"?"],
      ["path used", d.classify?d.classify.path_used:"?"],
    ]));
    if (d.gated) html += card("OCR gated", "<div class='gate'>"+esc(d.gated.message)+"</div>", pill(d.gated.reason,"warn"));
    if (d.error) html += card("Pipeline error — stage: "+d.error.stage, "<div class='err'>"+esc(d.error.message)+(d.error.detail?"\n\n"+esc(d.error.detail):"")+"</div>", pill("failed","bad"));
    $("#out").innerHTML = html;
    return;
  }

  let html = "";

  // 1 Classification + 2 Parse metering — same stage area, rendered side by side.
  const p = d.parse;
  const classCard = card("1 · Classification", kv([
    ["is_scanned", d.classify.is_scanned],
    ["bank_guess", d.classify.bank_guess ?? "(none)"],
    ["path used", d.classify.path_used],
    ["forced", d.classify.forced || "auto"],
  ]));
  const meterCard = card("2 · Parse metering", kv([
    ["latency", p.latency_ms + " ms"],
    ["pages", p.pages],
    ["pages × ms", p.resource_proxy.pages_x_ms],
    ["config", optsSummary(p.options)],
    ["warnings", p.warnings.length ? p.warnings.join(", ") : "(none)"],
  ]));
  html += "<div class='cardrow'>" + classCard + meterCard + "</div>";

  // 2 (cont.) Raw element tree — the raw output of the parse step (verbose, collapsed).
  const tree = p.element_tree.map(e => "  ".repeat(e.depth) + "<span class='t'>["+esc(e.type)+"]</span> " + esc(e.content)).join("\n");
  html += card("2 · Parse — raw element tree ("+p.element_tree.length+" elements)",
    "<details><summary>show / hide</summary><div class='tree' style='margin-top:10px'>"+tree+"</div></details>");

  // Canonical statement
  const c = d.canonical;
  let txnRows = c.transactions.map(t => "<tr>"
    + "<td class='mono'>"+esc(t.date)+"</td>"
    + "<td>"+esc(t.raw_description)+"</td>"
    + "<td class='num "+t.direction+"'>"+esc(money(t.amount))+"</td>"
    + "<td class='num'>"+esc(money(t.balance_after ?? ""))+"</td></tr>").join("");
  let canonBody = kv([
    ["account", c.account],
    ["period", c.period_start + "  to  " + c.period_end],
    ["beginning balance", money(c.beginning_balance)],
    ["ending balance (stated)", money(c.ending_balance_stated)],
    ["holder name", c.holder_name ?? "(not printed)"],
    ["holder address", c.holder_address ?? "(not printed)"],
    ["EIN", c.ein ?? "(not printed)"],
  ]);
  // The per-transaction table is collapsible (show / hide); the header metrics above stay visible.
  // Default COLLAPSED so the (PII-bearing) transaction rows are not rendered until explicitly expanded.
  canonBody += "<details style='margin-top:12px'><summary class='txntoggle'>Show / hide the "+c.transactions.length+" transactions</summary>"
    + "<table style='margin-top:10px'><thead><tr><th>Date</th><th>Description</th><th style='text-align:right'>Amount</th><th style='text-align:right'>Balance</th></tr></thead><tbody>"+txnRows+"</tbody></table></details>";
  html += card("3 · Canonical statement — "+c.transactions.length+" transactions", canonBody);

  // Reconciliation
  const r = d.reconciliation;
  let reconBody = kv([
    ["opening", money(r.inputs.opening)],
    ["+ credits", money(r.inputs.credits)],
    ["− debits", money(r.inputs.debits)],
    ["= computed closing", money(r.computed_closing)],
    ["stated closing", money(r.stated_closing)],
    ["delta", money(r.delta)],
  ]);
  const reconCard = card("4 · Reconciliation ($0.01 gate)", reconBody, pill(r.passed?"PASS":"FAIL", r.passed?"ok":"bad"));

  // Scrub
  const s = d.scrub;
  let scrubBody = kv([
    ["true revenue", money(s.true_revenue.value) + "   (" + s.true_revenue.inputs.qualifying.length + " qualifying, " + s.true_revenue.inputs.excluded.length + " excluded)"],
    ["average daily balance", money(s.average_daily_balance.value) + "   over " + s.average_daily_balance.inputs.days + " days"],
    ["negative days", s.negative_days.value],
    ["NSF events", s.nsf_count.value],
    ["deposit count", s.deposit_count.value],
  ]);
  if (s.true_revenue.inputs.excluded.length) {
    scrubBody += "<details style='margin-top:10px'><summary>excluded credits ("+s.true_revenue.inputs.excluded.length+")</summary><table style='margin-top:8px'><thead><tr><th>Description</th><th style='text-align:right'>Amount</th><th>Rule</th></tr></thead><tbody>"
      + s.true_revenue.inputs.excluded.map(x=>"<tr><td>"+esc(x.description)+"</td><td class='num'>"+esc(money(x.amount))+"</td><td>"+esc(x.rule)+"</td></tr>").join("")
      + "</tbody></table></details>";
  }
  scrubBody += "<div class='note'>"+esc(s.note)+"</div>";
  const scrubCard = card("5 · Scrub metrics", scrubBody);
  html += "<div class='cardrow'>" + reconCard + scrubCard + "</div>";   // row: 4 + 5

  // Obligations + DSCR — DSCR metrics stay visible; the classified-obligations LIST is collapsible
  // (show / hide), default collapsed so the (PII-bearing) per-obligation rows aren't rendered until asked.
  const o = d.obligations;
  let oblBody = kv([
    ["DSCR proxy", o.dscr_proxy.value + "   (" + o.dscr_proxy.inputs.month_basis + ")"],
    ["fixed obligations", money(o.fixed_obligations)],
    ["true monthly revenue", money(o.dscr_proxy.inputs.true_monthly_revenue)],
  ]);
  if (o.classified.length) {
    oblBody += "<details style='margin-top:12px'><summary class='txntoggle'>Show / hide the "+o.classified.length+" classified obligations</summary>"
      + "<table style='margin-top:10px'><thead><tr><th>Category</th><th>Token</th><th>Description</th><th style='text-align:right'>Amount</th></tr></thead><tbody>"
      + o.classified.map(x=>"<tr><td>"+esc(x.category)+"</td><td class='mono'>"+esc(x.token)+"</td><td>"+esc(x.description)+"</td><td class='num'>"+esc(money(x.amount))+"</td></tr>").join("")
      + "</tbody></table></details>";
  } else {
    oblBody += "<div class='empty' style='margin-top:10px'>no fixed obligations classified</div>";
  }
  html += card("6 · Obligations + DSCR proxy (§8)", oblBody);

  // Capacity
  const cap = d.capacity;
  const capCard = card("7 · Funding capacity (§12, generic / house band)", kv([
    ["supportable advance (low)", money(cap.supportable_advance.low)],
    ["supportable advance (high)", money(cap.supportable_advance.high)],
    ["band multiples", cap.supportable_advance.inputs.low_multiple + "x – " + cap.supportable_advance.inputs.high_multiple + "x revenue"],
    ["band source", cap.supportable_advance.inputs.band_source],
    ["holdback capacity", money(cap.holdback_capacity.value) ?? "(" + cap.holdback_capacity.inputs.provenance + ")"],
  ]));

  // Fraud
  const f = d.fraud;
  let fraudBody = f.flags.length
    ? f.flags.map(fl => "<div class='flag'><div class='name'>"+pill(fl.severity, fl.severity==="warning"?"warn":fl.severity==="info"?"info":"bad")+" "+esc(fl.name)+"</div><div class='detail'>"+esc(fl.detail)+"</div></div>").join("")
    : "<div class='empty'>no fraud signals fired</div>";
  fraudBody += "<div class='note'>"+esc(f.note)+"</div>";
  const fraudCard = card("8 · Fraud signals (§10 + document)", fraudBody, pill(f.flags.length+" flag"+(f.flags.length===1?"":"s"), f.flags.length?"warn":"ok"));
  html += "<div class='cardrow'>" + capCard + fraudCard + "</div>";   // row: 7 + 8

  $("#out").innerHTML = html;
}

// ------------------------------------------------------------------ Tabs
document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x === t));
  $("#pane-single").hidden = t.dataset.pane !== "single";
  $("#pane-batch").hidden = t.dataset.pane !== "batch";
}));

// ------------------------------------------------------------------ Batch tab
let bforce = "", pickedFiles = [], lastRows = [], batchAbort = false, batchController = null;
// runtime timer + per-file table view state (filter / sort / paginate)
let batchT0 = 0, batchTimerId = null;
let tblRows = [], tblCols = null, tblSort = { col: "", dir: 1 }, tblPage = 1, tblPageSize = 20,
    tblFilters = { outcome: "", company: "", q: "" }, tblIndex = new Map();

$("#bforce").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  bforce = b.dataset.f;
  [...$("#bforce").children].forEach(x => x.classList.toggle("on", x === b));
});

const BATCH_WARN_AT = 10;   // soft threshold — warn (never block) above this many PDFs
$("#dir").addEventListener("change", e => {
  const all = [...e.target.files];
  pickedFiles = all.filter(f => /\.pdf$/i.test(f.name));
  const root = (pickedFiles[0]?.webkitRelativePath || "").split("/")[0] || "(folder)";
  const skipped = all.length > pickedFiles.length ? `  (${all.length - pickedFiles.length} non-PDF skipped)` : "";
  const warn = pickedFiles.length > BATCH_WARN_AT
    ? `<div style="color:var(--warn); margin-top:5px">Heads up — ${pickedFiles.length} PDFs. Files parse one at a time (~0.5s+ each), so a large batch can take a while.`
      + `<div>Consider a smaller folder; you can also Stop mid-run and still get partial results.</div></div>`
    : "";
  $("#dirname").innerHTML = pickedFiles.length
    ? `${pickedFiles.length} PDF(s) under "${esc(root)}"${skipped}${warn}`
    : "no PDFs found in that folder";
  $("#bgo").disabled = pickedFiles.length === 0;
});

$("#bgo").addEventListener("click", runBatch);
$("#bstop").addEventListener("click", () => {
  batchAbort = true;                       // stop the loop before the next file
  if (batchController) batchController.abort();  // cancel any in-flight upload
  $("#bstop").disabled = true; $("#bstop").textContent = "Stopping…";
});

function relCompany(rel) {            // first subfolder under the picked root; "." if flat
  const p = rel.replace(/\\/g, "/").split("/").filter(Boolean);
  return p.length >= 3 ? p[1] : ".";
}

function batchRunning(on) {
  $("#bgo").style.display = on ? "none" : "";
  $("#bstop").style.display = on ? "" : "none";
  $("#bstop").disabled = false; $("#bstop").textContent = "Stop";
  $("#dir").disabled = on;
}

function startBatchTimer() {
  batchT0 = performance.now();
  const tick = () => { $("#batchTimer").textContent = "elapsed " + ((performance.now() - batchT0) / 1000).toFixed(1) + "s"; };
  tick();
  batchTimerId = setInterval(tick, 200);
}
function stopBatchTimer(label) { clearInterval(batchTimerId); batchTimerId = null; $("#batchTimer").textContent = label; }

async function runBatch() {
  if (!pickedFiles.length) return;
  batchAbort = false;
  batchRunning(true);
  startBatchTimer();
  $("#batchOut").innerHTML = "";
  const prog = $("#batchProgress");
  prog.style.display = "block";
  prog.innerHTML = "";
  const rows = [];
  for (let i = 0; i < pickedFiles.length; i++) {
    if (batchAbort) break;               // user pressed Stop between files
    const f = pickedFiles[i];
    const rel = f.webkitRelativePath || f.name;
    const line = document.createElement("div");
    line.textContent = `[${i + 1}/${pickedFiles.length}] ${rel} …`;
    prog.appendChild(line); prog.scrollTop = prog.scrollHeight;
    try {
      batchController = new AbortController();
      const buf = await f.arrayBuffer();
      const r = await fetch("/api/batch-file", {
        method: "POST",
        headers: { "Content-Type": "application/pdf",
          "X-Filename": encodeURIComponent(f.name),
          "X-Relpath": encodeURIComponent(rel),
          "X-Force": bforce },
        body: buf,
        signal: batchController.signal,
      });
      const d = await r.json();
      if (d.ok) { rows.push(d.row); line.textContent = `[${i + 1}/${pickedFiles.length}] ${rel} → ${d.row.outcome}` + (d.row.outcome === "ok" ? ` (${d.row.txn_count} txns, recon=${d.row.recon_passed})` : (d.row.failure_detail ? ` — ${d.row.failure_detail.slice(0,70)}` : "")); }
      else { line.textContent = `[${i + 1}/${pickedFiles.length}] ${rel} → ERROR ${d.error || ""}`;
        rows.push({ company: relCompany(rel), name: f.name, file: rel, outcome: "crash", failure_reason: d.error || "upload failed" }); }
    } catch (err) {
      if (batchAbort || err.name === "AbortError") { line.textContent = `[${i + 1}/${pickedFiles.length}] ${rel} → (stopped)`; break; }
      line.textContent = `[${i + 1}/${pickedFiles.length}] ${rel} → ERROR ${String(err)}`;
      rows.push({ company: relCompany(rel), name: f.name, file: rel, outcome: "crash", failure_reason: String(err) });
    }
  }
  lastRows = rows;
  const totalS = ((performance.now() - batchT0) / 1000).toFixed(1);
  const stopped = batchAbort;
  stopBatchTimer(`${stopped ? "stopped" : "total"} ${totalS}s · ${rows.length} file(s)`);
  const stopLine = document.createElement("div");
  stopLine.textContent = stopped
    ? `— stopped: parsed ${rows.length} of ${pickedFiles.length} file(s). Summary below covers the parsed subset.`
    : `— done: ${rows.length} file(s).`;
  prog.appendChild(stopLine); prog.scrollTop = prog.scrollHeight;

  // Aggregate via the shared server-side summarize() so the tab + CLI never drift.
  let summary = null, columns = null;
  if (rows.length) {
    try {
      const r = await fetch("/api/batch-summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rows) });
      const d = await r.json();
      if (d.ok) { summary = d.summary; columns = d.columns; }
    } catch (e) { /* fall through to a minimal client render */ }
    renderBatch(summary, columns, rows);
    if (stopped) $("#batchOut").insertAdjacentHTML("afterbegin",
      card("Run stopped early", "<div class='gate'>Parsed " + rows.length + " of " + pickedFiles.length + " file(s). The stats below cover only the parsed subset — re-run on a smaller folder for the rest.</div>", pill("stopped", "warn")));
  }
  batchRunning(false);
  batchController = null;
}

function statCell(n, label) { return `<div class='stat'><div class='n'>${esc(n)}</div><div class='l'>${esc(label)}</div></div>`; }
// min/med/p95/max of a quantity (latency ms, pages, txns) — comma-group each via money() so big
// latencies (e.g. 1,243) scan as easily as the currency figures on the Single-statement tab.
function num4(o) { return o ? `${money(o.min ?? "–")} / ${money(o.median ?? "–")} / ${money(o.p95 ?? "–")} / ${money(o.max ?? "–")}` : "–"; }

function renderBatch(s, columns, rows) {
  let html = "";
  if (s) {
    const oc = s.outcomes || {};
    html += card("Overview — " + s.total_files + " file(s)",
      "<div class='stat-grid'>"
      + statCell((s.classification?.digital || 0) + " / " + (s.classification?.scanned || 0), "digital / scanned")
      + statCell(oc.ok || 0, "ok")
      + statCell(oc.normalize_error || 0, "normalize fail")
      + statCell(oc.parse_error || 0, "parse fail")
      + statCell(oc.ocr_gated || 0, "ocr gated")
      + statCell((oc.crash || 0) + (oc.error || 0), "crash / error")
      + "</div>"
      + "<div class='kv' style='margin-top:12px'>"
      + "<dt>parse latency ms (min/med/p95/max)</dt><dd>" + num4(s.latency_ms) + "</dd>"
      + "<dt>pages (min/med/p95/max)</dt><dd>" + num4(s.pages) + "</dd>"
      + "<dt>txns on ok (min/med/p95/max)</dt><dd>" + num4(s.txn_count_on_ok) + "  (" + (s.ok_with_zero_txns||0) + " ok-but-zero-txn)</dd>"
      + "<dt>reconciliation</dt><dd>" + (s.reconciliation ? `${s.reconciliation.passed} pass / ${s.reconciliation.failed} fail` + (s.reconciliation.pass_rate_pct != null ? `  (${s.reconciliation.pass_rate_pct}%)` : "") : "–") + "</dd>"
      + "</div>");

    const nf = s.normalize_failures_by_missing_fields || [];
    if (nf.length) html += card("Normalize failures — by missing header field(s)",
      "<table><thead><tr><th>count</th><th>missing</th></tr></thead><tbody>"
      + nf.map(([d, n]) => `<tr><td class='num'>${n}</td><td class='mono'>${esc(d || "(no detail)")}</td></tr>`).join("") + "</tbody></table>",
      pill("the header-vocab problem", "warn"));

    const pf = s.parse_failures_by_reason || [];
    if (pf.length) html += card("Parse failures — by reason",
      "<table><thead><tr><th>count</th><th>reason</th></tr></thead><tbody>"
      + pf.map(([d, n]) => `<tr><td class='num'>${n}</td><td>${esc(d)}</td></tr>`).join("") + "</tbody></table>");

    const bc = s.by_company || {}, ct = s.company_timing || {};
    const comps = Object.keys(bc);
    if (comps.length > 1) html += card("Per-company — outcomes + processing time",
      "<table><thead><tr><th>company</th><th style='text-align:right'>files</th><th style='text-align:right'>total time</th><th style='text-align:right'>avg/file</th><th>outcomes</th></tr></thead><tbody>"
      + comps.sort().map(c => { const t = ct[c] || {}; const tot = t.total_wall_ms || 0; const files = t.files || 0;
          return `<tr><td class='mono'>${esc(c)}</td><td class='num'>${files}</td><td class='num'>${money((tot/1000).toFixed(1))}s</td><td class='num'>${money(t.avg_wall_ms ?? 0)} ms</td><td>${esc(Object.entries(bc[c]).map(([k,v])=>k+"="+v).join(", "))}</td></tr>`; }).join("")
      + "</tbody></table>");
  }

  // Per-file table — filterable, sortable, paginated. State drives renderTable().
  tblRows = rows; tblCols = columns; tblSort = { col: "", dir: 1 }; tblPage = 1;
  tblFilters = { outcome: "", company: "", q: "" };
  // Stamp each row with its original input position (1-based) so the "#" column stays put
  // through filtering/sorting — keyed on the object so it never enters the CSV/JSON exports.
  tblIndex = new Map(); rows.forEach((r, i) => tblIndex.set(r, i + 1));
  const outs = distinct(rows, "outcome"), companies = distinct(rows, "company");
  let controls = "<div class='controls' style='margin-bottom:12px; align-items:flex-end'>"
    + "<div><label>Outcome</label><select id='fOutcome'><option value=''>all</option>" + outs.map(o => `<option>${esc(o)}</option>`).join("") + "</select></div>";
  if (companies.length > 1) controls += "<div><label>Company</label><select id='fCompany'><option value=''>all</option>" + companies.map(c => `<option>${esc(c)}</option>`).join("") + "</select></div>";
  controls += "<div class='grow'><label>Search file</label><input type='text' id='fQ' placeholder='filename contains…' style='width:100%'></div>"
    + "<div><label>Rows / page</label><select id='fPageSize'><option>20</option><option>50</option><option>100</option><option value='0'>All</option></select></div>"
    + "<div><label style='visibility:hidden'>reset</label><button class='dlbtn' id='fReset'>Reset filters &amp; sort</button></div>"
    + "</div>";
  html += card("Per-file results — " + rows.length + " file(s)",
    controls
    + "<div style='overflow-x:auto'><table id='ftable'>"
    + "<colgroup><col style='width:4%'><col style='width:13%'><col style='width:15%'><col style='width:8%'><col style='width:12%'><col style='width:6%'><col style='width:7%'><col style='width:6%'><col style='width:9%'><col style='width:20%'></colgroup>"
    + "<thead id='fthead'></thead><tbody id='ftbody'></tbody></table></div>"
    + "<div id='fpager' style='margin-top:10px; display:flex; gap:12px; align-items:center; color:var(--muted); font-size:12px'></div>",
    "<span style='margin-left:auto; display:flex; gap:8px'>"
    + "<button class='dlbtn' id='dlcsv' style='margin:0; background:var(--panel)' title='all parsed rows'>Download CSV</button>"
    + "<button class='dlbtn' id='dljson' style='margin:0; background:var(--panel)' title='rows + summary'>Download JSON</button></span>");

  $("#batchOut").innerHTML = html;

  // Wire filter / sort / page-size controls (each resets to page 1 then re-renders the table).
  $("#fOutcome").addEventListener("change", e => { tblFilters.outcome = e.target.value; tblPage = 1; renderTable(); });
  if ($("#fCompany")) $("#fCompany").addEventListener("change", e => { tblFilters.company = e.target.value; tblPage = 1; renderTable(); });
  $("#fQ").addEventListener("input", e => { tblFilters.q = e.target.value; tblPage = 1; renderTable(); });
  $("#fPageSize").addEventListener("change", e => { tblPageSize = parseInt(e.target.value, 10); tblPage = 1; renderTable(); });
  $("#fReset").addEventListener("click", () => {
    tblFilters = { outcome: "", company: "", q: "" };
    tblSort = { col: "", dir: 1 };   // no sort col -> renderTable leaves original input order
    tblPage = 1; tblPageSize = 20;
    $("#fOutcome").value = ""; if ($("#fCompany")) $("#fCompany").value = "";
    $("#fQ").value = ""; $("#fPageSize").value = "20";
    renderTable();
  });
  $("#fthead").addEventListener("click", e => {
    const th = e.target.closest("th[data-col]"); if (!th) return;
    const c = th.dataset.col;
    if (tblSort.col === c) tblSort.dir *= -1; else { tblSort.col = c; tblSort.dir = 1; }
    renderTable();
  });

  const COLS = columns || ["company","name","classification","path_used","outcome","pages","size_kb","parse_latency_ms","wall_ms","txn_count","recon_passed","recon_delta","bank_guess","warnings","failure_stage","failure_reason","failure_detail","file"];
  $("#dlcsv").onclick = () => download("corpus-stats.csv", toCSV(COLS, rows), "text/csv");
  $("#dljson").onclick = () => download("corpus-stats.json", JSON.stringify({ summary: s, files: rows }, null, 2), "application/json");

  renderTable();
}

function distinct(rows, key) {
  return [...new Set(rows.map(r => String(r[key] ?? "")).filter(v => v !== ""))].sort();
}

function cmpVals(a, b) {                 // numeric when both look numeric, else case-insensitive string
  const na = parseFloat(a), nb = parseFloat(b);
  const aNum = a != null && a !== "" && !isNaN(na) && /^-?[\d.]+$/.test(String(a));
  const bNum = b != null && b !== "" && !isNaN(nb) && /^-?[\d.]+$/.test(String(b));
  if (aNum && bNum) return na - nb;
  return String(a ?? "").toLowerCase().localeCompare(String(b ?? "").toLowerCase());
}

// Re-render JUST the table body + headers + pager from the current filter/sort/page state.
function renderTable() {
  const cols = [["company","company"],["name","file"],["classification","class"],["outcome","outcome"],
                ["pages","pages"],["parse_latency_ms","ms"],["txn_count","txns"],["recon_passed","recon"]];
  $("#fthead").innerHTML = "<tr><th>#</th>" + cols.map(([k, lbl]) => {
    const arrow = tblSort.col === k ? (tblSort.dir > 0 ? " ▲" : " ▼") : "";
    return `<th data-col='${k}' style='cursor:pointer; white-space:nowrap'>${esc(lbl)}${arrow}</th>`;
  }).join("") + "<th>detail</th></tr>";

  let rows = tblRows.filter(r => {
    if (tblFilters.outcome && r.outcome !== tblFilters.outcome) return false;
    if (tblFilters.company && r.company !== tblFilters.company) return false;
    if (tblFilters.q) { const hay = ((r.name || "") + " " + (r.file || "")).toLowerCase(); if (!hay.includes(tblFilters.q.toLowerCase())) return false; }
    return true;
  });
  if (tblSort.col) { const c = tblSort.col, d = tblSort.dir; rows = rows.slice().sort((a, b) => d * cmpVals(a[c], b[c])); }

  const total = rows.length;
  const size = tblPageSize > 0 ? tblPageSize : (total || 1);
  const pages = Math.max(1, Math.ceil(total / size));
  if (tblPage > pages) tblPage = pages;
  const slice = rows.slice((tblPage - 1) * size, (tblPage - 1) * size + size);

  const cls = o => o === "ok" ? "ok2" : (o === "ocr_gated" ? "warn2" : "bad");
  $("#ftbody").innerHTML = slice.map(r => "<tr>"
    + `<td class='num' style='color:var(--muted)'>${tblIndex.get(r) ?? ""}</td>`
    + `<td class='mono'>${esc(r.company || "")}</td>`
    + `<td>${esc(r.name || r.file || "")}</td>`
    + `<td>${esc(r.classification || "")}</td>`
    + `<td class='${cls(r.outcome)}'>${esc(r.outcome || "")}</td>`
    + `<td class='num'>${esc(money(r.pages ?? ""))}</td>`
    + `<td class='num'>${esc(money(r.parse_latency_ms ?? ""))}</td>`
    + `<td class='num'>${esc(money(r.txn_count ?? ""))}</td>`
    + `<td>${esc(r.recon_passed ?? "")}</td>`
    + `<td class='mono' style='max-width:280px'>${esc((r.failure_detail || r.failure_reason || "").slice(0,140))}</td>`
    + "</tr>").join("") || "<tr><td colspan='10' class='empty'>no rows match the filter</td></tr>";

  const pager = $("#fpager");
  if (total > size) {
    pager.innerHTML = "<button class='dlbtn' id='pgPrev'>‹ Prev</button>"
      + `<span>Page <input id='pgInput' type='number' min='1' max='${pages}' value='${tblPage}' title='type a page number and press Enter' style='width:56px; background:var(--panel2); color:var(--ink); border:1px solid var(--line); border-radius:6px; padding:4px 6px; font-family:var(--mono); font-size:12px'> of ${pages} &middot; ${total} rows</span>`
      + "<button class='dlbtn' id='pgNext'>Next ›</button>";
    $("#pgPrev").disabled = tblPage <= 1; $("#pgNext").disabled = tblPage >= pages;
    $("#pgPrev").onclick = () => { if (tblPage > 1) { tblPage--; renderTable(); } };
    $("#pgNext").onclick = () => { if (tblPage < pages) { tblPage++; renderTable(); } };
    const jump = e => { let v = parseInt(e.target.value, 10); if (isNaN(v)) v = tblPage; const t = Math.min(pages, Math.max(1, v)); if (t !== tblPage) { tblPage = t; renderTable(); } else e.target.value = tblPage; };
    $("#pgInput").onchange = jump;   // fires on Enter / blur
  } else {
    pager.innerHTML = `<span>${total} row(s)${total !== tblRows.length ? " (filtered from " + tblRows.length + ")" : ""}</span>`;
  }
}

function toCSV(cols, rows) {
  const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.join(",")].concat(rows.map(r => cols.map(c => q(r[c])).join(","))).join("\n");
}
function download(name, text, mime) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

loadCorpus();
</script>
</body>
</html>
"""


def _host_allowed(host_header: str | None, port: int) -> bool:
    """Only a loopback Host is served: a DNS-rebinding page (evil.example resolving to 127.0.0.1)
    sends its own name in Host, so it is refused even though the socket is local."""
    if not host_header:
        return False
    return host_header.strip().lower() in {f"127.0.0.1:{port}", f"localhost:{port}", f"[::1]:{port}"}


def _corpus_path(raw: str) -> Path | None:
    """Resolve a /api/parse path, but ONLY inside the synthetic corpus folder (the picker's source).
    Anything else (another folder on the machine, a ../ escape) is refused."""
    try:
        candidate = Path(raw).resolve()
        root = CORPUS.resolve()
    except (OSError, ValueError):
        return None
    if candidate.suffix.lower() != ".pdf" or not candidate.is_relative_to(root):
        return None
    return candidate


class _Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: bytes, content_type: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def _guard_host(self) -> bool:
        if _host_allowed(self.headers.get("Host"), self.server.server_address[1]):
            return True
        self._json({"ok": False, "error": {"stage": "host", "message": "forbidden host"}}, 403)
        return False

    def _json(self, obj, code: int = 200) -> None:
        self._send(code, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self) -> None:  # noqa: N802 (stdlib naming)
        if not self._guard_host():
            return
        parsed = urlparse(self.path)
        route = parsed.path
        if route == "/" or route == "/index.html":
            self._send(200, _PAGE.encode("utf-8"), "text/html; charset=utf-8")
            return
        if route == "/api/corpus":
            self._json(_corpus_listing())
            return
        if route == "/api/parse":
            qs = parse_qs(parsed.query)
            path = (qs.get("path") or [""])[0]
            force = (qs.get("force") or [""])[0] or None
            if not path:
                self._json({"ok": False, "error": {"stage": "input", "message": "missing path"}}, 400)
                return
            safe = _corpus_path(path)
            if safe is None:
                self._json({"ok": False, "error": {"stage": "input",
                            "message": "path must be a PDF inside the synthetic corpus folder"}}, 400)
                return
            try:
                opts = _parse_options_from_query(qs)
                self._json(run_pipeline(str(safe), force, parse_options=opts))
            except Exception as exc:  # noqa: BLE001 - surface any fault as JSON, never 500-crash the tool
                self._json({"ok": False, "error": {"stage": "server", "message": str(exc)}}, 200)
            return
        self._json({"ok": False, "error": {"stage": "route", "message": "not found"}}, 404)

    def _read_body(self) -> bytes | None:
        """Read a length-bounded request body, or None if missing / too large."""
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > _MAX_UPLOAD_BYTES:
            return None
        return self.rfile.read(length)

    def _batch_file(self) -> None:
        """Parse ONE uploaded PDF and return its compact stat row (the Batch tab calls this per file).

        Identical upload model to ``/api/parse-upload`` (bytes -> temp -> parse -> delete; nothing
        persisted, D-23), but returns the flat row that ``corpus_stats.row_from_result`` builds so the
        Batch tab and the CLI batch run share one definition of "what we record per file".
        """
        body = self._read_body()
        if body is None:
            self._json({"ok": False, "error": f"missing or too-large body (max {_MAX_UPLOAD_BYTES // (1024*1024)} MB)"})
            return
        if not body.startswith(b"%PDF"):
            self._json({"ok": False, "error": "not a PDF (no %PDF header)"})
            return

        name = unquote(self.headers.get("X-Filename", "upload.pdf"))
        # X-Relpath is the browser's webkitRelativePath, e.g. "test-data/CompanyA/jan.pdf".
        relpath = unquote(self.headers.get("X-Relpath", name))
        force = (self.headers.get("X-Force", "") or "").strip() or None

        # company = the first subfolder under the picked root ("." if the file sits in the root).
        parts = [p for p in relpath.replace("\\", "/").split("/") if p]
        company = parts[1] if len(parts) >= 3 else "."

        tmp = tempfile.NamedTemporaryFile(prefix="sus_devtool_", suffix=".pdf", delete=False)
        tmp_path = tmp.name
        try:
            tmp.write(body)
            tmp.close()
            base = base_row(
                company=company, file=relpath, name=name,
                size_kb=round(len(body) / 1024, 1), pages=page_count(tmp_path),
            )
            started = time.monotonic()
            res = run_pipeline(tmp_path, force)
            row = row_from_result(res, base, int((time.monotonic() - started) * 1000))
            self._json({"ok": True, "row": row})
        except Exception as exc:  # noqa: BLE001 - surface as JSON, never 500-crash the batch
            self._json({"ok": False, "error": str(exc)})
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    def _batch_summary(self) -> None:
        """Aggregate a posted list of stat rows via the shared ``corpus_stats.summarize`` (one source)."""
        body = self._read_body()
        if body is None:
            self._json({"ok": False, "error": "missing body"})
            return
        try:
            rows = json.loads(body.decode("utf-8"))
            self._json({"ok": True, "summary": summarize(rows), "columns": CSV_COLUMNS})
        except Exception as exc:  # noqa: BLE001
            self._json({"ok": False, "error": str(exc)})

    def _geometry_upload(self) -> None:
        """Parse ONE uploaded PDF and return the PII-safe column-geometry probe (NO statement text).

        Same upload model as ``/api/parse-upload`` (bytes -> temp -> probe -> delete; nothing
        persisted, D-23), but returns only token GEOMETRY (x-positions + money/date/other kind) so
        the column structure can be inspected on a real statement the AI must not read.
        """
        body = self._read_body()
        if body is None:
            self._json({"ok": False, "error": {"stage": "upload",
                        "message": f"missing or too-large body (max {_MAX_UPLOAD_BYTES // (1024*1024)} MB)"}})
            return
        if not body.startswith(b"%PDF"):
            self._json({"ok": False, "error": {"stage": "upload", "message": "not a PDF (no %PDF header)"}})
            return
        force = (self.headers.get("X-Force", "") or "").strip() or None
        opts = _parse_options_from_query(parse_qs(urlparse(self.path).query))
        tmp = tempfile.NamedTemporaryFile(prefix="sus_geo_", suffix=".pdf", delete=False)
        tmp_path = tmp.name
        try:
            tmp.write(body)
            tmp.close()
            self._json(geometry_probe(tmp_path, force, parse_options=opts))
        except Exception as exc:  # noqa: BLE001 - surface as JSON, never 500-crash the tool
            self._json({"ok": False, "error": {"stage": "server", "message": str(exc)}})
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    def _geometry_sweep_upload(self) -> None:
        """Parse ONE uploaded PDF under several opendataloader option combos; return the PII-safe
        comparison (token/row counts, date-fusion, recon verdict per config). Same upload model as
        ``/api/geometry-upload`` (bytes -> temp -> sweep -> delete; nothing persisted, D-23)."""
        body = self._read_body()
        if body is None:
            self._json({"ok": False, "error": {"stage": "upload",
                        "message": f"missing or too-large body (max {_MAX_UPLOAD_BYTES // (1024*1024)} MB)"}})
            return
        if not body.startswith(b"%PDF"):
            self._json({"ok": False, "error": {"stage": "upload", "message": "not a PDF (no %PDF header)"}})
            return
        force = (self.headers.get("X-Force", "") or "").strip() or None
        tmp = tempfile.NamedTemporaryFile(prefix="sus_sweep_", suffix=".pdf", delete=False)
        tmp_path = tmp.name
        try:
            tmp.write(body)
            tmp.close()
            self._json(geometry_sweep(tmp_path, force))
        except Exception as exc:  # noqa: BLE001 - surface as JSON, never 500-crash the tool
            self._json({"ok": False, "error": {"stage": "server", "message": str(exc)}})
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    def do_POST(self) -> None:  # noqa: N802 (stdlib naming)
        if not self._guard_host():
            return
        parsed = urlparse(self.path)
        if parsed.path == "/api/batch-file":
            self._batch_file()
            return
        if parsed.path == "/api/batch-summary":
            self._batch_summary()
            return
        if parsed.path == "/api/geometry-upload":
            self._geometry_upload()
            return
        if parsed.path == "/api/geometry-sweep":
            self._geometry_sweep_upload()
            return
        if parsed.path != "/api/parse-upload":
            self._json({"ok": False, "error": {"stage": "route", "message": "not found"}}, 404)
            return

        # A picked/dropped file arrives as raw PDF bytes (the browser never exposes the local path).
        # We write them to a temp file, run the pipeline on it, and delete the temp immediately —
        # nothing is persisted (synthetic-only, D-23).
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > _MAX_UPLOAD_BYTES:
            self._json(
                {"ok": False, "error": {"stage": "upload",
                 "message": f"missing or too-large body (max {_MAX_UPLOAD_BYTES // (1024*1024)} MB)"}}
            )
            return

        body = self.rfile.read(length)
        if not body.startswith(b"%PDF"):
            self._json({"ok": False, "error": {"stage": "upload",
                        "message": "not a PDF (the file does not start with the %PDF header)"}})
            return

        filename = unquote(self.headers.get("X-Filename", "upload.pdf"))
        force = (self.headers.get("X-Force", "") or "").strip() or None
        opts = _parse_options_from_query(parse_qs(parsed.query))

        tmp = tempfile.NamedTemporaryFile(prefix="sus_devtool_", suffix=".pdf", delete=False)
        tmp_path = tmp.name
        try:
            tmp.write(body)
            tmp.close()
            result = run_pipeline(tmp_path, force, parse_options=opts)
            # Echo the original display name, not the throwaway temp path.
            result["file"] = filename
            self._json(result)
        except Exception as exc:  # noqa: BLE001 - surface any fault as JSON, never 500-crash the tool
            self._json({"ok": False, "error": {"stage": "server", "message": str(exc)}})
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    def log_message(self, fmt: str, *args) -> None:  # quieter console
        sys.stderr.write("  %s\n" % (fmt % args))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=_DEFAULT_PORT, help=f"port (default {_DEFAULT_PORT})")
    args = ap.parse_args()

    server = ThreadingHTTPServer((_HOST, args.port), _Handler)
    url = f"http://{_HOST}:{args.port}"
    print(f"SUS Parser Dev Tool  ->  {url}")
    print(f"  corpus: {CORPUS}")
    print("  synthetic data only (D-23); OCR off by default (Phase-11 deferred). Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopping.")
        server.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
