---
phase: 09-risk-engine-b2b-api
plan: 12
subsystem: infra
tags: [traefik, coraza, owasp-crs, waf, gateway, docker-compose, tls, rate-limiting, defense-in-depth]

# Dependency graph
requires:
  - phase: 09-08
    provides: "Multi-tenant app wired (ApiKeyGuard + ApiKeyThrottlerGuard as ordered APP_GUARDs) — the authoritative in-app controls the WAF sits in front of"
  - phase: 09-06
    provides: "POST /v1/underwrite (the route the gateway fronts)"
provides:
  - "Local/containerized API gateway + WAF (Traefik v3.3 + Coraza/OWASP-CRS) fronting the b2b-api backend (:8090) in the demo topology"
  - "Coarse per-IP edge rate cap (Traefik rateLimit) underneath the in-app per-key throttler (T-09-46)"
  - "OWASP Core Rule Set request inspection at the edge (Coraza, T-09-45) — SQLi/XSS/path-traversal blocked 403"
  - "TLS-terminating local demo edge (self-signed) — keys travel in the Authorization header over TLS (D-25)"
  - "gateway/README.md documenting topology, defense-in-depth, PROVISIONAL flag, AWS-deferred note, degraded path"
affects: [09-13, lendapi-hosting-decision, aws-edge-restoration]

# Tech tracking
tech-stack:
  added: [traefik@v3.3, coraza-http-wasm-traefik-plugin, owasp-crs]
  patterns:
    - "Defense-in-depth edge: containerized Traefik+Coraza fronts the API; in-app guards remain authoritative and reject direct hits independently"
    - "WAF via maintained ruleset (OWASP CRS) not hand-rolled rules (Don't-Hand-Roll); Coraza = Go successor to maintenance-mode ModSecurity"
    - "Config-shape spec (fs read + regex asserts, no live stack) green in CI; live bring-up gated as it.skip + a human-verify checkpoint"

key-files:
  created:
    - "4. Code/b2b-api/gateway/docker-compose.gateway.yml"
    - "4. Code/b2b-api/gateway/traefik/traefik.yml"
    - "4. Code/b2b-api/gateway/traefik/dynamic.yml"
    - "4. Code/b2b-api/gateway/coraza/coraza.conf"
    - "4. Code/b2b-api/gateway/README.md"
    - "4. Code/b2b-api/backend/test/gateway.spec.ts"
  modified: []

key-decisions:
  - "Traefik + Coraza chosen (per D-22/RESEARCH) over nginx+ModSecurity (heavier, maintenance-mode) and Caddy+coraza-caddy (less demonstrative of prod edge)"
  - "Backend runs on the HOST by default; gateway reaches it via a `backend` host alias (extra_hosts host-gateway). Optional `full` profile runs the backend inside the gateway network"
  - "Compose joins the EXISTING external standard-b2b-net network (attach point) rather than redefining the db/redis stack"
  - "WAF in blocking mode (SecRuleEngine On) for the demo so a CRS-tripping probe returns 403; minimal real SQLi/XSS/path-traversal SecRules added as the documented-degraded fallback if the full CRS bundle is unavailable"
  - "standard-* infra naming (standard-b2b-gateway / standard-b2b-net / standard-b2b-backend); no '23-street' in infra identifiers (the @23-street/* npm scope in a comment is allowed per the naming note)"

patterns-established:
  - "Pattern: containerized demo edge as defense-in-depth — the WAF is provisional + AWS-deferred, in-app guards are the load-bearing control"
  - "Pattern: live-stack verification kept as executable it.skip documentation + a deferrable human-verify checkpoint (D-28 batch sweep)"

requirements-completed: ["Req 7", "D-22"]

# Metrics
duration: 11min
completed: 2026-06-03
---

# Phase 9 Plan 12: API Gateway + WAF (Traefik + Coraza/OWASP-CRS) Summary

**Local containerized Traefik v3.3 + Coraza (OWASP Core Rule Set) gateway fronting the b2b-api backend (:8090) — TLS edge + coarse per-IP cap + CRS request inspection — with the in-app ApiKeyGuard/ApiKeyThrottlerGuard remaining the authoritative defense-in-depth layer (Req 7, D-22).**

## Performance

- **Duration:** ~11 min
- **Started:** 2026-06-03T19:02Z (Wed Jun 3 3:02 PM EDT)
- **Completed:** 2026-06-03T19:13Z (Wed Jun 3 3:13 PM EDT)
- **Tasks:** 1 of 2 autonomous (Task 2 is the deferred human-verify checkpoint)
- **Files created:** 6

## Accomplishments

- **Traefik + Coraza edge** (`docker-compose.gateway.yml`): `standard-b2b-gateway` (Traefik v3.3) fronts the backend, joins the external `standard-b2b-net`, exposes :80/:443/:8081, mounts the Traefik + Coraza config; optional `full` profile to run the backend inside the network. `docker compose config` validates.
- **Traefik static config** (`traefik/traefik.yml`): web→websecure redirect (TLS edge), Coraza plugin loader, file provider watching `dynamic.yml`.
- **Traefik dynamic config** (`traefik/dynamic.yml`): router → `b2b-backend` (`http://backend:8090`) through `edge-ratelimit` (coarse per-IP cap, ~100 req/s sustained / 200 burst — T-09-46) then `coraza-waf` (OWASP CRS — T-09-45); TLS terminate with the local self-signed cert.
- **Coraza engine config** (`coraza/coraza.conf`): `SecRuleEngine On` (blocking), JSON request-body inspection, OWASP CRS includes, plus real fallback SecRules (SQLi class 942 / path-traversal class 930 / XSS class 941) for the documented-degraded path.
- **README** (`gateway/README.md`): topology diagram, the defense-in-depth posture (in-app guards authoritative; gateway adds coarse IP + CRS), the **PROVISIONAL** flag (revisit on LendAPI hosting — D-22), the **AWS-deferred** note (workload stacks torn down; no AWS infra touched), and the degraded path (images unavailable → in-app guards primary).
- **Spec** (`backend/test/gateway.spec.ts`): **28 green** config/shape/route/CRS/README/naming assertions (no live Docker stack required) + **5 `it.skip`** live-stack tests (the Task-2 human-verify contract, deferred to the global manual-verify sweep).

## Task Commits

1. **Task 1: Traefik + Coraza WAF compose + OWASP-CRS config + README + spec** — `c69374a` (feat)
2. **Task 2: live defense-in-depth verification** — DEFERRED human-verify checkpoint (see below)

## Files Created/Modified

- `4. Code/b2b-api/gateway/docker-compose.gateway.yml` — Traefik+Coraza edge service (+ optional `full`-profile backend) joining `standard-b2b-net`
- `4. Code/b2b-api/gateway/traefik/traefik.yml` — static config: entrypoints, Coraza plugin loader, file provider
- `4. Code/b2b-api/gateway/traefik/dynamic.yml` — router + middlewares (`edge-ratelimit`, `coraza-waf`) + `b2b-backend` service + TLS
- `4. Code/b2b-api/gateway/coraza/coraza.conf` — Coraza engine + OWASP CRS include + JSON body inspection + real fallback SecRules
- `4. Code/b2b-api/gateway/README.md` — topology, defense-in-depth, PROVISIONAL, AWS-deferred, degraded path, run + verify commands
- `4. Code/b2b-api/backend/test/gateway.spec.ts` — 28 green config asserts + 5 skipped live-stack tests

## Decisions Made

See key-decisions in frontmatter. The load-bearing call: the WAF is **defense-in-depth and provisional** — the in-app guards (Plans 03/07/08) are the authoritative controls and reject direct hits independent of the gateway, so the edge being unavailable never weakens the API's protection.

## Deviations from Plan

None - plan executed exactly as written. (One in-spec naming nuance: the config-naming test asserts no "23-street" in INFRA identifiers — container_name/image/network/db host — while allowing the `@23-street/*` npm package scope in a code comment per the plan's naming note.)

## Issues Encountered

- No YAML parser is available in the backend deps and adding one is unnecessary (and would touch the lockfile). The spec asserts config shape via `fs` read + regex — exactly the verify-map approach (`node grep gate`). Resolved by design, no dep added.

## DEFERRED Manual-Verify Item (Task 2 — Docker bring-up)

**Status: DEFERRED to the global manual-verify sweep (D-28 / batch-manual-verify pattern). NO live Docker bring-up was performed by the executor.**

The autonomous build is complete and committed. The live verification (Task 2, a blocking `checkpoint:human-verify`) requires a running Docker stack (Traefik + Coraza images pulled + the backend up) and is the deferrable item:

**Verify commands (human runs):**

1. Generate the self-signed local cert (one time):
   ```
   mkdir -p "4. Code/b2b-api/gateway/traefik/certs"
   openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
     -keyout "4. Code/b2b-api/gateway/traefik/certs/local.key" \
     -out    "4. Code/b2b-api/gateway/traefik/certs/local.crt" \
     -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost"
   ```
2. Start standard-b2b-db (:5433) + the backend: `pnpm --filter @23-street/b2b-api-backend start` (PORT 8090).
3. Bring up the gateway: `docker compose -f "4. Code/b2b-api/gateway/docker-compose.gateway.yml" up`.

**Expected observations:**

- Through the gateway: `curl -k -H "Authorization: Bearer sk_sandbox_<seeded>" https://localhost/v1/underwrite -X POST -d @sample.json` → **200 + tiered report** (reachable via the gateway).
- Through the gateway: a SQLi/XSS/path-traversal probe (e.g. `?q=1 UNION SELECT password FROM users`) → **403 from Coraza** (OWASP-CRS rule fires; rule IDs 942xxx SQLi / 941xxx XSS / 930xxx path-traversal, or the fallback 900100/900110/900120).
- Through the gateway: a coarse per-IP flood (~500 rapid requests) → some **429** at the edge (`edge-ratelimit`).
- **Direct** to `http://localhost:8090` (bypassing the gateway): unauthorized request → **401** (ApiKeyGuard, independent); over-limit base-tier burst → **429** (ApiKeyThrottlerGuard, independent). This proves defense-in-depth.

**Degraded path:** if the Traefik/Coraza images can't be pulled, the in-app guards remain the primary enforcement (verified e2e in Plan 08); the gateway demo is then deferred to a Docker-capable environment — approve with that note.

**PROVISIONAL:** the gateway/WAF choice is provisional and will be revisited once LendAPI determines hosting (AWS / Railway / LendAPI's own platform). The AWS-hosted gateway is deferred (workload stacks torn down); no AWS infra was touched.

## User Setup Required

None for the build. The live verify requires Docker + a self-signed cert generation (one command, in the README).

## Next Phase Readiness

- The local demo edge is built and config-validated; ready for the human Docker-verify (deferrable).
- Plan 09-13 (dashboard + subscriber auth) is unaffected by the gateway and can proceed.
- Only remaining Phase-9 plans after this: 09-13 (dashboard + subscriber auth, autonomous:false) and 09-14 (LendAPI research).

## Self-Check: PASSED

- All 6 gateway artifacts + SUMMARY.md present on disk.
- Task-1 commit `c69374a` present in git history.
- `gateway.spec.ts`: 28 passed / 5 skipped (live-stack) / 0 failed.
- Plan automated gate (`node grep gate` + `docker compose ... config`) passes; compose config validates.

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03*
