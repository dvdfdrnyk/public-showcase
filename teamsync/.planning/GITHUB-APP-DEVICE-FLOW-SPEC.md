# SCOPING SPEC — TeamSync GitHub App + OAuth Device Flow auth

**Status:** Scoping / decision doc (not yet a build contract). Written 2026-07-09.
**Purpose:** Give enough concrete context to decide **defer vs. partial-build vs. full-build** for replacing
the per-developer fine-grained PAT (E-11 SPEC §2) with a **"TeamSync" GitHub App + OAuth device flow** as the
way the `/teamsync:*` CLI authenticates to GitHub Issues.

**Inputs read:**
- CISO design north star — `.planning/todos/pending/2026-07-07-teamsync-github-app-device-flow-zt-auth.md`
- Current answer — `.planning/E-11-teamsync-cli-integration-SPEC.md` §2 (Auth, LOCKED = fine-grained PAT in GCM)
- Current code (READ-ONLY) — the TeamSync CLI's scripts (`gh.cjs`, `setup.cjs`, `tasks-pull.cjs`, `tasks-close.cjs`, `setup.selfcheck.cjs`),
  the TeamSync CLI's setup command doc
- GitHub docs (device flow + user-token expiry/refresh) — verified 2026-07-09, cited in §2.4.

**Binding constraint (repeated up front):** this repo is pnpm-managed with a **7-day dependency cooldown**
(`minimumReleaseAge`, strict). The design **must stay dependency-free** — Node built-ins (`https`,
`child_process`) + the OS credential helper already used by the repo. **No new npm package is proposed or
required.** The device flow is plain HTTPS; refresh-token storage reuses the existing `git credential` path.
This is a hard gate, not a preference.

---

## 1. Current state — how auth works today, and why it's painful

### 1.1 The mechanism (E-11 SPEC §2, LOCKED for v2.0.5)
Every `/teamsync:*` command that touches **GitHub Issues** (the `tasks-pull` SessionStart hook and the
`/teamsync:session-handoff` close loop) authenticates with a **dedicated fine-grained Personal Access Token**:

- Owner = `example-org`; scoped to **only the relevant repos**; permissions = **Issues: Read and write** +
  **Metadata: Read-only** and nothing else; expiry **≤ 90 days**.
- Stored in the **OS credential manager** (Windows Credential Manager / GCM, DPAPI-backed) via
  `git credential approve`, namespaced under username **`teamsync-bot`** so it never clobbers the git-push
  credential (the TeamSync CLI's setup script → `buildApproveInput`/`storeCredential`).
- Retrieved **just-in-time** per invocation via `git credential fill`
  (`gh.cjs` → `fetchCredential`, input `protocol=https\nhost=github.com\nusername=teamsync-bot\n\n`), held in a
  local var, sent as `Authorization: Bearer` to `api.github.com`, never logged, never in argv/URL.

This is a **good, hardened design** for what it is. The pain is not security — it is **operator/user friction
and token lifecycle**.

### 1.2 Why it's painful for non-technical users — the manual steps (from `setup.md` / `setup.cjs guide`)
The current one-time setup, **per developer, per device**, is a browser-plus-terminal ceremony:

1. Open `https://github.com/settings/personal-access-tokens/new`.
2. Pick **Resource owner** = the org (`example-org`) — *and the org must first have enabled fine-grained PATs*.
3. Set **Repository access** → "Only select repositories" → the exact repo(s) `/teamsync` should reach.
4. Set **Permissions → Repository → Issues = Read and write**, **Metadata = Read-only**, nothing else
   (get this wrong → the token silently can't read/close issues).
5. Set **Expiration ≤ 90 days**.
6. **Generate + copy** the token (GitHub shows it exactly once).
7. Switch to **their own terminal** (never the Claude session) and run
   `node the TeamSync CLI's setup script store --target .`, then **paste the secret into a hidden prompt**.
8. The token may then sit **PENDING org-owner approval** before it works at all.
9. Back in Claude, run `setup.cjs verify` and hope it isn't `✗ rejected` (invalid / mis-scoped / still pending).

Cost enumerated:
- **~9 manual steps mixing a GitHub settings UI, precise least-privilege toggles, and a terminal paste** — a
  lot to ask of a non-technical teammate; several steps fail silently if done slightly wrong.
- **Per-developer secret sprawl:** every dev mints their own long-lived (≤90d) secret. Scope is scattered
  across N personal tokens, not controlled centrally.
- **≤90-day expiry treadmill:** each token must be re-minted every quarter, repeating the whole ceremony;
  an expired token surfaces only as a `✗ rejected` at use time.
- **Weak revocation story:** offboarding or a leak means hunting down individual PATs; there is no single
  "cut everyone off" switch.
- **Copy/paste of a live secret** is itself the highest-risk moment of the flow.

---

## 2. Target design — GitHub App + OAuth device flow

### 2.1 Shape (from the CISO todo)
- Register **one "TeamSync" GitHub App** in the `example-org` org with a **single permission — Issues: Read &
  write** (Metadata: Read-only is auto-included). An **org admin installs it on the selected repos**, so scope
  is **org-controlled at install time**, not scattered across personal tokens.
- Each developer authorizes once per device via the **OAuth device flow** — no secret paste, no token minting,
  no permission toggles. They see a short code, open a URL, click Authorize.
- The developer receives a **user-to-server token** that (a) is bounded to the App's permissions ∩ the dev's
  own repo access, (b) is **short-lived (8h) with a refresh token**, (c) **acts as the developer** (correct
  attribution for confirmation-gated comment/close).
- **No long-lived secret at rest:** store **only the refresh token** in the OS keychain; the access token
  stays ephemeral (process-lifetime, in memory). **Revocation is centralized** — uninstall the App or revoke
  the authorization and every dev is cut off at once; offboarding is one action.

### 2.2 Why it materially fixes §1.2
| Pain today (PAT) | Under the GitHub App + device flow |
|---|---|
| ~9-step mint ceremony w/ least-privilege toggles | Dev clicks one code → Authorize. No scopes to set. |
| Per-dev long-lived secrets, scope scattered | One App; scope set **once** at org install; token access = App ∩ user. |
| ≤90-day re-mint treadmill | Access token auto-refreshes (8h); refresh token lasts 6 months and rotates on use. |
| Copy/paste a live secret into a terminal | No secret is ever displayed or pasted. |
| Revocation = hunt down N PATs | Uninstall/revoke once → everyone cut centrally. |
| Org must pre-enable fine-grained PATs + approve each | Org approves the App **once** at install. |

### 2.3 The device-flow handshake (sequence)
```
  Developer's CLI (dep-free HTTPS)                 GitHub (github.com)
  --------------------------------                 -------------------
  1. POST /login/device/code                 ───▶
        client_id=<TeamSync App client_id>
        (Accept: application/json)
                                             ◀───  { device_code, user_code,
                                                     verification_uri, expires_in=900, interval=5 }

  2. Show the developer:
        "Go to https://github.com/login/device
         and enter code:  WDJB-MJHT"
     (dev opens the URL in a browser, signs in, sees the
      TeamSync App + its Issues:R/W request, clicks Authorize)

  3. Poll every `interval` seconds:
     POST /login/oauth/access_token          ───▶
        client_id=<client_id>
        device_code=<device_code>
        grant_type=urn:ietf:params:oauth:grant-type:device_code
        (Accept: application/json)
                                             ◀───  { error: "authorization_pending" }   → wait, retry
                                             ◀───  { error: "slow_down" }                → interval += 5, retry
                                             ◀───  (on approval) { access_token: "ghu_…",
                                                     token_type:"bearer", expires_in:28800,
                                                     refresh_token:"ghr_…",
                                                     refresh_token_expires_in:15897600 }

  4. Persist ONLY the refresh_token (ghr_…) to the OS keychain.
     Use the access_token (ghu_…) in memory for this run; discard on exit.

  --- on any later run, when the 8h access token is gone/expired ---
  5. POST /login/oauth/access_token          ───▶
        client_id=<client_id>
        grant_type=refresh_token
        refresh_token=<stored ghr_…>
        (NO client_secret — not required for device-flow tokens)
        (Accept: application/json)
                                             ◀───  { access_token:"ghu_…"(new),
                                                     refresh_token:"ghr_…"(NEW - rotated), … }
     → overwrite the stored refresh_token with the NEW one (rotation), use the new access token.
```

### 2.4 Verified GitHub technical specifics (docs, 2026-07-09)
All of the following was confirmed against the official GitHub docs. **The design is implementable
dependency-free with Node built-ins (plain HTTPS).** Key facts:

- **Device-code request:** `POST https://github.com/login/device/code`. Required param `client_id`
  (`scope` is optional and effectively unused for a GitHub App — permissions come from the install, not the
  request). Response: `device_code` (40 chars), `user_code` (8 chars w/ hyphen, e.g. `WDJB-MJHT`),
  `verification_uri` = `https://github.com/login/device`, `expires_in` (default **900s / 15 min**),
  `interval` (min seconds between polls, typically **5**).
- **Token poll:** `POST https://github.com/login/oauth/access_token`. Params `client_id`, `device_code`, and
  `grant_type` = **exactly** `urn:ietf:params:oauth:grant-type:device_code`. **No `client_secret`.**
- **Poll error codes:** `authorization_pending` (keep polling), `slow_down` (**add 5s** to interval),
  `expired_token` (device code expired → restart), `access_denied` (user cancelled → stop). Plus request
  errors `unsupported_grant_type`, `incorrect_client_credentials`, `incorrect_device_code`.
- **Success response (with token expiration enabled):** `access_token` (prefix `ghu_`),
  `token_type` = `bearer`, `scope` (empty for a GitHub App), `expires_in` = **28800 (8h)**,
  `refresh_token` (prefix `ghr_`), `refresh_token_expires_in` = **15897600 (6 months)**.
- **Refresh:** `POST https://github.com/login/oauth/access_token` with `client_id`,
  `grant_type` = `refresh_token`, `refresh_token`. **`client_secret` is NOT required when the token was
  generated via the device flow** — this is what lets the whole thing work with **no secret at rest** and
  **no secret embedded in the CLI**. Each refresh **rotates** the refresh token (returns a new `ghr_…`); the
  old one is invalidated.
- **App settings that MUST be on:** (a) **"Enable Device Flow"** in the App settings, or step 1 fails;
  (b) **user-to-server token expiration opted-in** ("Expire user authorization tokens") — *you only receive a
  refresh token if the App has opted into expiring user tokens.* If this is off, GitHub returns a
  **non-expiring** token and **no refresh token**, which silently defeats the entire zero-trust goal.
- **`client_id` is public** — safe to commit into the CLI. **`client_secret` is never needed** for device
  flow or refresh, so it is never generated-into or stored by TeamSync.
- **Endpoints are on `github.com`, not `api.github.com`**, and default to a
  `application/x-www-form-urlencoded` response body — **send `Accept: application/json`** to get JSON.
  (The existing `gh.cjs` hardcodes `hostname:'api.github.com'` + `Accept: application/vnd.github+json`, so the
  auth module needs its own tiny HTTPS-POST-to-`github.com` helper.)
- **Rate limits:** 50 user-code submissions/hour per app; max ten tokens per user/app/scope.

Docs cited:
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps (device flow endpoints/params/errors)
- https://docs.github.com/en/apps/creating-github-apps/writing-code-for-a-github-app/building-a-cli-with-a-github-app (CLI-with-App device-flow tutorial)
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app (device-flow success response fields)
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens (8h/6-month lifetimes, refresh params, `client_secret` not required for device-flow tokens)

---

## 3. Full-build work breakdown

### 3.a Org / operator actions (register + install the App) — see the copy-paste checklist in §6
Registering the **"TeamSync" GitHub App** under the `example-org` org, configured as:
- **Name:** `TeamSync` (globally unique on GitHub; if taken, a variant like `TeamSync 23St` — the chosen name
  is what developers see on the consent screen).
- **Homepage URL:** any valid URL (org/repo URL is fine — required field).
- **Callback URL:** not used by device flow; set a placeholder (e.g. the org URL). No webhook (uncheck Active).
- **Enable Device Flow:** **checked** (mandatory for this design).
- **User-to-server token expiration:** **opted-in / enabled** (the "expire user authorization tokens" setting —
  mandatory; without it there is no refresh token).
- **Permissions → Repository → Issues: Read and write** (Metadata: Read-only auto-included). Nothing else.
- **Where can this App be installed:** "Only on this account" (the `example-org` org).
- **Install** on **Only select repositories → `team-sync`** (+ any other repos `/teamsync` must reach).
- **Do NOT generate/keep a client secret** (not needed; keeping one is needless secret sprawl).

**Values this emits (the unblock):**
- **Client ID** (`Iv1.…` / `Iv23…`) — **public; the one value the CLI needs.** Hand this back.
- App ID, App slug (informational).
- The set of repos the App is installed on (confirm back).

### 3.b Device-flow implementation in the CLI (new module, dep-free)
New module e.g. the TeamSync CLI's GitHub App auth module, Node built-ins only, mirroring `gh.cjs` style:
- A small `httpsPostForm(host, path, params)` helper targeting `github.com`, sending
  `Content-Type: application/x-www-form-urlencoded` + `Accept: application/json`, resolving `{status, json}`
  (never rejects — same discipline as `gh.cjs.githubRequest`). Reuses the 8s timeout pattern.
- `requestDeviceCode(clientId)` → `POST /login/device/code` → `{ device_code, user_code, verification_uri,
  expires_in, interval }`.
- `formatUserPrompt({user_code, verification_uri})` → the pure human string ("Go to … and enter WDJB-MJHT").
- `pollForToken(clientId, deviceCode, {interval, expiresIn, sleep})` → loop `POST /login/oauth/access_token`
  with `grant_type=urn:ietf:params:oauth:grant-type:device_code`; classify each response:
  `authorization_pending` → wait `interval`; `slow_down` → `interval += 5`; `access_denied`/`expired_token` →
  terminal error; success → return the token bundle. Honor `expires_in` as an overall deadline.
- `refreshAccessToken(clientId, refreshToken)` → `POST /login/oauth/access_token` with
  `grant_type=refresh_token` (no client_secret) → new `{access_token, expires_in, refresh_token, …}`.
- A `classifyPollResponse(json)` pure function (the branch logic) — the unit-test seam.
- `clientId` comes from a constant filled in after registration, overridable by `TEAMSYNC_APP_CLIENT_ID` env
  (lets the module be built + unit-tested **now** with a placeholder, and lets a fork point at its own App).

### 3.c Token storage + refresh (refresh token only in keychain; access token ephemeral)
- **Reuse the existing OS-keychain path** — no new dependency. Store the **refresh token** via
  `git credential approve` under a **distinct username namespace** (e.g.
  `protocol=https\nhost=github.com\nusername=teamsync-app-refresh\npassword=<ghr_…>\n\n`) and read it back via
  `git credential fill` — exactly the proven `setup.cjs`/`gh.cjs` mechanism, just a new username. GCM/DPAPI on
  Windows; osxkeychain / libsecret elsewhere.
- **`getAccessToken(root)` orchestrator:** read the stored refresh token → `refreshAccessToken(clientId, rt)`
  → **persist the rotated refresh token back** (critical: rotation invalidates the old one) → return the fresh
  access token held in a local var. Never write the access token to disk.
- No refresh token configured → return `''` so callers degrade gracefully (identical contract to today's
  `fetchCredential('')`).
- **Rotation persistence is mandatory and atomic** — write the new `ghr_…` before using the access token; if
  the write fails, surface it (a lost rotation = forced re-auth next run).

### 3.d `setup.cjs` / `setup.md` rework
- Replace the PAT mint ceremony with an **`authorize`** verb: `node setup.cjs authorize --target .` →
  `requestDeviceCode` → print `formatUserPrompt` → `pollForToken` → store the refresh token (§3.c) → run the
  existing `verify`. **The agent CAN run this** (unlike `store`, there is no secret to keep out of the
  transcript — the `user_code` is not a secret and the token never appears on screen). This removes the
  awkward "run it in your own terminal" hop.
- **Keep `verify` essentially as-is** — it already does `GET /user` + list-open-issues read-only and prints
  login + issue count; point it at `getAccessToken` instead of `fetchCredential`. Its diagnostics must gain an
  **"App not installed on this repo"** case (see §5 risk 2): a valid token that 404/403s on the repo means the
  org admin hasn't installed the App there.
- `setup.md` rewritten to describe the device-flow authorize (one code, one click), drop the least-privilege
  toggle checklist, and reference the operator checklist (§6). The concrete `client_id` + install link are
  filled in once the operator hands them back.
- Update `TEAMSYNC_MANIFEST` in `setup.cjs` to ship the new `gh-app-auth.cjs` + its selfcheck.

### 3.e How `tasks-pull.cjs` / `tasks-close.cjs` consume the new token
- Both currently call `gh.fetchCredential(root)` then pass the token to `gh.listOpenIssues` /
  `gh.githubRequest` as `Authorization: Bearer`. **A user-to-server `ghu_…` token is a drop-in Bearer** — the
  REST client (`gh.cjs`) needs **no change**.
- The only change: swap `fetchCredential(root)` → `await getAccessToken(root)` (the refresh-on-use
  orchestrator). Both call sites already `await`, so this is minimal. The "no credential → exit 0, one-line
  nudge" degrade path is preserved (nudge text updated: "run `/teamsync:setup authorize`").
- The `--fixture` offline paths are unaffected (they never touch auth).

### 3.f Migration / back-compat
- **Dual-path during transition.** `getAccessToken` first tries the App refresh token; if none is configured,
  **fall back to the legacy `teamsync-bot` PAT** via the existing `fetchCredential`. This lets already-set-up
  developers keep working while the App is rolled out — no flag day.
- Once the App is installed and every active dev has run `authorize`, **deprecate the PAT path**: the operator
  revokes the org's fine-grained PATs, and a later cleanup removes the fallback. Track this as a triggered
  todo (resurfaces when the App is live + team re-authorized).
- `verify` should report **which** credential answered (App vs. legacy PAT) so the cutover is observable.

### 3.g Tests / selfchecks
- **New `gh-app-auth.selfcheck.cjs`** (mirrors `setup.selfcheck.cjs`, dep-free, no network, no real token):
  - `classifyPollResponse` covers every branch (`authorization_pending`, `slow_down`, `access_denied`,
    `expired_token`, success, unknown-error).
  - `pollForToken` against an **injected fake transport + fake `sleep`**: asserts it waits on pending, bumps
    interval by 5 on `slow_down`, returns the bundle on success, and errors on expiry/denied — no network.
  - `formatUserPrompt` renders the code + URL; asserts the **refresh/access tokens never appear** in any
    rendered/log string (parallels the existing "never leaks a token field" test).
  - Refresh-rotation logic: given a refresh response, asserts the **new** refresh token is what gets persisted.
- **Update `setup.selfcheck.cjs`:** replace PAT-guide assertions with `authorize`-flow assertions; keep the
  `verify`-formatting and install-manifest tests; assert the manifest now ships `gh-app-auth.cjs`.
- Per project rule ("update tests with feature changes"), all test changes land **in the same change**
  as the behavior change.
- Live/e2e verification (real authorize in a browser + real Issues read/close as the developer) is the one
  thing that **cannot** be selfcheck'd offline — it is operator-gated (see §4).

---

## 4. Buildable-now vs. blocked

### Buildable + testable NOW (no operator dependency, ~70% of the code)
Everything that does not require a real `client_id` or a live install can be written **and unit-tested today**,
using a placeholder `client_id` (env/param) and injected fake HTTP + fake sleep:
- `gh-app-auth.cjs` in full: `httpsPostForm`, `requestDeviceCode`, `pollForToken` (interval/`slow_down`/expiry
  handling), `refreshAccessToken`, `classifyPollResponse`, `formatUserPrompt`.
- Refresh-token **rotation-persist** logic and the `getAccessToken` orchestrator (fake credential I/O).
- Refresh-token keychain store/read (reusing `git credential`, testable in a temp dir like the existing
  `installBundle` test).
- `setup.cjs` `authorize` verb wiring + `setup.md` prose (with `client_id` left as a placeholder/env).
- The `tasks-pull`/`tasks-close` one-line swap to `getAccessToken`, with the **legacy-PAT fallback** so nothing
  regresses before the App exists.
- All selfchecks in §3.g.

### BLOCKED until the operator acts (the unblock is small)
- **The real `client_id`.** Registering the App is the single gate — until then, code runs against a
  placeholder and can't do a real handshake.
- **The App being installed on the target repo(s)** in `example-org` — without it, `authorize` may succeed but
  Issues API calls 403/404 (token has no repo to act on).
- **Confirming "Enable Device Flow" + token-expiration-opt-in are actually set** — these govern whether the
  handshake works at all and whether a refresh token is issued.
- **Any live / e2e verification** (browser authorize; real read + confirmation-gated close as the developer) —
  needs both the `client_id` and the install. This is the "route parity, exercised live" step
  ("verify route parity not just build") and cannot be faked.
- **Team cutover + PAT revocation** — organizational, after the App is live and devs have re-authorized.

---

## 5. Effort, risks, open questions

### Effort (rough)
- **Code: Medium T-shirt / ~2 GSD plans.**
  - Plan 1 — `gh-app-auth.cjs` device-flow + refresh module + `gh-app-auth.selfcheck.cjs` (self-contained,
    offline, the bulk of the logic). Comparable in size to the existing `gh.cjs`.
  - Plan 2 — rewire: `setup.cjs authorize` + `setup.md`, `verify` diagnostics, `tasks-pull`/`tasks-close`
    swap, dual-path migration, manifest + `setup.selfcheck` updates.
  - Plus a short **operator-gated live-verification pass** (not a plan's worth of code — a checklist run once
    the App exists).
- **Operator: ~15 minutes** (register + install + hand back the `client_id`).

### Risks
1. **Refresh-token rotation + concurrency (biggest engineering risk).** GitHub **rotates** the refresh token on
   every refresh and invalidates the old one. Since each hook/command is a separate short-lived process,
   "access token ephemeral in memory" implies a refresh (and a rotation write) on essentially every run. Two
   concurrent processes in the same repo (e.g. two Claude sessions, or the SessionStart hook racing a manual
   command) can each refresh, and the first rotation invalidates the second's token → a spurious "please
   re-authorize." **Mitigation options to decide (see open questions):** (a) an advisory lock file around the
   refresh+persist; (b) cache the access token + its expiry in the keychain and only refresh within N minutes
   of expiry (fewer rotations, but the access token is then at rest — a slight relaxation of the CISO "in
   memory only" wording, though still DPAPI-protected).
2. **App-not-installed-on-repo is a confusing failure.** A dev can authorize the App org-wide yet still 403/404
   on a repo the admin never installed it on. `verify` must diagnose this explicitly, or it reads as "my auth
   is broken."
3. **Token-expiration opt-out silently defeats the design.** If the operator opts *out* of user-token
   expiration, GitHub issues a **non-expiring** token with **no refresh token** — the opposite of the ZT goal,
   and the CLI's refresh path would have nothing to store. The checklist calls this out; `verify` should warn
   if a token bundle arrives without a `refresh_token`.
4. **App name uniqueness.** "TeamSync" may be globally taken; a variant name changes what devs see on consent.
5. **Team cutover cost.** Every developer must re-authorize on every device; the dual-path (§3.f) is what keeps
   this from being a flag day.
6. **Keychain portability.** Windows/GCM is proven here; the `git credential` path should behave the same on
   macOS/Linux helpers, but confirm on each dev platform actually in use.

### Open questions
- **Q1 (refresh churn strategy):** faithful "refresh every run + rotate" (risk 1a) vs. "cache access token to
  keychain, refresh near expiry" (risk 1b)? Recommend starting with **1a + an advisory lock**; fall back to 1b
  only if concurrency pain shows up.
- **Q2 (namespace):** store the refresh token under `username=teamsync-app-refresh` on `host=github.com`
  (proposed) — confirm no interaction with GCM's github.com provider (the existing `teamsync-bot` precedent
  says it's fine).
- **Q3 (PAT sunset):** hard cutover (remove PAT fallback in the same milestone) vs. leave the dual-path for a
  release? Recommend dual-path for one release, then a triggered cleanup.
- **Q4 (multi-repo installs):** if `/teamsync` should reach several repos, the App must be installed on each —
  is that list stable, or does `verify` need to enumerate installed repos?

---

## 6. Operator checklist (copy-paste for the example-org org admin)

> Goal: register + install the **TeamSync** GitHub App and hand back one public value (`client_id`).
> Est. 15 minutes. You will NOT need to share any secret.

```
[ ] 1. As a example-org org owner, go to:
       https://github.com/organizations/example-org/settings/apps  →  "New GitHub App"

[ ] 2. Basics
       • GitHub App name ......... TeamSync   (if taken, use "TeamSync 23St")
       • Homepage URL ............ https://github.com/example-org  (any valid URL)
       • Callback URL ............ https://github.com/example-org  (placeholder; device flow ignores it)
       • Webhook → Active ........ UNCHECK (no webhook needed)

[ ] 3. Enable Device Flow ......... CHECK THIS BOX   (required — the CLI can't start without it)

[ ] 4. Permissions → Repository permissions
       • Issues .................. Read and write
       • Metadata ................ Read-only  (auto-selected; leave it)
       • (everything else ........ No access — least privilege)

[ ] 5. User-to-server token expiration
       • "Expire user authorization tokens" .... ENABLED / opted-IN
         (Required. If this is off, developers get a non-expiring token and NO refresh
          token, which defeats the whole point. New apps default to ENABLED — confirm it.)

[ ] 6. Where can this GitHub App be installed?
       • "Only on this account"  (the example-org org)

[ ] 7. Do NOT create a client secret. (Device flow never uses one; skip/ignore it.)

[ ] 8. Click "Create GitHub App".

[ ] 9. Install it: on the new App's page → "Install App" → example-org →
       "Only select repositories" → select:  team-sync   (+ any other repos /teamsync should reach)
       → Install.

[ ] 10. Hand back to the build:
        • Client ID .............. Iv23…  (PUBLIC — safe to paste/commit; the one value the CLI needs)
        • App ID ................. (informational)
        • Installed repos ........ team-sync (+ any others you added in step 9)
```

Once these values are in hand, the offline-built device-flow module (§4) can be pointed at the real
`client_id`, live-verified against the installed repo(s), and the team can re-authorize via
`/teamsync:setup authorize`.

---

## 7. Recommendation (for the defer-vs-build decision)
The PAT-in-GCM path is the correct **now** answer (E-11 SPEC §2) and this todo is explicitly **low-priority /
post-v2.0.5**. ~70% of the App design is buildable + selfcheck'd **offline today**, but **none of it can be
live-verified, wired as the real auth path, or shipped to the team until the operator registers + installs the
App** — and building unverifiable, un-cutover-able auth code invites bit-rot.

**Recommended:** **Defer the cutover, but if the operator will spend ~15 min registering + installing the App
this milestone, green-light the partial build** (the dep-free `gh-app-auth.cjs` module + selfchecks + a
non-breaking dual-path swap) so only live verification + team re-auth remain gated — otherwise **defer the
whole item** rather than build auth code that can't yet become the real path.
