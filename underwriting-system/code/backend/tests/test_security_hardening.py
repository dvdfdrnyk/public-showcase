"""Security review fixes in the parse worker (no database needed).

  - the parser subprocess and the OCR backend get an environment WITHOUT the database URL or any
    secret-named variable (SR-01: an untrusted PDF must not reach a credential);
  - the input limits run before any text extraction (SR-05): a non-PDF, an oversized file or one
    with too many pages is a structured ParseError (Needs Attention), never a parse;
  - the limits only ever ADD refusals: a missing or unreadable file keeps its existing route.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.parsing import parse as parse_mod
from app.parsing.parse import ParseError, check_pdf_limits, scrubbed_env
from app.parsing.tier0 import classify


def _write_pdf(path: str, pages: int) -> None:
    c = canvas.Canvas(path, pagesize=letter)
    for i in range(pages):
        c.drawString(72, 720, f"Synthetic page {i + 1}")
        c.showPage()
    c.save()


def test_scrubbed_env_drops_the_database_url_and_secrets() -> None:
    env = scrubbed_env(
        {
            "PATH": "/usr/bin",
            "JAVA_HOME": "/opt/java",
            "DOCLING_ARTIFACTS_PATH": "/opt/models",
            "SUS_DATABASE_URL": "postgresql://u:p@db/sus",
            "DATABASE_URL": "postgresql://u:p@db/x",
            "SUS_JWT_SECRET": "s",
            "PGPASSWORD": "p",
            "AWS_SECRET_ACCESS_KEY": "k",
            "GITHUB_TOKEN": "t",
            "SOME_API_KEY": "k",
        }
    )
    assert env == {
        "PATH": "/usr/bin",
        "JAVA_HOME": "/opt/java",
        "DOCLING_ARTIFACTS_PATH": "/opt/models",
    }


def test_parse_subprocess_env_has_no_database_url(monkeypatch) -> None:
    monkeypatch.setenv("SUS_DATABASE_URL", "postgresql://u:p@db/sus")
    monkeypatch.setenv("JAVA_HOME", "/opt/java")
    env = parse_mod._subprocess_env()
    assert "SUS_DATABASE_URL" not in env
    assert env["PATH"].startswith(str(Path("/opt/java") / "bin"))


def test_limits_accept_a_normal_pdf(tmp_path) -> None:
    pdf = str(tmp_path / "ok.pdf")
    _write_pdf(pdf, 2)
    assert check_pdf_limits(pdf) == 2


def test_limits_refuse_too_many_pages(tmp_path) -> None:
    pdf = str(tmp_path / "long.pdf")
    _write_pdf(pdf, 3)
    with pytest.raises(ParseError, match="page limit"):
        check_pdf_limits(pdf, max_pages=2)


def test_limits_refuse_an_oversized_file(tmp_path) -> None:
    pdf = str(tmp_path / "big.pdf")
    _write_pdf(pdf, 1)
    with pytest.raises(ParseError, match="size limit"):
        check_pdf_limits(pdf, max_bytes=10)


def test_limits_refuse_a_file_that_is_not_a_pdf(tmp_path) -> None:
    fake = tmp_path / "statement.pdf"
    fake.write_bytes(b"PK\x03\x04 a zip, not a pdf")
    with pytest.raises(ParseError, match="not a PDF"):
        check_pdf_limits(str(fake))


def test_tier0_enforces_the_limits_before_extracting_text(tmp_path, monkeypatch) -> None:
    pdf = str(tmp_path / "long.pdf")
    _write_pdf(pdf, 3)
    monkeypatch.setattr(parse_mod, "_MAX_PDF_PAGES", 2)
    with pytest.raises(ParseError, match="page limit"):
        classify(pdf)


def test_limits_leave_a_missing_or_unreadable_file_to_the_existing_route(tmp_path) -> None:
    assert check_pdf_limits(str(tmp_path / "missing.pdf")) is None
    broken = tmp_path / "broken.pdf"
    broken.write_bytes(b"%PDF-1.4\nthis is not a valid pdf body\n")
    check_pdf_limits(str(broken))  # no refusal: Tier-0 / parse_file keep handling it


def test_devserver_refuses_foreign_hosts_and_paths_outside_the_corpus(tmp_path) -> None:
    """The local dev tool answers only a loopback Host (no DNS rebinding) and parses server-side
    paths only inside the synthetic corpus folder."""
    from tools import devserver

    assert devserver._host_allowed("127.0.0.1:5099", 5099)
    assert devserver._host_allowed("localhost:5099", 5099)
    assert not devserver._host_allowed("evil.example:5099", 5099)
    assert not devserver._host_allowed("127.0.0.1:5099.evil.example", 5099)
    assert not devserver._host_allowed(None, 5099)

    outside = tmp_path / "private.pdf"
    outside.write_bytes(b"%PDF-1.4\n")
    assert devserver._corpus_path(str(outside)) is None
    assert devserver._corpus_path(str(devserver.CORPUS / ".." / "devserver.py")) is None
    assert devserver._corpus_path(str(devserver.CORPUS / "statement.pdf")) is not None
