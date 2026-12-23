#!/usr/bin/env python3
"""Generate SYNTHETIC born-digital MCA demo bank statements across PARSING-complexity tiers.

For the investor/video demo: upload these into the app (New Deal -> upload statements) to
showcase the full pipeline (parse -> $0.01 reconcile -> scrub metrics -> DSCR/capacity ->
fraud -> matching -> offers) on bank-statement layouts of increasing PARSE difficulty
(structure-wise, NOT visual/OCR — every file here has a real text layer).

SR-11 / D-23 / CISO 3.2: EVERYTHING here is fake. Business names, account numbers, and every
transaction are synthetic and the running balance reconciles arithmetically (so the $0.01
recon passes). NEVER point this at, or co-locate it with, a real statement.

Three merchants, each one bank FORMAT (a real merchant uses one bank => one layout across
months), 3 consecutive + DISTINCT months each (distinct so the recon chart never collides
month labels — see todo 2026-06-23):

  tier 1  SIMPLE  — Summit Ridge Cafe        — clean bordered Date|Description|Amount|Balance
                    table. Strong, clean profile (high revenue, 0 NSF, high ADB).
  tier 2  MEDIUM  — Harbor Point Auto Care    — separate Deposits/Withdrawals/Balance columns,
                    a Summary box, multi-line memos. Moderate profile (some NSFs).
  tier 3  COMPLEX — Crosstown Logistics Co     — BORDERLESS canvas layout (no gridlines, column
                    x-positions only), variable row heights, multi-line memos with embedded
                    dates. Risky profile (several NSFs, a few negative-balance days). Exercises
                    geometry clustering. (Daily-ending-balance pseudo-table is opt-in via
                    --daily-balance, off by default — the skip-it normalize fix is still a todo.)

Only needs reportlab (already a backend dep). Run from `code/backend`:
  uv run python tools/make_demo_statements.py                 # 3 months each -> tools/demo-statements/
  uv run python tools/make_demo_statements.py --months 1      # quick (1 month each)
  uv run python tools/make_demo_statements.py --out <dir> --daily-balance
"""
from __future__ import annotations

import argparse
import json
import os
from dataclasses import dataclass, field

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas as pdfcanvas
from reportlab.platypus import (
    Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

HERE = os.path.dirname(os.path.abspath(__file__))
MONTHS = ["", "January", "February", "March", "April", "May", "June",
          "July", "August", "September", "October", "November", "December"]
DAYS_IN = {1: 31, 2: 28, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31}


def money(x: float) -> str:
    """Accounting-style with commas + parens for negatives — exactly the cadence the parser keys on."""
    if x < 0:
        return f"(${abs(x):,.2f})"
    return f"${x:,.2f}"


def plain(x: float) -> str:
    return f"{x:,.2f}"


@dataclass
class Txn:
    day: int
    desc: str
    amount: float       # signed: + credit, - debit
    balance: float      # running balance AFTER this txn
    memo2: str = ""     # optional 2nd memo line (multi-line rows)


@dataclass
class Statement:
    merchant: str
    address: str
    bank: str
    account: str
    routing: str
    year: int
    month: int
    opening: float
    txns: list[Txn] = field(default_factory=list)

    @property
    def closing(self) -> float:
        return self.txns[-1].balance if self.txns else self.opening

    @property
    def period(self) -> str:
        last = DAYS_IN[self.month]
        return f"{self.month:02d}/01/{self.year} - {self.month:02d}/{last:02d}/{self.year}"

    @property
    def total_credits(self) -> float:
        return round(sum(t.amount for t in self.txns if t.amount > 0), 2)

    @property
    def total_debits(self) -> float:
        return round(sum(-t.amount for t in self.txns if t.amount < 0), 2)

    @property
    def nsf_count(self) -> int:
        return sum(1 for t in self.txns if "NSF" in t.desc.upper() or "OVERDRAFT" in t.desc.upper())

    @property
    def negative_days(self) -> int:
        return sum(1 for t in self.txns if t.balance < 0)


# ── transaction generation (deterministic per merchant+month; always reconciles) ──────────────

def _profile_txns(profile: str, month: int, opening: float) -> list[Txn]:
    """Build a month of realistic, reconciling activity. `profile` tunes revenue + risk.

    Deterministic (seeded by month) so re-runs are byte-stable. Revenue = recurring card
    settlements + ACH credits; debits = payroll/rent/utilities/vendors/cards. Every profile
    stays cash-flow POSITIVE all month (a real account that ran negative for weeks would be
    closed) — risk is expressed as LOW revenue + LOW average balance + NSF fees, not an
    underwater balance. NSF fees are injected at the lowest-balance points (always leaving the
    balance positive).
    """
    import random
    rng = random.Random(month * 7919 + {"strong": 11, "moderate": 23, "risky": 37}[profile])
    last = DAYS_IN[month]

    if profile == "strong":
        card_lo, card_hi, card_days = 600.0, 1300.0, range(1, last + 1, 1)   # near-daily settlements
        ach_n, ach_lo, ach_hi = 4, 3000.0, 5000.0
        rent, pay_lo, pay_hi = (3200, 4200), 2800.0, 4500.0
        vendor_n, vendor_lo, vendor_hi, nsf_n = 2, 400.0, 1500.0, 0
    elif profile == "moderate":
        card_lo, card_hi, card_days = 600.0, 1700.0, range(2, last + 1, 2)
        ach_n, ach_lo, ach_hi = 3, 1200.0, 3200.0
        rent, pay_lo, pay_hi = (2600, 3400), 2200.0, 3200.0
        vendor_n, vendor_lo, vendor_hi, nsf_n = 3, 400.0, 1600.0, 1
    else:  # risky — low revenue, low balance, several NSFs, but stays positive
        card_lo, card_hi, card_days = 300.0, 950.0, range(2, last + 1, 2)
        ach_n, ach_lo, ach_hi = 2, 700.0, 1500.0
        rent, pay_lo, pay_hi = (1800, 2300), 1400.0, 1900.0
        vendor_n, vendor_lo, vendor_hi, nsf_n = 2, 300.0, 800.0, 4

    events: list[tuple[int, str, float, str]] = []  # (day, desc, amount, memo2)
    for d in card_days:
        events.append((d, "CARD SETTLEMENT BATCH DEPOSIT", round(rng.uniform(card_lo, card_hi), 2),
                       f"BATCH {rng.randint(100000, 999999)}"))
    for _ in range(ach_n):
        events.append((rng.randint(1, last), "ACH CREDIT CUSTOMER PAYMENT", round(rng.uniform(ach_lo, ach_hi), 2),
                       f"INV {rng.randint(4000, 4999)} REMITTANCE"))
    # Recurring debits, spread so revenue stays ahead of them.
    events.append((rng.randint(2, 4), "ACH DEBIT COMMERCIAL RENT", -round(rng.uniform(*rent), 2), "PROPERTY MGMT LLC"))
    for d in (12, 26):  # payroll later in the month, after deposits accrue
        events.append((d, "PAYROLL ADP WAGE PMT", -round(rng.uniform(pay_lo, pay_hi), 2), f"RUN {rng.randint(10, 99)}"))
    events.append((rng.randint(8, 14), "ACH DEBIT UTILITIES", -round(rng.uniform(220, 700), 2), ""))
    events.append((rng.randint(10, 18), "ACH DEBIT INSURANCE PREMIUM", -round(rng.uniform(280, 650), 2), ""))
    for _ in range(vendor_n):
        events.append((rng.randint(6, last), "ACH DEBIT VENDOR SUPPLY", -round(rng.uniform(vendor_lo, vendor_hi), 2),
                       f"PO {rng.randint(70000, 79999)}"))
    for _ in range(rng.randint(2, 4)):
        events.append((rng.randint(1, last), f"CARD PURCHASE {rng.randint(1000, 9999)}",
                       -round(rng.uniform(60, 450), 2), ""))

    events.sort(key=lambda e: e[0])
    rows = [Txn(day=d, desc=desc, amount=amt, balance=0.0, memo2=memo2) for (d, desc, amt, memo2) in events]

    def rewalk():
        bal = opening
        for t in rows:
            bal = round(bal + t.amount, 2)
            t.balance = bal

    rewalk()
    # Inject NSF fees at the lowest-balance debit rows (a real risky-merchant pattern); each fee
    # is small enough to keep the balance positive at that point.
    if nsf_n:
        debit_rows = sorted((t for t in rows if t.amount < 0), key=lambda t: t.balance)
        for t in debit_rows[:nsf_n]:
            fee = -round(rng.uniform(29, 39), 2)
            if t.balance + fee > 25:  # never push negative
                idx = rows.index(t)
                rows.insert(idx + 1, Txn(day=t.day, desc="NSF FEE - RETURNED ITEM", amount=fee, balance=0.0))
        rewalk()
    return rows


def build_statement(merchant: dict, month: int, opening: float) -> Statement:
    st = Statement(
        merchant=merchant["name"], address=merchant["address"], bank=merchant["bank"],
        account=merchant["account"], routing=merchant["routing"],
        year=merchant["year"], month=month, opening=opening,
    )
    st.txns = _profile_txns(merchant["profile"], month, opening)
    return st


# ── renderers ─────────────────────────────────────────────────────────────────────────────────

def _header_lines(st: Statement) -> list[str]:
    return [
        f"{st.bank}",
        f"Business Checking Statement  —  SYNTHETIC TEST DATA (not a real account)",
        f"{st.merchant}",
        f"{st.address}",
        f"Account {st.account}   Routing {st.routing}",
        f"Statement Period: {st.period}",
    ]


def render_simple(st: Statement, path: str) -> None:
    """Tier 1: clean single bordered table. The easy, parser-friendly base case."""
    doc = SimpleDocTemplate(path, pagesize=LETTER, title=f"{st.merchant} {MONTHS[st.month]} {st.year}",
                            topMargin=0.6 * inch, bottomMargin=0.6 * inch)
    styles = getSampleStyleSheet()
    small = ParagraphStyle("small", parent=styles["BodyText"], fontSize=9, leading=12)
    story = [Paragraph(_header_lines(st)[0], styles["Title"])]
    for line in _header_lines(st)[1:]:
        story.append(Paragraph(line, small))
    story.append(Paragraph(f"Beginning Balance: {money(st.opening)}    Ending Balance: {money(st.closing)}", small))
    story.append(Spacer(1, 0.18 * inch))

    rows = [["Date", "Description", "Amount", "Balance"]]
    for t in st.txns:
        rows.append([f"{st.month:02d}/{t.day:02d}/{st.year}", t.desc, money(t.amount), plain(t.balance)])
    table = Table(rows, repeatRows=1, hAlign="LEFT",
                  colWidths=[0.95 * inch, 3.5 * inch, 1.15 * inch, 1.15 * inch])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f3a5f")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9aa6b2")),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#eef2f6")]),
    ]))
    story.append(table)
    doc.build(story)


def render_medium(st: Statement, path: str) -> None:
    """Tier 2: separate Deposits/Withdrawals/Balance columns + a Summary box + multi-line memos."""
    doc = SimpleDocTemplate(path, pagesize=LETTER, title=f"{st.merchant} {MONTHS[st.month]} {st.year}",
                            topMargin=0.55 * inch, bottomMargin=0.55 * inch)
    styles = getSampleStyleSheet()
    small = ParagraphStyle("small", parent=styles["BodyText"], fontSize=9, leading=12)
    memo = ParagraphStyle("memo", parent=styles["BodyText"], fontSize=8, leading=10)
    story = [Paragraph(_header_lines(st)[0], styles["Title"])]
    for line in _header_lines(st)[1:]:
        story.append(Paragraph(line, small))
    story.append(Spacer(1, 0.12 * inch))

    # Summary box
    summ = [
        ["Beginning Balance", money(st.opening)],
        ["Total Deposits & Credits", money(st.total_credits)],
        ["Total Withdrawals & Debits", money(-st.total_debits)],
        ["Ending Balance", money(st.closing)],
        ["Deposits Count", str(sum(1 for t in st.txns if t.amount > 0))],
    ]
    sbox = Table(summ, hAlign="LEFT", colWidths=[2.6 * inch, 1.6 * inch])
    sbox.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#1f3a5f")),
        ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#c2ccd6")),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#eef2f6")),
    ]))
    story.append(sbox)
    story.append(Spacer(1, 0.16 * inch))
    story.append(Paragraph("Transaction Detail", small))

    rows = [["Date", "Description", "Deposits", "Withdrawals", "Balance"]]
    for t in st.txns:
        desc = Paragraph(t.desc + (f"<br/><font size=7 color='#667'>{t.memo2}</font>" if t.memo2 else ""), memo)
        dep = money(t.amount) if t.amount > 0 else ""
        wd = money(-t.amount) if t.amount < 0 else ""
        rows.append([f"{st.month:02d}/{t.day:02d}", desc, dep, wd, plain(t.balance)])
    table = Table(rows, repeatRows=1, hAlign="LEFT",
                  colWidths=[0.7 * inch, 3.0 * inch, 1.05 * inch, 1.15 * inch, 1.1 * inch])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2c3e50")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor("#2c3e50")),
        ("LINEBELOW", (0, 1), (-1, -1), 0.25, colors.HexColor("#d7dde3")),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(table)
    doc.build(story)


def render_complex(st: Statement, path: str, daily_balance: bool = False) -> None:
    """Tier 3: BORDERLESS canvas layout — column x-positions only, no gridlines, variable row
    heights (multi-line memos with embedded dates). Exercises geometry-based reconstruction."""
    c = pdfcanvas.Canvas(path, pagesize=LETTER)
    W, H = LETTER
    lm, rm = 0.6 * inch, 0.6 * inch
    x_date, x_desc, x_amt, x_bal = lm, lm + 0.95 * inch, W - rm - 2.1 * inch, W - rm
    y = H - 0.7 * inch

    def newpage():
        nonlocal y
        c.showPage()
        y = H - 0.7 * inch

    def need(h):
        nonlocal y
        if y - h < 0.7 * inch:
            newpage()

    # header (no boxes)
    c.setFont("Helvetica-Bold", 15); c.drawString(lm, y, st.bank); y -= 18
    c.setFont("Helvetica", 9)
    for line in _header_lines(st)[1:]:
        c.drawString(lm, y, line); y -= 12
    y -= 4
    c.drawString(lm, y, f"Beginning Balance {money(st.opening)}        Ending Balance {money(st.closing)}"); y -= 16

    # column headers (just text, right-aligned amounts; NO grid)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(x_date, y, "DATE"); c.drawString(x_desc, y, "DESCRIPTION")
    c.drawRightString(x_amt, y, "AMOUNT"); c.drawRightString(x_bal, y, "BALANCE")
    y -= 4
    c.setLineWidth(0.4); c.line(lm, y, W - rm, y); y -= 12  # single rule under headers only

    c.setFont("Helvetica", 8.5)
    for t in st.txns:
        # variable row height: 1 line, or 2 when there's a memo with an embedded date
        embedded = f"{t.memo2}  DTD {st.month:02d}/{max(1, t.day - 1):02d}" if t.memo2 else ""
        rh = 22 if embedded else 13
        need(rh)
        c.drawString(x_date, y, f"{st.month:02d}/{t.day:02d}/{st.year}")
        c.drawString(x_desc, y, t.desc)
        c.drawRightString(x_amt, y, money(t.amount))
        c.drawRightString(x_bal, y, plain(t.balance))
        if embedded:
            y -= 10
            c.setFont("Helvetica-Oblique", 7.5); c.setFillColor(colors.HexColor("#5a6672"))
            c.drawString(x_desc, y, embedded)
            c.setFont("Helvetica", 8.5); c.setFillColor(colors.black)
        y -= 13

    if daily_balance:
        # A "Daily Ending Balance" PSEUDO-TABLE (date -> balance, NO amount column). The normalizer
        # must SKIP this (it is not a transaction table). Off by default until that fix lands.
        need(40); y -= 8
        c.setFont("Helvetica-Bold", 9); c.drawString(lm, y, "DAILY ENDING BALANCE"); y -= 14
        c.setFont("Helvetica", 8)
        seen = {}
        for t in st.txns:
            seen[t.day] = t.balance
        cols = list(seen.items())
        for i in range(0, len(cols), 3):
            need(12)
            chunk = cols[i:i + 3]
            xx = lm
            for (d, b) in chunk:
                c.drawString(xx, y, f"{st.month:02d}/{d:02d}  {plain(b)}")
                xx += 2.3 * inch
            y -= 12

    c.showPage(); c.save()


# ── orchestration ───────────────────────────────────────────────────────────────────────────

MERCHANTS = [
    {
        "key": "summit-ridge-cafe", "tier": "1-simple", "profile": "strong",
        "name": "Summit Ridge Cafe LLC", "address": "418 Lakeview Ave, Burlington, VT 05401",
        "bank": "Green Mountain Commercial Bank", "account": "****4471", "routing": "211370XXX",
        "year": 2025, "start_month": 1, "opening": 38500.00, "render": "simple",
    },
    {
        "key": "harbor-point-auto", "tier": "2-medium", "profile": "moderate",
        "name": "Harbor Point Auto Care Inc", "address": "27 Dockside Rd, New Bedford, MA 02740",
        "bank": "Bay State Merchants Bank", "account": "****8852", "routing": "011302XXX",
        "year": 2025, "start_month": 4, "opening": 16200.00, "render": "medium",
    },
    {
        "key": "crosstown-logistics", "tier": "3-complex", "profile": "risky",
        "name": "Crosstown Logistics Co", "address": "1900 Industrial Pkwy, Toledo, OH 43605",
        "bank": "Maumee Valley Bank & Trust", "account": "****6043", "routing": "041215XXX",
        "year": 2025, "start_month": 7, "opening": 9400.00, "render": "complex",
    },
]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--months", type=int, default=3, help="consecutive months per merchant (default 3)")
    ap.add_argument("--out", default=os.path.join(HERE, "demo-statements"), help="output dir")
    ap.add_argument("--daily-balance", action="store_true",
                    help="include the Daily-Ending-Balance pseudo-table in the complex tier")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    manifest = []
    print(f"Generating demo statements into {args.out} ({args.months} month(s) each)")
    for m in MERCHANTS:
        opening = m["opening"]
        for i in range(args.months):
            month = m["start_month"] + i
            st = build_statement(m, month, opening)
            fname = f"{m['key']}_{st.year}-{month:02d}.pdf"
            path = os.path.join(args.out, fname)
            if m["render"] == "simple":
                render_simple(st, path)
            elif m["render"] == "medium":
                render_medium(st, path)
            else:
                render_complex(st, path, daily_balance=args.daily_balance)
            manifest.append({
                "file": fname, "tier": m["tier"], "merchant": m["name"], "bank": m["bank"],
                "period": st.period, "opening": st.opening, "closing": st.closing,
                "total_credits": st.total_credits, "total_debits": st.total_debits,
                "txn_count": len(st.txns), "nsf_count": st.nsf_count,
                "negative_days": st.negative_days,
            })
            print(f"  [{m['tier']}] {fname}  txns={len(st.txns)} credits={money(st.total_credits)} "
                  f"nsf={st.nsf_count} neg_days={st.negative_days}")
            opening = st.closing  # carry the ending balance into the next month (continuity)

    with open(os.path.join(args.out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Done — {len(manifest)} statements + manifest.json. ALL SYNTHETIC.")


if __name__ == "__main__":
    main()
