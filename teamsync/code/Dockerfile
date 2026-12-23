FROM node:22-alpine AS deps
WORKDIR /app
# pnpm via corepack (version pinned by package.json "packageManager"). The committed
# pnpm-workspace.yaml carries the 7-day release-age cooldown + onlyBuiltDependencies allowlist
# + shamefullyHoist (flat node_modules so the runner-stage COPY node_modules/<pkg> lines resolve).
# .npmrc is copied for parity. CI=true so a fresh install never prompts. The frozen install also
# re-verifies the cooldown policy at build time.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN corepack enable && CI=true pnpm install --frozen-lockfile

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time app version (git tag, e.g. v2.0.3). next.config.ts reads APP_VERSION and
# inlines it as NEXT_PUBLIC_APP_VERSION so /settings can display the deployed build.
# Must be set BEFORE `pnpm run build`. Defaults to "dev" so a build-arg-less image is
# never blank (.git is stripped by .dockerignore, so the git-describe fallback can't run here).
# FOLLOW-UP (deploy-pipeline wire-up): pass --build-arg APP_VERSION=${{ github.ref_name }}
# in .github/workflows/deploy.yml → "Build and push image with three tags" step.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
RUN corepack enable && pnpm run build
RUN pnpm run build:server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
# Spec step 5: the demo copy runs as its own user, in its own group, so it can't
# read the real copy's environment (/proc/<pid>/environ) or signal it. The ids
# match src/lib/container/env-split.ts.
RUN addgroup --system --gid 1002 demo && adduser --system --uid 1002 --ingroup demo demo

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/dist-server/server.js ./server.js
# The container's entry: starts the real copy and the demo copy (src/lib/container/).
COPY --from=builder /app/dist-server/container-start.js ./container-start.js
# The captured public repos the demo copy serves (lib/demo-base.ts reads DEMO_REPOS_DIR);
# root-owned, so neither copy can change them.
COPY --from=builder /app/src/demo/repos/public ./demo-repos
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/next/dist/compiled ./node_modules/next/dist/compiled
# Copy mongoose and its dependencies (marked as serverExternalPackages)
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/mongoose ./node_modules/mongoose
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/mongodb ./node_modules/mongodb
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/bson ./node_modules/bson
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/kareem ./node_modules/kareem
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/mpath ./node_modules/mpath
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/mquery ./node_modules/mquery
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/sift ./node_modules/sift
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/ms ./node_modules/ms
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/debug ./node_modules/debug
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@mongodb-js ./node_modules/@mongodb-js
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@types/webidl-conversions ./node_modules/@types/webidl-conversions
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@types/whatwg-url ./node_modules/@types/whatwg-url
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/webidl-conversions ./node_modules/webidl-conversions
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/whatwg-url ./node_modules/whatwg-url
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/tr46 ./node_modules/tr46
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/punycode ./node_modules/punycode
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/sparse-bitfield ./node_modules/sparse-bitfield
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/memory-pager ./node_modules/memory-pager

# No `USER`: the entry runs as root only to start the two copies, the real one
# as `nextjs` and the demo one as `demo` (container-start.js drops to each
# user; without root it starts the real copy alone). The image holds no .env
# file (.dockerignore): each copy runs on the environment it is given.
EXPOSE 3000

# The health check covers the real copy only.
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD wget -qO- http://localhost:3000/api/health || exit 1

CMD ["node", "container-start.js"]
