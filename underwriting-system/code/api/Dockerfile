# Standard Underwriting System — NestJS API image (D-05).
#
# The web/API tier: auth, tenancy, audit, intake, criteria, matching, review/package, tracking,
# SSE (D-05). Tiny next to the worker. Build with pnpm (the repo is pnpm-only);
# `pnpm install --frozen-lockfile` runs INSIDE the build against the api's OWN standalone
# pnpm-lock.yaml (never the repo-root lock, which stays untouched on the host).
#
# Alpine base => the Prisma client must target linux-musl-openssl-3.0.x (set in schema.prisma
# generator binaryTargets). On boot the API runs `prisma migrate deploy` (Prisma owns all DDL —
# D-08) against the dedicated SUS Postgres, then serves on $PORT (default 4010). No secrets are
# baked in (T-10-82): SUS_DATABASE_URL / SUS_JWT_SECRET / SUS_CORS_ORIGINS arrive at runtime.
#
# Build it through docker-compose.yml, which also passes ../backend as the `backend` build context
# (the application parser stage below reads it).

# ── Builder: install deps, generate the Prisma client, compile TS ───────────────────────────
FROM node:20-alpine AS builder
RUN corepack enable && corepack prepare pnpm@10.7.1 --activate
WORKDIR /app

# Dependency layer (cache): the manifest + the api's standalone lock + the .npmrc hoist
# directive (so the transitive `multer` is hoisted for upload.config.ts's direct import).
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# Source + Prisma schema; generate the client, then build to dist/.
COPY tsconfig.json tsconfig.build.json nest-cli.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
# `prisma generate` loads prisma.config.ts, which HARD-FAILS if SUS_DATABASE_URL is unset (a
# deliberate guard so migrate never silently hits the wrong DB). Codegen does not connect, so a
# throwaway placeholder URL satisfies the guard at BUILD time; the REAL url is injected at
# runtime for `migrate deploy`. No secret is baked in (the placeholder is non-functional).
RUN SUS_DATABASE_URL="postgresql://build:build@localhost:5432/build" pnpm exec prisma generate
RUN pnpm build

# NOTE: we deliberately do NOT `pnpm prune --prod` here. The Prisma CLI (used for
# `prisma migrate deploy` on boot — D-08) is a devDependency, and pruning removes it, so the
# API would fail at startup with "Command prisma not found". Keeping the full install is the
# correct trade-off for an internal-testing dev image (the image stays under 1GB).

# ── Parser: the merchant-application parser's Python environment ─────────────────────────────
# A signed application is parsed synchronously at upload (ApplicationParseService runs
# `python -m app.parsing.application <pdf>` as a subprocess), so its sensitive owner fields are
# returned for the session and never stored. That module is the worker's own parser and needs only
# pdfplumber and Pydantic: no Java, no OCR, no database. This stage builds a virtualenv with exactly
# those two and their dependencies, at the versions and hashes the worker's uv.lock pins (every
# other top-level worker dependency is pruned from the export). The worker's pyproject.toml,
# uv.lock and app/ arrive as the `backend` build context (docker-compose.yml).
FROM node:20-alpine AS parser
RUN apk add --no-cache python3
COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /usr/local/bin/uv
WORKDIR /parser
COPY --from=backend pyproject.toml uv.lock ./
RUN uv export --frozen --no-dev --no-emit-project \
        --prune opendataloader-pdf --prune sqlalchemy --prune psycopg --prune rapidfuzz --prune reportlab \
        -o requirements.txt \
    && UV_PYTHON_DOWNLOADS=never uv venv --python /usr/bin/python3 /opt/sus-parser \
    && uv pip install --python /opt/sus-parser/bin/python --require-hashes --no-cache -r requirements.txt

# ── Runtime: node_modules + dist + the Prisma schema/migrations ──────────────────────────────
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# The app files stay root-owned (read-only to the process); only the upload root and the
# worker-health directory (shared with the worker, see docker-compose.yml) are writable.
COPY package.json pnpm-lock.yaml prisma.config.ts ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
# The bundled synthetic statements "Populate demo data" attaches (DemoService reads them from
# dist/demo/../../demo-assets).
COPY demo-assets ./demo-assets
RUN mkdir -p /data/sus-uploads /data/sus-worker \
    && chown node:node /data/sus-uploads /data/sus-worker

# The application parser (see the parser stage): Python, its virtualenv and the worker's source,
# root-owned and read-only to the API. ApplicationParseService runs it with a minimal environment
# (no database URL, no JWT secret).
RUN apk add --no-cache python3
COPY --from=parser /opt/sus-parser /opt/sus-parser
COPY --from=backend app /opt/sus-backend/app
ENV SUS_BACKEND_DIR=/opt/sus-backend \
    SUS_PYTHON_BIN=/opt/sus-parser/bin/python

ENV PORT=4010
EXPOSE 4010

# Run as the image's unprivileged `node` user, never root.
USER node

# `migrate deploy` applies the committed migrations idempotently (D-08 — Prisma owns DDL), then
# the compiled API serves. SUS_DATABASE_URL must point at the SUS Postgres (:5434 locally). The
# Prisma CLI runs from node_modules directly, so no package manager is needed at runtime.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main"]
