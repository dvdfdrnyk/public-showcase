#!/usr/bin/env python3
"""Generate SYNTHETIC born-digital MCA merchant-application PDFs for the application parser.

Companion to ``make_demo_statements.py``. Where that generates bank STATEMENTS, this generates
signed merchant APPLICATIONS (``DealFile.fileType = 'application'``) — the one-page owner + business
+ request form the application parser extracts. Upload these into the app (New Deal -> upload
application) to exercise the full additive application path on NON-PII data.

SR-11 / D-23 / CISO 3.2: EVERYTHING here is fake. Owner SSNs use the **900-xx-xxxx range that the
SSA never issues** (provably synthetic); dates of birth, home addresses, EINs, revenue figures, and
emails are fabricated. NEVER point this at, or co-locate it with, a real application.

The three applicants MIRROR the three statement merchants (same legal names / states / banks), so a
single demo deal can carry BOTH an application and its statements.

LAYOUT — modeled on a typical MCA "Business Funding Application" (the labels follow a real
form's static copy, incl. its quirks: "Infomation", "Loan\\Advance",
"E-mail Addresss"): an outer page frame, a bordered "Company Information" grid (two-column cells +
checkbox fields), two SIDE-BY-SIDE "Business Owner Infomation(1)/(2)" blocks (same labels in each
column, split by x), and an "AUTHORIZATIONS" footer. Because the synthetic form is label-identical to
the real form, the parser's variant doubles as the real-form variant.

Only needs reportlab (already a backend dep). Run from ``code/backend``:
  uv run python tools/make_demo_applications.py                 # -> tools/demo-applications/
  uv run python tools/make_demo_applications.py --out tools/demo-statements --manifest applications-manifest.json
"""
from __future__ import annotations

import argparse
import json
import os
from dataclasses import dataclass, field

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas as pdfcanvas

HERE = os.path.dirname(os.path.abspath(__file__))

BLACK = colors.black
LABEL_FONT = "Times-Roman"
TITLE_FONT = "Times-Bold"
VALUE_FONT = "Helvetica"


@dataclass
class Owner:
    first_name: str
    last_name: str
    ownership_pct: str   # e.g. "100%"
    home_street: str
    home_city: str
    home_state: str
    home_zip: str
    phone: str
    credit_score: str
    ssn: str             # SYNTHETIC — 900-xx-xxxx (never issued by the SSA)
    dob: str             # MM/DD/YYYY
    email: str


@dataclass
class Application:
    key: str
    legal_name: str
    website: str
    industry: str
    incorporation_state: str
    tax_id: str
    legal_entity: str        # "LLC" | "Corp" | "Sole Prop"
    business_address: str
    city: str
    state: str
    zip: str
    start_date: str          # MM/DD/YYYY
    biz_phone: str
    avg_monthly_revenue: str  # no leading $ (label carries it)
    cc_processing: str
    requested_amount: str    # no leading $ (label carries it)
    use_of_funds: str
    has_existing_advance: str  # "Yes" | "No"
    existing_balance: str
    rent_or_own: str         # "Rent" | "Own"
    monthly_rent: str
    landlord_name: str
    landlord_phone: str
    bank_name: str
    app_date: str
    owners: list[Owner] = field(default_factory=list)


# Three applicants mirroring the statement merchants (same legal name / state / bank). All SYNTHETIC.
APPLICATIONS = [
    Application(
        key="summit-ridge-cafe",
        legal_name="Summit Ridge Cafe LLC", website="www.summitridgecafe.example",
        industry="Restaurant / Cafe", incorporation_state="VT", tax_id="84-2210037",
        legal_entity="LLC", business_address="418 Lakeview Ave", city="Burlington", state="VT",
        zip="05401", start_date="03/14/2019", biz_phone="(802) 555-0142",
        avg_monthly_revenue="45,000", cc_processing="28,000", requested_amount="75,000.00",
        use_of_funds="Equipment and working capital", has_existing_advance="No",
        existing_balance="", rent_or_own="Rent", monthly_rent="3,800",
        landlord_name="Lakeview Property Mgmt", landlord_phone="(802) 555-0199",
        bank_name="Green Mountain Commercial Bank", app_date="06/20/2025",
        owners=[
            Owner("Dana", "Whitfield", "100%", "55 Maple Crest Rd", "Burlington", "VT", "05408",
                  "(802) 555-0143", "720", "900-12-4471", "06/22/1984",
                  "dana@summitridgecafe.example"),
        ],
    ),
    Application(
        key="harbor-point-auto",
        legal_name="Harbor Point Auto Care Inc", website="www.harborpointauto.example",
        industry="Automotive Repair", incorporation_state="MA", tax_id="22-8845109",
        legal_entity="Corp", business_address="27 Dockside Rd", city="New Bedford", state="MA",
        zip="02740", start_date="09/02/2016", biz_phone="(508) 555-0188",
        avg_monthly_revenue="23,000", cc_processing="15,000", requested_amount="120,000.00",
        use_of_funds="Inventory and shop expansion", has_existing_advance="Yes",
        existing_balance="18,000", rent_or_own="Own", monthly_rent="2,900",
        landlord_name="", landlord_phone="",
        bank_name="Bay State Merchants Bank", app_date="07/05/2025",
        owners=[
            Owner("Marcus", "Delgado", "60%", "210 Coveside Ln", "Dartmouth", "MA", "02747",
                  "(508) 555-0189", "688", "900-44-8852", "11/03/1979",
                  "marcus@harborpointauto.example"),
            Owner("Renee", "Okafor", "40%", "18 Harborview Ter", "New Bedford", "MA", "02740",
                  "(508) 555-0190", "705", "900-77-3310", "02/17/1986",
                  "renee@harborpointauto.example"),
        ],
    ),
    Application(
        key="crosstown-logistics",
        legal_name="Crosstown Logistics Co", website="www.crosstownlogistics.example",
        industry="Freight Trucking", incorporation_state="OH", tax_id="34-6041215",
        legal_entity="Corp", business_address="1900 Industrial Pkwy", city="Toledo", state="OH",
        zip="43605", start_date="07/30/2014", biz_phone="(419) 555-0173",
        avg_monthly_revenue="12,500", cc_processing="6,500", requested_amount="200,000.00",
        use_of_funds="Fleet maintenance and fuel", has_existing_advance="Yes",
        existing_balance="42,000", rent_or_own="Rent", monthly_rent="4,500",
        landlord_name="Maumee Industrial Trust", landlord_phone="(419) 555-0150",
        bank_name="Maumee Valley Bank & Trust", app_date="08/12/2025",
        owners=[
            Owner("Victor", "Brennan", "100%", "742 Anthony Wayne Trl", "Toledo", "OH", "43614",
                  "(419) 555-0174", "640", "900-60-6043", "08/09/1971",
                  "victor@crosstownlogistics.example"),
        ],
    ),
]


# ── geometry + drawing primitives ──────────────────────────────────────────────────────────────

W, H = LETTER                       # 612 x 792
FM = 18                             # outer-frame margin
TL, TR = 48, 564                    # table left / right
MX = (TL + TR) / 2                  # column midpoint (owner-1 | owner-2 split)
RH = 21                             # standard row height


def _cell(c, x, ytop, w, h) -> None:
    c.setStrokeColor(BLACK)
    c.setLineWidth(0.7)
    c.rect(x, ytop - h, w, h, stroke=1, fill=0)


def _label(c, x, ytop, text, *, h=RH, size=9.5) -> float:
    """Draw a field label inside a cell; return the x just past the label text."""
    c.setFont(LABEL_FONT, size)
    c.setFillColor(BLACK)
    c.drawString(x + 4, ytop - h + (h - size) / 2 + 1, text)
    return x + 4 + c.stringWidth(text, LABEL_FONT, size)


def _vbox(c, x0, ytop, x1, value, *, h=RH, inset=3) -> None:
    """An input box from x0..x1 within a row of height h, with the value text inside."""
    c.setStrokeColor(BLACK)
    c.setLineWidth(0.6)
    c.rect(x0, ytop - h + inset, max(8, x1 - x0), h - 2 * inset, stroke=1, fill=0)
    if value:
        c.setFont(VALUE_FONT, 9)
        c.setFillColor(BLACK)
        c.drawString(x0 + 3, ytop - h + (h - 9) / 2 + 1.5, value)


def _checkbox(c, x, ytop, *, h=RH, sz=9, checked=False) -> float:
    """A small square checkbox; an 'X' (drawn as TEXT so the parser can read it) marks the choice."""
    cy = ytop - h + (h - sz) / 2
    c.setStrokeColor(BLACK)
    c.setLineWidth(0.6)
    c.rect(x, cy, sz, sz, stroke=1, fill=0)
    if checked:
        c.setFont("Helvetica-Bold", 9)
        c.setFillColor(BLACK)
        c.drawString(x + 1.6, cy + 1.2, "X")
    return x + sz


def _title(c, x, y, text, *, size=16) -> None:
    c.setFont(TITLE_FONT, size)
    c.setFillColor(BLACK)
    c.drawString(x, y, text)


# ── the form ─────────────────────────────────────────────────────────────────────────────────


def render_application(app: Application, path: str) -> None:
    """Render one synthetic application as a faithful replica of the real MCA funding-application form."""
    c = pdfcanvas.Canvas(path, pagesize=LETTER, pageCompression=0)

    o1 = app.owners[0] if app.owners else None
    o2 = app.owners[1] if len(app.owners) > 1 else None

    # ───────── Company Information ─────────
    # (No outer page frame — the real form has none; only the section tables are bordered.)
    y = H - 52
    _title(c, TL, y, "Company Information")
    y -= 20

    # Full-width: Legal Company Name
    _cell(c, TL, y, TR - TL, RH)
    ex = _label(c, TL, y, "Legal Company Name:")
    _vbox(c, ex + 4, y, TR - 4, app.legal_name)
    y -= RH

    def two_col(left_draw, right_draw) -> None:
        nonlocal y
        _cell(c, TL, y, MX - TL, RH)
        _cell(c, MX, y, TR - MX, RH)
        left_draw()
        right_draw()
        y -= RH

    # Website | Industry
    two_col(
        lambda: _vbox(c, _label(c, TL, y, "Website:") + 4, y, MX - 4, app.website),
        lambda: _vbox(c, _label(c, MX, y, "Industry:") + 4, y, TR - 4, app.industry),
    )

    # Incorporation State + Tax ID  |  Legal Entity (checkboxes)
    def left_inc():
        ex = _label(c, TL, y, "Incorporation State:")
        _vbox(c, ex + 3, y, ex + 33, app.incorporation_state)
        ex2 = _label(c, ex + 40, y, "Tax ID:")
        _vbox(c, ex2 + 4, y, MX - 4, app.tax_id)

    def right_entity():
        ex = _label(c, MX, y, "Legal Entity:")
        x = ex + 6
        for opt in ("LLC", "Corp", "Sole Prop."):
            x = _checkbox(c, x, y, checked=app.legal_entity == opt.rstrip("."))
            ex = _label(c, x, y, " " + opt)
            x = ex + 8

    two_col(left_inc, right_entity)

    # Business Address | City/State/Zip
    def right_csz():
        ex = _label(c, MX, y, "City:")
        _vbox(c, ex + 3, y, ex + 70, app.city)
        ex2 = _label(c, ex + 74, y, "State:")
        _vbox(c, ex2 + 3, y, ex2 + 28, app.state)
        ex3 = _label(c, ex2 + 32, y, "Zip:")
        _vbox(c, ex3 + 3, y, TR - 4, app.zip)

    two_col(
        lambda: _vbox(c, _label(c, TL, y, "Business Address:") + 4, y, MX - 4, app.business_address),
        right_csz,
    )

    # Business Start Date | Business Telephone#
    two_col(
        lambda: _vbox(c, _label(c, TL, y, "Business Start Date:") + 4, y, MX - 4, app.start_date),
        lambda: _vbox(c, _label(c, MX, y, "Business Telephone#:") + 4, y, TR - 4, app.biz_phone),
    )

    # Average Monthly Revenue:$ | Monthly Credit Card Processing:$
    two_col(
        lambda: _vbox(c, _label(c, TL, y, "Average Monthly Revenue:$") + 4, y, MX - 4, app.avg_monthly_revenue),
        lambda: _vbox(c, _label(c, MX, y, "Monthly Credit Card Processing:$") + 4, y, TR - 4, app.cc_processing),
    )

    # Requested Financing Amount:$ | Use of Funds
    two_col(
        lambda: _vbox(c, _label(c, TL, y, "Requested Financing Amount:$") + 4, y, MX - 4, app.requested_amount),
        lambda: _vbox(c, _label(c, MX, y, "Use of Funds:") + 4, y, TR - 4, app.use_of_funds),
    )

    # Existing Business Loan\Advance? Yes/No | If yes, list the loan balance:$
    def left_existing():
        ex = _label(c, TL, y, "Existing Business Loan\\Advance?")
        x = _checkbox(c, ex + 6, y, checked=app.has_existing_advance == "Yes")
        ex = _label(c, x, y, " Yes")
        x = _checkbox(c, ex + 8, y, checked=app.has_existing_advance == "No")
        _label(c, x, y, " No")

    two_col(
        left_existing,
        lambda: _vbox(c, _label(c, MX, y, "If yes, list the loan balance:$") + 4, y, TR - 4, app.existing_balance),
    )

    # do you owner rent location? Rent/Own | Monthly Rent/Mortgage:$
    def left_rentown():
        ex = _label(c, TL, y, "do you owner rent location?")
        x = _checkbox(c, ex + 6, y, checked=app.rent_or_own == "Rent")
        ex = _label(c, x, y, " Rent")
        x = _checkbox(c, ex + 8, y, checked=app.rent_or_own == "Own")
        _label(c, x, y, " Own")

    two_col(
        left_rentown,
        lambda: _vbox(c, _label(c, MX, y, "Monthly Rent/Mortgage:$") + 4, y, TR - 4, app.monthly_rent),
    )

    # Landlord/Bank Name | Landlord Phone#
    two_col(
        lambda: _vbox(c, _label(c, TL, y, "Landlord/Bank Name:") + 4, y, MX - 4, app.landlord_name),
        lambda: _vbox(c, _label(c, MX, y, "Landlord Phone#:") + 4, y, TR - 4, app.landlord_phone),
    )

    # ───────── Business Owner Information (two side-by-side blocks) ─────────
    y -= 30  # clear gap below the company table so the titles do not touch it
    _title(c, TL, y, "Business Owner Infomation(1)")
    _title(c, MX, y, "Business Owner Infomation(2)")
    y -= 20

    def owner_row(label, get, *, h=RH, second_label=None):
        """One mirrored owner row: left block (owner1) | right block (owner2)."""
        nonlocal y
        _cell(c, TL, y, MX - TL, h)
        _cell(c, MX, y, TR - MX, h)
        lx = _label(c, TL, y, label, h=h)
        _vbox(c, lx + 4, y, MX - 4, get(o1) if o1 else "", h=h)
        rlabel = second_label or label
        rx = _label(c, MX, y, rlabel, h=h)
        _vbox(c, rx + 4, y, TR - 4, get(o2) if o2 else "", h=h)
        y -= h

    owner_row("Full Name:", lambda o: f"{o.first_name} {o.last_name}")
    owner_row("% Ownership:", lambda o: o.ownership_pct)
    owner_row("Home Address:", lambda o: o.home_street)

    # City/State/Zip (mirrored)
    def csz_block(x_left, x_right, o):
        ex = _label(c, x_left, y, "City:")
        _vbox(c, ex + 3, y, ex + 62, o.home_city if o else "")
        ex2 = _label(c, ex + 66, y, "State:")
        _vbox(c, ex2 + 3, y, ex2 + 26, o.home_state if o else "")
        ex3 = _label(c, ex2 + 30, y, "Zip:")
        _vbox(c, ex3 + 3, y, x_right - 4, o.home_zip if o else "")

    _cell(c, TL, y, MX - TL, RH)
    _cell(c, MX, y, TR - MX, RH)
    csz_block(TL, MX, o1)
    csz_block(MX, TR, o2)
    y -= RH

    # Phones (tall cell) — owner1 "Phones:", owner2 "Phone:"
    owner_row("Phones:", lambda o: o.phone, h=int(RH * 2.4), second_label="Phone:")

    owner_row("Credit Score(Estimate):", lambda o: o.credit_score)
    owner_row("Social Security NO:", lambda o: o.ssn)
    owner_row("Date of Birth:", lambda o: o.dob)
    # E-mails (tall) — owner1 "E-mails:", owner2 "E-mail Addresss:"
    owner_row("E-mails:", lambda o: o.email, h=int(RH * 2), second_label="E-mail Addresss:")

    # ───────── Authorizations ─────────
    y -= 26
    _title(c, TL, y, "AUTHORIZATIONS", size=12)
    y -= 20

    def auth_block(x, o):
        yy = y
        c.setFont(LABEL_FONT, 10)
        c.setFillColor(BLACK)
        c.drawString(x, yy, "Signature: X")
        yy -= 22
        ex = _label(c, x - 4, yy + RH - 14, "Name Printed:", h=RH)
        _vbox(c, ex + 4, yy + RH - 14, x + 250, f"{o.first_name} {o.last_name}" if o else "", h=RH)
        yy -= 22
        ex = _label(c, x - 4, yy + RH - 14, "Date:", h=RH)
        _vbox(c, ex + 4, yy + RH - 14, x + 120, app.app_date if o else "", h=RH)

    auth_block(TL + 4, o1)
    auth_block(MX + 4, o2)

    c.showPage()
    c.save()


# ── orchestration ───────────────────────────────────────────────────────────────────────────


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", default=os.path.join(HERE, "demo-applications"), help="output dir")
    # Manifest filename — overridable so the apps can be co-located with the STATEMENTS in
    # tools/demo-statements/ (which already has its own manifest.json) without clobbering it:
    #   --out tools/demo-statements --manifest applications-manifest.json
    ap.add_argument("--manifest", default="manifest.json", help="manifest filename written into --out")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    manifest = []
    print(f"Generating demo applications into {args.out}")
    for app in APPLICATIONS:
        fname = f"{app.key}_application.pdf"
        path = os.path.join(args.out, fname)
        render_application(app, path)
        manifest.append({
            "file": fname,
            "legal_name": app.legal_name,
            "tax_id": app.tax_id,
            "state": app.incorporation_state,
            "bank": app.bank_name,
            "requested_amount": app.requested_amount,
            "owner_count": len(app.owners),
            "owners": [
                {"name": f"{o.first_name} {o.last_name}", "ownership_pct": o.ownership_pct}
                for o in app.owners
            ],
        })
        print(f"  {fname}  owners={len(app.owners)}  tax_id={app.tax_id}  request=${app.requested_amount}")

    with open(os.path.join(args.out, args.manifest), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Done — {len(manifest)} applications + {args.manifest}. ALL SYNTHETIC (900-xx SSNs).")


if __name__ == "__main__":
    main()
