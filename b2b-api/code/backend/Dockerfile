# The B2B API backend for the local Docker stack.
#
# Built from the repository root (see ../docker-compose.yml), because the API
# depends on the shared risk-core library in the top-level risk-core/ folder.
# The image keeps the repository layout, so the backend's `file:` dependency on
# risk-core resolves the same way it does outside Docker. The gateway config is
# copied too: its config tests read those files.
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /repo

# 1. risk-core: install, then compile to dist/ (the backend imports the build).
COPY risk-core/code/package.json risk-core/code/package-lock.json risk-core/code/
RUN cd risk-core/code && npm ci --no-audit --no-fund
COPY risk-core/code/ risk-core/code/
RUN cd risk-core/code && npm run build

# 2. The backend: install (postinstall generates the Prisma client), then build.
COPY b2b-api/code/backend/package.json b2b-api/code/backend/package-lock.json b2b-api/code/backend/prisma.config.ts b2b-api/code/backend/
COPY b2b-api/code/backend/prisma/ b2b-api/code/backend/prisma/
RUN cd b2b-api/code/backend && npm ci --no-audit --no-fund
COPY b2b-api/code/backend/ b2b-api/code/backend/
COPY b2b-api/code/gateway/ b2b-api/code/gateway/
RUN cd b2b-api/code/backend && npm run build

WORKDIR /repo/b2b-api/code/backend
EXPOSE 8090
# Run as the image's unprivileged user, not root: the app only reads its files.
USER node
# Apply the database migrations, then start the API.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
