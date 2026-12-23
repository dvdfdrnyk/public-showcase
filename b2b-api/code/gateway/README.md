[Showcase](../../../README.md) › [B2B API](../../README.md) › **Gateway**

# B2B API gateway and WAF (optional local edge)

A **Traefik + Coraza** gateway, running a small set of hand-written rules in the style of the OWASP
Core Rule Set, that sits in front of the B2B API when run locally. It shows
the planned production edge, while the **in-app guards remain the authoritative layer** (defense in
depth). It is **optional and off by default**: the main stack runs without it.

> **Provisional.** The gateway and WAF choice was to be revisited once LendAPI decided where the
> API would be hosted (AWS, Railway or LendAPI's own platform). That never happened: the
> AWS-hosted gateway was deferred, and this local compose touches no cloud infrastructure.

## Topology

```
   Tenant backend                +-----------------------------------------------+
   (Authorization:               |  Traefik + Coraza WAF (docker compose)         |
    Bearer sk_...) --(https)---> |   - TLS terminate                              |
                                 |   - coarse per-IP rate cap (edge-ratelimit)    |
                                 |   - OWASP CRS request inspection (coraza-waf)  |
                                 +-----------------------+-----------------------+
                                                         |  forwards (TLS terminated)
                                                         v
                                 +-----------------------------------------------+
                                 |  The B2B backend (NestJS, port 8090)           |
                                 |   - ApiKeyGuard          (401 unauthorized)    |  authoritative:
                                 |   - ApiKeyThrottlerGuard (429 over the limit)  |  still rejects when
                                 |   - Mode A/B/C underwrite + field tiers        |  hit directly
                                 +-----------------------------------------------+
```

## Defense in depth

The **in-app guards are authoritative.** `ApiKeyGuard` resolves the key, account and scope, and
`ApiKeyThrottlerGuard` enforces the real per-key quota (base, standard and full tiers: 6, 30 and 60
calls a minute, plus a daily quota and a burst allowance). They run inside the backend and **don't
depend on the gateway**: a request that skips the gateway and hits the backend directly still gets
**401** without a valid key and **429** over the limit.

The gateway adds two **coarse, key-unaware** layers in front:

- **A per-IP rate cap** (`edge-ratelimit`, about 100 requests a second sustained, 200 burst) that
  blunts volumetric floods at the edge. The in-app per-key throttler is the real quota.
- **OWASP CRS request inspection** (`coraza-waf`), which blocks SQL injection, XSS, path traversal
  and other known attack classes with **403** before the request reaches the backend.

Hand-writing WAF rules is the anti-pattern: **OWASP CRS is the maintained ruleset.** Coraza is the
Go successor to ModSecurity (now in maintenance mode); the rules are in SecLang.

## Run

1. **Start the main stack** (`../start.cmd` or `../start.sh`) and wait for "Demo data ready". The
   gateway joins its network, `b2b-api_default`, and reaches the backend there as `backend:8090`.
2. **Bring up the gateway**, from this folder:

   ```
   docker compose -f docker-compose.gateway.yml up
   ```

   The first start needs internet: it pulls the Traefik image, Traefik downloads the Coraza
   plugin, and a one-shot step makes a self-signed TLS certificate for `localhost` (kept in a
   Docker volume).

The gateway listens on **`https://localhost`** (port 443, self-signed, so use `curl -k`). The
Traefik dashboard is on <http://localhost:8081> (local demo only). Both are bound to this machine
only. Stop it with `Ctrl+C`, then `docker compose -f docker-compose.gateway.yml down`.

## Verify (both halves of defense in depth)

Get a sandbox key first: sign in to the dashboard (<http://localhost:5180>) and generate one, or
copy one from the API console's "Seed roster" result. Save a request body as `sample.json`, for
example `{"subject_ref":"gw-1","positions":[{"ticker":"AAPL","quantity":10,"value":1880,"type":"equity"}]}`.

Through the **gateway**:

```bash
# An authorized request passes through: 200 and a tiered report.
curl -k -H "Authorization: Bearer sk_sandbox_<your key>" \
  https://localhost/v1/underwrite -X POST -H "Content-Type: application/json" -d @sample.json

# A request carrying a SQL injection probe: 403 from Coraza.
curl -k "https://localhost/v1/underwrite?q=1%20UNION%20SELECT%20password%20FROM%20users"

# A per-IP flood: 429 at the edge.
for i in $(seq 1 500); do curl -k -s -o /dev/null -w "%{http_code}\n" https://localhost/v1/underwrite; done | sort | uniq -c
```

**Directly** to the backend, skipping the gateway (the in-app guards don't depend on it):

```bash
# No key: 401 from ApiKeyGuard.
curl http://localhost:8090/v1/underwrite -X POST -H "Content-Type: application/json" -d @sample.json

# A burst on a base-tier key: 429 from ApiKeyThrottlerGuard.
for i in $(seq 1 20); do
  curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8090/v1/underwrite \
    -X POST -H "Authorization: Bearer sk_sandbox_<base-tier key>" \
    -H "Content-Type: application/json" -d @sample.json
done
```

On Windows PowerShell, type `curl.exe` instead of `curl`; the loops need Git Bash or WSL.

## Degraded path (images unavailable)

If the Traefik image or the Coraza plugin **cannot be pulled** (no internet, or a blocked
registry), the in-app guards remain the primary enforcement and the API is still fully
protected; only this edge demo is unavailable.

## Files

| File | Role |
|------|------|
| `docker-compose.gateway.yml` | The Traefik edge and its one-shot certificate step, joining the main stack's network |
| `traefik/traefik.yml`        | Static config: entrypoints (80 redirects to 443), the Coraza plugin loader, the file provider |
| `traefik/dynamic.yml`        | Routers and middlewares (`edge-ratelimit`, `coraza-waf`), the backend service and TLS |
| `coraza/coraza.conf`         | The Coraza engine and OWASP CRS include, plus minimal SQLi, XSS and path-traversal fallback rules |

---

[Showcase](../../../README.md) › [B2B API](../../README.md) › **Gateway**
