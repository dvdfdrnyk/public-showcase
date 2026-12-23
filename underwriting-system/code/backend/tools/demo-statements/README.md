# Demo statements — synthetic, varying PARSE complexity

Born-digital (real text layer — **not** scanned/OCR) MCA merchant bank statements for the
investor/video demo. Upload these into the app (**New Deal → upload statements**) to show the
full pipeline — parse → $0.01 reconcile → scrub → DSCR/capacity → fraud → matching → offers —
on layouts of increasing **structural** parse difficulty.

**ALL SYNTHETIC / non-PII** (SR-11 / D-23 / CISO 3.2). Fake businesses, accounts, and
transactions; every running balance reconciles to the penny. Regenerate any time:

```
cd "code/backend"
uv run python tools/make_demo_statements.py            # 3 months each (default)
```

## The set — 3 merchants, 3 consecutive months each (9 PDFs)

A real merchant banks at one institution, so each merchant keeps ONE layout across its months;
parse complexity varies **across** merchants. Months are distinct so the recon chart never
collides month labels. All 9 **parse + reconcile (Δ $0.00)** — verified through the production
pipeline (`tools/pipeline.py`).

| Tier | Merchant (file prefix) | Layout / parse challenge | Profile (per-month, parsed) |
|---|---|---|---|
| **1 — Simple** | Summit Ridge Cafe (`summit-ridge-cafe_*`) | Clean single **bordered** table: Date · Description · Amount · Balance | Strong: ~**$45k** true revenue, ADB ~$52–60k, **0 NSF** → qualifies broadly, best terms |
| **2 — Medium** | Harbor Point Auto Care (`harbor-point-auto_*`) | Separate **Deposits / Withdrawals / Balance** columns, Summary box, multi-line memos | Moderate: ~**$23–25k** revenue, ADB ~$22–24k, **1 NSF** → qualifies for most |
| **3 — Complex** | Crosstown Logistics (`crosstown-logistics_*`) | **Borderless** layout (column x-positions only, no gridlines), variable row heights, multi-line memos with embedded dates → exercises geometry reconstruction | Risky: ~**$10–12k** revenue, ADB ~$9–12k, **4 NSF** → qualifies for lenient lenders only, worse terms |

(`--daily-balance` adds a "Daily Ending Balance" pseudo-table to the complex tier; off by default
because the normalize fix to *skip* such pseudo-tables is still a todo — leaving it on can break
recon. See `2026-06-24-sus-parser-column-aware-cluster-fix`.)

## Suggested demo narrative

1. **Strong deal (Summit Ridge):** create a deal, upload the 3 statements, watch them auto-parse;
   recon goes green, the scrub shows clean high revenue + high ADB + zero NSFs, and matching
   returns a full slate of qualified lenders with strong offers. The happy path, end to end.
2. **Risky deal (Crosstown):** contrast — same flow, but on a harder (borderless) layout the
   parser still reconstructs cleanly, the scrub surfaces low revenue + low ADB + 4 NSFs/mo, and
   matching narrows to a couple lenient lenders with worse terms. Shows the underwriting + the
   parser's robustness across formats in one move.
3. **Moderate deal (Harbor Point):** the in-between, if you want a third.

> Note: balances trend mildly upward across the 3 months (each month is net cash-flow positive
> with continuity carried into the next opening) — reads as a steady/growing business; revenue +
> NSF counts carry the risk gradient.
