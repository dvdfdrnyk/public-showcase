# The card API for the local Docker stack.
#
# Built from the repository root (see ../docker-compose.yml), because the API
# depends on the shared risk-core library in the top-level risk-core/ folder.
# The image keeps the repository layout, so the API's `file:` dependency on
# risk-core resolves the same way it does outside Docker.
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /repo

# 1. risk-core: install, then compile to dist/ (the API imports the build).
COPY risk-core/code/package.json risk-core/code/package-lock.json risk-core/code/
RUN cd risk-core/code && npm ci --no-audit --no-fund
COPY risk-core/code/ risk-core/code/
RUN cd risk-core/code && npm run build

# 2. The API: install (postinstall generates the Prisma client), then build.
COPY card-api/code/api/package.json card-api/code/api/package-lock.json card-api/code/api/prisma.config.ts card-api/code/api/
COPY card-api/code/api/prisma/ card-api/code/api/prisma/
RUN cd card-api/code/api && npm ci --no-audit --no-fund
COPY card-api/code/api/ card-api/code/api/
RUN cd card-api/code/api && npm run build

WORKDIR /repo/card-api/code/api
# Run as the base image's unprivileged `node` user, not root. It owns the app
# folder itself and data/ (the local secret store and the saved portfolios are
# written there), not the code or node_modules. No secret is baked into the
# image: every value comes from the environment (../docker-compose.yml).
RUN mkdir -p data && chown node:node . data
USER node
EXPOSE 8080
# Apply the database migrations, then start the API.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
