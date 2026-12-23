# Standard Underwriting System — Python parse-worker image (D-06).
#
# The load-bearing image of the phase: it must run the opendataloader-pdf Java core + the
# LOCAL docling + EasyOCR hybrid OCR backend fully OFFLINE at parse time (D-12 LOCAL verdict).
# Three deployment realities are baked in here (10-RESEARCH Pitfall 3 / D-12 resolution):
#
#   1. JAVA 17 (Adoptium/Temurin) — opendataloader-pdf has a Java core (not bundled); without a
#      JDK on PATH the parser fails ("java: command not found", Pitfall 3).
#   2. MODELS PREFETCHED at BUILD time — `docling-tools models download` populates the docling +
#      EasyOCR model cache into a baked dir; DOCLING_ARTIFACTS_PATH points the runtime at it so
#      the parse step needs NO runtime internet (Pitfall 3 / T-10-79 supply-chain mitigation).
#   3. tesseract-ocr + tesseract-ocr-eng + poppler-utils — the TERTIARY fallback rung (D-10);
#      pytesseract/pdf2image need these system binaries.
#
# RAM: docling+EasyOCR is CPU-only and needs >=4GB (RESEARCH A2 / T-10-78). compose sets a
# mem_limit; a hosted deploy needs a >=4GB worker service. Per-job subprocess isolation (parse.py,
# Pattern 3) reclaims the documented EasyOCR memory leak on every job exit.
#
# No secrets are baked in (T-10-82): SUS_DATABASE_URL and friends arrive as runtime env.

FROM python:3.11-slim-bookworm

# ── System deps: Java (opendataloader core) + OCR fallback binaries ─────────────────────────
# eclipse-temurin's apt repo gives a clean JDK 17 (LTS, >= the JDK 11 floor opendataloader needs).
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates curl gnupg \
        tesseract-ocr tesseract-ocr-eng poppler-utils \
        libgl1 libglib2.0-0 \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://packages.adoptium.net/artifactory/api/gpg/key/public \
        | gpg --dearmor -o /etc/apt/keyrings/adoptium.gpg \
    && echo "deb [signed-by=/etc/apt/keyrings/adoptium.gpg] https://packages.adoptium.net/artifactory/deb bookworm main" \
        > /etc/apt/sources.list.d/adoptium.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends temurin-17-jdk \
    && rm -rf /var/lib/apt/lists/*

ENV JAVA_HOME=/usr/lib/jvm/temurin-17-jdk-amd64
ENV PATH="${JAVA_HOME}/bin:${PATH}"

# ── Python deps via uv (the worker's own toolchain — pip/uv, NEVER pnpm) ─────────
# uv resolves from the committed uv.lock for a reproducible install. The project has no
# build-system, so it is a non-packaged app: we install the locked DEPENDENCIES into the system
# environment and run the source tree directly as `python -m app.main`.
COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /usr/local/bin/uv

ENV UV_PROJECT_ENVIRONMENT=/usr/local \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

# Install deps first (cache layer) — only the lockfile + manifest, so app-code edits do not
# bust the heavy dependency layer. --no-install-project: there is no project package to build.
# The dev group (pytest) IS installed: the @pytest.mark.integration real-stack tests run INSIDE
# this image (Java + the prefetched models + the on-machine hybrid OCR server) — that is the
# plan's in-image verification surface.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-install-project

# ── Prefetch the docling + EasyOCR models at BUILD time (offline parsing, Pitfall 3/D-12) ───
# docling-tools (installed with opendataloader-pdf[hybrid]) downloads the model weights into the
# cache dir ONCE here; DOCLING_ARTIFACTS_PATH points the runtime at it so NO model fetch happens
# at parse time (T-10-79 — runtime downloads are DISABLED once the artifacts path is set).
#
# CRITICAL: we MUST name `easyocr` explicitly. The hybrid backend's OCR engine is EasyOCR
# (do_ocr=True, ocr_engine=easyocr), which needs EasyOCR's craft_mlt_25k detection + recognition
# weights. docling's DEFAULT model set ships `rapidocr` (NOT easyocr), so a bare
# `docling-tools models download` leaves the scanned path missing craft_mlt_25k.pth and the OCR
# convert fails 500 with "downloads disabled". We prefetch the document pipeline models (layout +
# tableformer) AND easyocr so the scanned OCR path runs fully offline.
ENV DOCLING_ARTIFACTS_PATH=/opt/docling-models
RUN mkdir -p "${DOCLING_ARTIFACTS_PATH}" \
    && docling-tools models download --output-dir "${DOCLING_ARTIFACTS_PATH}" \
        layout tableformer code_formula picture_classifier easyocr

# ── App source + tests (the @pytest.mark.integration real-stack tests run IN this image) ────
COPY app ./app
COPY tests ./tests

# The scanned path points at the on-machine hybrid backend started by app.main (D-12). Keep
# the URL the worker launches and the URL parse.py dials in lockstep (localhost:5002 default).
ENV SUS_HYBRID_HOST=127.0.0.1 \
    SUS_HYBRID_PORT=5002 \
    SUS_HYBRID_URL=http://127.0.0.1:5002

# OCR is DISABLED BY DEFAULT (deferred to Phase 11; single toggle SUS_OCR_ENABLED, see
# app/parsing/parse.py::ocr_enabled). The models above are prefetched so OCR CAN run fully
# offline in THIS image, but it stays off until explicitly enabled. This image is the only
# sanctioned host to turn it on (no-egress, models baked) — enable per-run, not baked in:
#   docker run -e SUS_OCR_ENABLED=1 ...   (re-runs the 10-19 offline scanned-OCR validation)
# Leave it unset everywhere else; a scanned doc then routes to Needs Attention.

# Run as an unprivileged user, never root (SR-01). The app, the dependencies and the model cache
# stay root-owned and read-only to the worker; it writes only to temp dirs, its home and the
# worker-health directory it shares with the API (SUS_WORKER_STATE_DIR, see docker-compose.yml).
RUN useradd --create-home --uid 1000 --shell /usr/sbin/nologin sus \
    && mkdir -p /data/sus-worker && chown sus:sus /data/sus-worker
USER sus

# The long-lived claim loop (D-07). SUS_DATABASE_URL is injected at runtime (never baked in).
CMD ["python", "-m", "app.main"]
