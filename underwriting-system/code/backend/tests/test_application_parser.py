"""Tests for the merchant-application parser (app.parsing.application).

Renders the SYNTHETIC demo applications (tools/make_demo_applications.render_application — a faithful
replica of the production MCA funding form) into a tmp dir and exercises the full section-aware,
label-anchored extraction on NON-PII data (D-23): variant detection, the two-column Company grid, the
checkbox entity field, the SIDE-BY-SIDE owner blocks (single + dual owner, split by x), value
coercion, and — critically — the at-rest PII boundary (sensitive owner fields are extracted in memory
but excluded from the persisted record_details). Plus the two structured failure routes (no text layer
/ no matching variant -> ApplicationParseError -> Needs Attention).
"""

from __future__ import annotations

import json
from decimal import Decimal

import pytest
from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas as pdfcanvas

from app.parsing.application import (
    ApplicationParseError,
    detect_variant,
    normalize_application,
    parse_application,
)
from app.parsing.normalize import _collect_pdfplumber_tokens, _group_into_rows
from tools.make_demo_applications import APPLICATIONS, render_application


def _render(app_key: str, tmp_path) -> str:
    app = next(a for a in APPLICATIONS if a.key == app_key)
    path = str(tmp_path / f"{app_key}.pdf")
    render_application(app, path)
    return path


@pytest.fixture
def summit(tmp_path) -> str:
    return _render("summit-ridge-cafe", tmp_path)


@pytest.fixture
def harbor(tmp_path) -> str:
    return _render("harbor-point-auto", tmp_path)


# --- happy path: company information + request fields -----------------------------------------


def test_company_fields_extracted(summit):
    app = parse_application(summit)
    assert app.metadata.variant_id == "standard-v1"
    b = app.business
    assert b.legal_name == "Summit Ridge Cafe LLC"  # the "LLC" suffix must survive (no stop-label clip)
    assert b.entity_type == "LLC"  # read from the checkbox group ("X")
    assert b.ein == "84-2210037"
    assert b.industry_name == "Restaurant / Cafe"
    assert b.state == "VT"
    assert b.business_start_date.isoformat() == "2019-03-14"
    assert b.business_address == "418 Lakeview Ave"
    assert b.city == "Burlington"
    assert b.zip == "05401"
    assert b.phone == "(802) 555-0142"


def test_request_fields_extracted(summit):
    app = parse_application(summit)
    assert app.request.requested_amount == Decimal("75000.00")
    assert app.request.use_of_funds == "Equipment and working capital"


def test_entity_checkbox_corp(harbor):
    # Harbor's Legal Entity checkbox is "Corp", stored as the canonical FE/DB enum value "Corp"
    # (ENTITY_TYPE_VALUES) — NOT the "Corporation" display label, which no dropdown option matches.
    assert parse_application(harbor).business.entity_type == "Corp"


# --- owner blocks: single + dual (side-by-side, split by x) -----------------------------------


def test_single_owner(summit):
    app = parse_application(summit)
    assert len(app.owners) == 1
    o = app.owners[0]
    assert (o.first_name, o.last_name) == ("Dana", "Whitfield")
    assert o.ownership_pct == Decimal("100")
    assert o.email == "dana@summitridgecafe.example"
    assert o.phone == "(802) 555-0143"


def test_dual_owner_split_and_contact(harbor):
    app = parse_application(harbor)
    assert len(app.owners) == 2
    names = {(o.first_name, o.last_name) for o in app.owners}
    assert names == {("Marcus", "Delgado"), ("Renee", "Okafor")}
    assert sorted(o.ownership_pct for o in app.owners) == [Decimal("40"), Decimal("60")]
    by_name = {o.first_name: o for o in app.owners}
    assert by_name["Marcus"].email == "marcus@harborpointauto.example"
    assert by_name["Renee"].phone == "(508) 555-0190"
    # the home address is recombined from street + city + state/zip
    assert by_name["Renee"].home_address == "18 Harborview Ter, New Bedford, MA 02740"


# --- sensitive fields: extracted in-memory, excluded at rest ----------------------------------


def test_sensitive_fields_extracted_in_memory(summit):
    o = parse_application(summit).owners[0]
    assert o.ssn == "900-12-4471"
    assert o.date_of_birth.isoformat() == "1984-06-22"
    assert "Maple Crest" in o.home_address


def test_to_record_details_excludes_sensitive(summit):
    app = parse_application(summit)
    rd = app.to_record_details()
    blob = json.dumps(rd)
    assert "900-12-4471" not in blob
    assert "1984" not in blob
    assert "Maple Crest" not in blob
    assert set(rd["owners"][0]) == {"firstName", "lastName", "email", "phone", "ownershipPct"}
    assert rd["business"]["requestedAmount"] == "75000.00"
    assert rd["business"]["businessStartDate"] == "2019-03-14"
    assert rd["business"]["city"] == "Burlington"


def test_sensitive_owners_carries_the_three(harbor):
    sens = parse_application(harbor).sensitive_owners()
    assert len(sens) == 2
    assert all(set(s) == {"ssn", "dateOfBirth", "homeAddress"} for s in sens)
    assert sens[0]["ssn"].startswith("900-")  # synthetic, never-issued range


def test_record_details_matches_api_shape(harbor):
    rd = parse_application(harbor).to_record_details()
    assert len(rd["owners"]) == 2
    assert isinstance(rd["owners"][0]["ownershipPct"], float)
    assert set(rd["business"]) <= {
        "industryName", "businessStartDate", "businessAddress", "secondaryAddress",
        "city", "zip", "requestedAmount", "useOfFunds",
    }


# --- variant detection + structured failures --------------------------------------------------


def test_all_demo_apps_detect_standard_v1(tmp_path):
    for app in APPLICATIONS:
        path = str(tmp_path / f"{app.key}.pdf")
        render_application(app, path)
        variant = detect_variant(_group_into_rows(_collect_pdfplumber_tokens(path)))
        assert variant is not None and variant.variant_id == "standard-v1"


def test_no_text_layer_raises(tmp_path):
    path = str(tmp_path / "blank.pdf")
    c = pdfcanvas.Canvas(path, pagesize=LETTER)
    c.showPage()  # an empty page, no text
    c.save()
    with pytest.raises(ApplicationParseError) as exc:
        parse_application(path)
    assert "text layer" in str(exc.value)


def test_unknown_layout_raises(tmp_path):
    path = str(tmp_path / "unrelated.pdf")
    c = pdfcanvas.Canvas(path, pagesize=LETTER)
    c.drawString(72, 720, "This is an unrelated document with text but no application labels.")
    c.drawString(72, 700, "Lorem ipsum dolor sit amet, consectetur adipiscing elit.")
    c.showPage()
    c.save()
    with pytest.raises(ApplicationParseError) as exc:
        parse_application(path)
    assert "variant" in str(exc.value)


def test_normalize_with_explicit_variant_skips_detection(summit):
    from app.parsing.application import STANDARD_V1

    app = normalize_application(summit, variant=STANDARD_V1)
    assert app.business.legal_name == "Summit Ridge Cafe LLC"


# --- the API image's copy of the parser -------------------------------------------------------

# The installed packages the API image gives the parser (api/Dockerfile, parser stage: pdfplumber and
# Pydantic with their dependencies, by import name). The API runs this module as a subprocess at
# upload, so a new third-party import on its path would break application parsing in the Docker stack.
_API_IMAGE_PACKAGES = {
    "annotated_types", "cffi", "_cffi_backend", "charset_normalizer", "cryptography", "pdfminer",
    "pdfplumber", "PIL", "pycparser", "pydantic", "pydantic_core", "pypdfium2", "pypdfium2_raw",
    "typing_extensions", "typing_inspection",
}

_ONLY_API_IMAGE_PACKAGES = """
import importlib.machinery, json, runpy, sys
allowed = set(json.loads(sys.argv.pop(1)))
class OnlyApiImagePackages:
    def find_spec(self, name, path=None, target=None):
        top = name.partition(".")[0]
        # <hash>__mypyc: the runtime helper of a mypyc-compiled package (charset_normalizer).
        if path is None and top not in allowed and not top.endswith("__mypyc"):
            spec = importlib.machinery.PathFinder.find_spec(top)
            if spec and spec.origin and "site-packages" in spec.origin:
                raise ImportError(f"{top} is not in the API image")
        return None
sys.meta_path.insert(0, OnlyApiImagePackages())
runpy.run_module("app.parsing.application", run_name="__main__", alter_sys=True)
"""


def test_cli_parses_with_only_the_api_image_packages():
    import subprocess
    import sys
    from pathlib import Path

    backend = Path(__file__).resolve().parents[1]
    pdf = backend / "tools" / "demo-applications" / "summit-ridge-cafe_application.pdf"
    out = subprocess.run(
        [sys.executable, "-c", _ONLY_API_IMAGE_PACKAGES, json.dumps(sorted(_API_IMAGE_PACKAGES)), str(pdf)],
        cwd=backend,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert out.returncode == 0, out.stderr[-2000:]
    envelope = json.loads(out.stdout)
    assert envelope["ok"] is True
    assert envelope["application"]["metadata"]["variant_id"] == "standard-v1"
    assert envelope["scalars"]["legalName"] == "Summit Ridge Cafe LLC"
