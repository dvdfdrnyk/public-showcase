# Standard Underwriting System — broker frontend image (D-03).
#
# Vite + React 18 SPA (D-03). Vite inlines `import.meta.env.VITE_*` at BUILD time, so the API
# origin is passed as a build ARG -> env for `pnpm build`, then the static bundle is served by
# nginx. pnpm only; `pnpm install --frozen-lockfile` runs INSIDE the build against
# the frontend's OWN standalone pnpm-lock.yaml (the repo-root lock is never touched).
#
# VITE_SUS_API_BASE -> the deployed API origin (apiConfig.ts reads it; falls back to
# http://localhost:3000 if unset). compose passes the in-stack API origin; a hosted build passes the
# deployed API URL. No secrets are baked in (T-10-82) — only the public API origin.

# ── Builder: install deps, compile + bundle the SPA ─────────────────────────────────────────
FROM node:20-alpine AS builder
RUN corepack enable && corepack prepare pnpm@10.7.1 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# The API origin is a build-time input (Vite inlines it). Default keeps a bare build working.
ARG VITE_SUS_API_BASE=http://localhost:4010
ENV VITE_SUS_API_BASE=${VITE_SUS_API_BASE}
# Data source: "live" reads the API; anything else (the default) builds the seed-mode demo.
# VITE_SUS_DEMO_LOGINS=true lists the seeded sample accounts on the sign-in screen.
ARG VITE_SUS_DATA_SOURCE=seed
ENV VITE_SUS_DATA_SOURCE=${VITE_SUS_DATA_SOURCE}
ARG VITE_SUS_DEMO_LOGINS=false
ENV VITE_SUS_DEMO_LOGINS=${VITE_SUS_DEMO_LOGINS}

COPY . .
RUN pnpm build

# ── Runtime: nginx serving the static bundle with SPA history fallback ──────────────────────
FROM nginx:1.27-alpine AS runtime
# Overwrite the stock default.conf (which listens on :80) with a :5190 server that has the SPA
# history fallback — every unknown path serves index.html so react-router client routing works.
COPY nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 5190
CMD ["nginx", "-g", "daemon off;"]
