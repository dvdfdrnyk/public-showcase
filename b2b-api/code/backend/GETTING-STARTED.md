# Getting Started: Standard Risk Underwriting API (v1)

This walkthrough takes you from the running local stack to your **first underwriting report**:
pick a sandbox subscriber, get an `sk_sandbox_` API key, and call `POST /v1/underwrite`. Every
request authenticates with the key in the `Authorization` header (over TLS in production). Keys
are **never** passed in a URL or query parameter.

> The interactive, always-current API reference (every endpoint and the per-tier response
> schemas) is served at **`/docs`** once the API is running: `http://localhost:8090/docs`.

---

## 1. Start the stack

From the `b2b-api/code/` folder, run `.\start.cmd` (Windows) or `./start.sh` (macOS, Linux). It
runs `docker compose up --build`: Postgres, the API, a seed step and the developer dashboard.

The API listens on `http://localhost:8090` and the dashboard on `http://localhost:5180`. Wait for
the seed step to print "Demo data ready".

---

## 2. Pick a sandbox subscriber

The seed step already ran the dev seed, which creates an all-paths subscriber roster (the dev
routes exist only outside production). To list the roster (no secrets):

```bash
curl -s http://localhost:8090/dev/roster | jq
```

Use **Acme Lending (full)**, account id `11111111-1111-4111-8111-111111111111`: a `full`-tier
subscriber whose keys can return every report field.

---

## 3. Get an `sk_sandbox_` key

Subscribers issue keys from the **dashboard**, which signs them in separately from the API keys
themselves. Open `http://localhost:5180`, sign in as Acme Lending, and on **Keys & tier** generate
a sandbox key. The whole key is shown once; only a hash is stored.

Or re-run the dev seed, whose response includes freshly minted keys (this replaces the roster's
earlier keys):

```bash
curl -s -X POST http://localhost:8090/dev/seed-roster | jq
```

Copy the `full` value of the `A-sandbox` key, then:

```bash
export STANDARD_KEY="sk_sandbox_xxxxxxxxxxxxxxxxxxxxxxxx"
```

> Keys carry an environment prefix: `sk_sandbox_` (sandbox) or `sk_live_` (live). The key's
> **output tier** (base, standard or full) decides which fields appear in the response: the server
> minimizes the report to that tier (you never request fields).

---

## 4. Call `POST /v1/underwrite` (Mode A) with your key

Mode A underwrites from self-reported raw holdings (provenance `unconnected_30pct`). Send the key in
the `Authorization` header, never in the URL:

```bash
curl -s -X POST http://localhost:8090/v1/underwrite \
  -H "Authorization: Bearer $STANDARD_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "subject_ref": "subj-demo-001",
    "positions": [
      { "ticker": "AAPL", "quantity": 50, "value": 9400, "cost_basis": 7000,
        "type": "equity", "subtype": "common stock", "market_identifier_code": "XNAS",
        "is_cash_equivalent": false },
      { "ticker": "MSFT", "quantity": 30, "value": 12600, "cost_basis": 9000,
        "type": "equity", "subtype": "common stock", "market_identifier_code": "XNAS",
        "is_cash_equivalent": false }
    ]
  }' | jq
```

---

## 5. Read the tiered report

A `full`-tier key returns the complete report envelope plus every gated field:

```json
{
  "report_id": "…uuid…",
  "subject_ref": "subj-demo-001",
  "env": "sandbox",
  "schema_version": "…",
  "credit_limit": 12345,
  "decision_status": "approved",
  "apr_tier": "unconnected_30pct",
  "portfolio_value": 22000,
  "ltv": 0.42,
  "apr_bps": 3000,
  "computedAt": "2026-06-06T12:00:00.000Z",
  "reason_codes": [],
  "inputs": { "positionCount": 2, "totalValue": 22000 },
  "var": {
    "parametric": { "v90": 280, "v95": 360, "v99": 510, "v995": 585, "v999": 735, "es99": 592, "v99_pct": 0.0232, "port_vol_ann": 0.235 },
    "monte_carlo": { "v90": 274, "v95": 354, "v99": 503, "v995": 578, "v999": 752, "es99": 588 },
    "historical": { "v90": 261, "v95": 345, "v99": 537, "v995": 636, "v999": 812, "es99": 624 }
  },
  "concentration": {
    "hhi": 0.51,
    "effective_n": 1.96,
    "max_weight": 0.573,
    "max_ticker": "MSFT",
    "max_component_var": { "ticker": "MSFT", "value": 312, "pct_of_var": 61.2 }
  }
}
```

A `base`-tier key gets the same `decision_status`, `credit_limit`, `apr_tier` and
`portfolio_value` envelope but **omits** the extended fields (`ltv`, `apr_bps`, `computedAt`,
`reason_codes`, `inputs`, `var`, `concentration`): they are absent, not null. The exact per-tier
shape is the `UnderwriteReport_base`, `_standard` and `_full` schema in **`/docs`**.

Fetch a report again later by id (tier-minimized to the fetching key, ownership-scoped):

```bash
curl -s http://localhost:8090/v1/reports/<report_id> \
  -H "Authorization: Bearer $STANDARD_KEY" | jq
```

---

## Next steps

- **Mode B (Plaid Hosted Link):** `POST /v1/underwrite/plaid-link` mints a hosted link; the report
  is produced asynchronously by the verified webhook and fetched with `GET /v1/reports/:id`. In this
  local copy, `POST /dev/standin/hosted-link/complete` with `{"link_token": "..."}` plays Plaid's
  part and sends the signed webhook.
- **Mode C (delegated):** `POST /v1/underwrite/delegated` pulls holdings server-side from a Plaid
  access token (provenance `connected_12pct`) and returns the report inline. In this local copy,
  try `access-standin-diversified`, `access-standin-covered-call` or `access-standin-naked-call`.
- **Bulk (async):** `POST /v1/underwrite/bulk` enqueues a job (optional `Idempotency-Key` header);
  poll `GET /v1/jobs/:id` for the result. A Mode A call with more than 20 positions is queued the
  same way.
- **Full reference:** browse every endpoint and the per-tier response schemas at **`/docs`**.
