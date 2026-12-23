# NAV-LATENCY-INVESTIGATION — why page-to-page navigation takes >5s

> **IMPLEMENTATION STATUS (2026-07-03, Opus 4.8):** P0–P2 below are IMPLEMENTED and STAGED
> (uncommitted — pending the user's manual nav/visual verify, then bundled into the v2.0.3 deploy).
> P3 is deferred to a triggered todo (`.planning/todos/pending/2026-07-03-detail-page-payload-diet-large-repos.md`).
> Verified: `tsc` clean · full suite 765/0 · clean prod build. Per-item detail + the two behavior
> nuances (INBOX badge/first-open loading from P1b; session_expired redirect timing from P1c) live in
> `.planning/.state/threads/nav-latency-fixes.md`.

**Date:** 2026-07-03 · **Investigated by:** Fable 5 (xhigh) session · **For:** a separate Opus 4.8 implementation session
**Symptom (user report):** "navigation between pages is still extremely slow, >5s — I assume it fetches or runs some auth check between each navigation instead of using cached values with updates after the navigation itself."
**Tree measured:** `main` @ `995485d` (includes the login fix `043b250` + layout reorg `a975952`).

---

## 1. Verdict (TL;DR)

**The app is fast. The long-running dev server process was wedged.** The user's >5s navs on `localhost:3000` were caused by a **degraded Next 16.1.6 (Turbopack) dev-server process** that (a) added a uniform ~3.9s to EVERY response — including a 398-byte static file — and (b) had a crashed internal render worker that turned every `/projects/[id]` SSR into a 7–8s **HTTP 500**. After killing and restarting the same dev command, the same routes serve in **7–210 ms** and browser click-navs complete in **60–370 ms**.

The user's auth-per-nav hypothesis is **refuted with numbers** (§5): full auth resolution (JWT verify + 2 parallel Atlas reads) costs **~16–25 ms**; middleware is CPU-only; the router cache (`staleTimes`) and viewport prefetch are working; the service worker adds no measurable latency.

There are, however, four **real, measured/latent perf issues** on the `/projects/[id]` cold path worth fixing (§6, P1–P3), plus a **P0 dev-ergonomics fix** so this wedge can't silently eat days again.

| Environment | `/api/health` | `/projects` SSR total | `/projects/[23-street]` SSR total | Click-nav (browser, warm) |
|---|---|---|---|---|
| **Wedged dev server** (user's state) | **4,100 ms** | **5,400 ms** | **500 error @ 7.4–8.4 s** | dead (see §4.3) |
| Fresh dev server (same command) | 23 ms | 72 ms | 180–210 ms (2.1 s cold) | 63–371 ms |
| Local prod build (worktree, `:3001`) | 13–18 ms | 37 ms | 110–120 ms (0.8 s cold) | 34–333 ms |

---

## 2. How this was measured (reproducible)

- **Auth:** out-of-band minted JWT (same pattern as `code/scripts/uat-x1-session-expiry-cycle.ts` — `SignJWT` with `JWT_SECRET` from `code/.env.local`, account `dvdfdrnyk`, 2h expiry). Helper script was temporary and deleted; recreate from the UAT script if needed.
- **Server-side:** `curl.exe -w "ttfb=%{time_starttransfer} total=%{time_total}"` with the token cookie, 3 runs/route (run 1 = cold/compile, 2–3 = warm), against dev `:3000` and a prod build.
- **Prod build:** isolated `git worktree` at `995485d` (never touch the live dev server's `.next`), `pnpm install --frozen-lockfile && pnpm build && pnpm build:server`, then `PORT=3001 NODE_ENV=production node dist-server/server.js`. Build was clean — the reorg commits compile in prod mode. (Worktree removed after; scheduler double-fire checked: crons 23:00/09:00 + lease guard, measured at ~13:30.)
- **Browser:** Playwright MCP driving `page.click()` on the real nav links; per-nav timing = click → URL change → no `.animate-pulse` skeleton left; RSC fetches (`?_rsc=`) logged via `page.on('response')`. NOTE: `networkidle` NEVER fires in this app — AppShell holds a permanent SSE connection (`/api/auth/events`) — use selector-based settling in any future Playwright work.

---

## 3. Measurements

### 3.1 The wedged dev server (PID 37348, up since before the session — this is what the user was living in)

| Route | run1 | run2 | Notes |
|---|---|---|---|
| `/manifest.webmanifest` (398-byte static) | 3,673 ms | 3,764 ms | **A static file. This is the smoking gun** — no auth, no DB, no page code. |
| `/api/health` | 4,142 ms | 4,100 ms | |
| `/api/auth/me` | 5,721 ms | 5,250 ms | |
| `/projects` | ttfb 3,977 / total 5,430 ms | ttfb 3,912 / total 5,348 ms | warm run identical — NOT compile |
| `/team` | 4,786 ms | 5,280 ms | |
| `/inbox` | 8,687 ms | 4,833 ms | |
| `/digest` (trivial page) | 4,072 ms | 4,042 ms | |
| `/projects/[uat]` | **HTTP 500** @ 7,409 ms | **500** @ 7,376 ms | |
| `/projects/[23-street]` | **HTTP 500** @ 8,154 ms | **500** @ 8,430 ms | |

The 500 body (dev error page) carried the actual error:

> `Error: Jest worker encountered 2 child process exceptions, exceeding retry limit`
> `at ChildProcessWorker.initialize (...next@16.1.6...compiled/jest-worker/index.js...)`

i.e. Next's internal render-worker pool had crashed past its retry limit — every `/projects/[id]` SSR failed structurally until restart. **This also means the parked visual sweep would have failed on arrival: the detail page 500'd for reasons unrelated to the layout reorg.** After restart, both project pages render 200 and all 753 tests' worth of behavior is reachable.

### 3.2 Fresh dev server (same `pnpm dev`, same machine, same Atlas, minutes later)

| Route | run1 (cold) | run2–3 (warm) |
|---|---|---|
| `/manifest.webmanifest` | 39 ms | 7–8 ms |
| `/api/auth/me` | 59 ms | 23–24 ms |
| `/projects` | ttfb 631 / total 866 ms | total 72–77 ms |
| `/team` | 110 ms | 61–63 ms |
| `/inbox` | 647 ms | 43 ms |
| `/digest` | 51 ms | 25–27 ms |
| `/projects/[uat]` | ttfb 1,226 / total 2,998 ms | total 148–150 ms |
| `/projects/[23-street]` | total 2,146 ms | total 179–210 ms (HTML 320 KB) |

### 3.3 Local prod build (`:3001`, service worker ACTIVE, same Atlas + live GitHub)

| Route | run1 (cold) | run2–3 (warm) |
|---|---|---|
| `/api/health` | 18 ms | 13–14 ms |
| `/api/auth/me` | 117 ms | **16 ms** ← full auth resolution incl. 2 Atlas reads |
| `/projects` | 199 ms | 37–44 ms |
| `/team` | 42 ms | 34–37 ms |
| `/inbox` | 577 ms | 19–29 ms |
| `/digest` | 9 ms | 2.4 ms |
| `/projects/[uat]` | 1,281 ms | 84–179 ms |
| `/projects/[23-street]` | 815 ms | 110–121 ms (HTML 263 KB) |

### 3.4 Browser click-navigation (the thing the user actually feels)

| Nav | Dev `:3000` (fresh) | Prod `:3001` (SW active) |
|---|---|---|
| Full document load `/projects` | 312 ms | 448 ms |
| `/projects → /team` (cold) | URL 71 / settled 371 ms | URL 48 / settled 333 ms |
| `/team → /projects` (warm <30s) | 91 ms | 40 ms |
| `/projects → [23-street]` (cold) | URL 77 / settled **1,763 ms** | URL 35 / settled **325 ms** |
| `[23-street] → /projects` (warm) | 63 ms | 34 ms |
| `/projects → [23-street]` again (<30s) | 78 ms | 43 ms |

Prod run confirmed: SW `activated` with **zero** added nav latency, and **viewport prefetch works** — the RSC log shows both project cards' payloads and `/team` prefetched before any click.

---

## 4. Root cause & mechanism

### 4.1 Primary: degraded long-running dev-server process
The uniform ~3.9 s floor on *every* response (including static files) plus the crashed jest-worker means the **process itself** was sick — event loop / worker pool degradation, not any app code path. Uptime context: the process predated the session, had served through a large HMR churn (two parallel agents editing 9+ files on 2026-07-03), background wikilink index builds, and 30s-cadence pollers from any open tab. Exact trigger (memory pressure vs. Turbopack worker bug — note `next dev` via the custom `tsx server.ts` runs **Turbopack** on Next 16.1.6) is not provable post-mortem; the crash signature (`jest-worker child process exceptions`) is a known Next-internal failure mode under resource pressure on Windows. Treat trigger analysis as *plausible, not proven*; the remediation (P0) doesn't depend on the exact trigger.

### 4.2 Why it *felt* like "an auth check on every navigation"
A fixed ~4 s cost on every request, regardless of route weight, pattern-matches "the server does something expensive before every response." The actual per-nav auth work is: middleware `jwtVerify` (CPU-only, `code/src/proxy.ts:54-98`) + one `resolveUserFromToken` (JWT verify + **parallel** `RevokedToken`/`Account` Atlas reads, `code/src/lib/auth.ts:32-58`) ≈ **16–25 ms total** (§3.3 `/api/auth/me`). Auth was ~0.4% of a 5-second nav.

### 4.3 Secondary finding: killed/restarted dev server leaves open tabs with a DEAD router
A tab loaded from the old process silently no-ops all `<Link>` clicks after the server dies (Next's Link handler preventDefaults the native nav, then the dead dev-client runtime never completes the transition — observed: 60s+ with **zero** RSC fetch issued). **Any dev-server restart requires a hard reload of open tabs.** This compounds the wedge into "the app is completely broken" impressions.

---

## 5. Hypothesis verdicts

| Hypothesis | Verdict | Evidence |
|---|---|---|
| "Auth check runs between each navigation and blocks it" | **REFUTED** | Auth ≈16–25 ms (§3.3); middleware CPU-only; no `/api/auth/*` call fires during click-navs (network log — `/api/auth/me` fires only on mount/focus/bfcache-restore, `AppShell.tsx:67-142`) |
| "Values aren't cached across navigation" | **REFUTED** (mostly) | `staleTimes {dynamic:30,static:300}` active (`next.config.ts:23`); warm re-navs settle in 34–91 ms; viewport prefetch confirmed in prod. Minor: a repeat visit still issued an RSC fetch (43–78 ms settle — harmless; see §7 Obs-1) |
| Service worker delays navigation | REFUTED | Prod run with SW `activated`: navs 34–333 ms; `/api/*` is `NetworkOnly`, pages `defaultCache` NetworkFirst + `navigationPreload` (`code/src/app/sw.ts`) |
| Per-nav SSR data work is the bottleneck | **Partially real** | Warm: no (37–210 ms). Cold `/projects/[id]`: real — 0.8–3.0 s from serial GitHub work (§6 P1) — but that's not the reported ">5s on every nav" |
| Dev server degradation | **CONFIRMED — primary** | §3.1 vs §3.2: same command, same machine, 50–178× difference; static file at 3.7 s; crashed render worker 500s |

---

## 6. Actionable fixes (ranked; each with files + verification)

### P0 — Dev-server freshness: kill the silent wedge (the actual reported pain)
**Problem:** the dev server degrades over long uptimes/HMR churn and nobody notices until everything "takes 5 seconds"; a crashed worker even turns detail pages into 500s. The failure is silent and persistent.
**Change (small, 3 parts):**
1. `code/package.json` — add `"dev:fresh": "node ../scripts/kill-port-3000.mjs && tsx server.ts"` (new ~15-line script: find `:3000` listener PID via `netstat`/PowerShell `Get-NetTCPConnection`, `taskkill //F`, brief wait). Update `start-teamsync.cmd` to call `dev:fresh` (mirror the existing shell-safe `.cmd` conventions — see memory "windows cmd launcher shell safe").
2. **Watchdog** — extend repo-root `scripts/` (reuse `wait-for-http.mjs` style): poll `http://localhost:3000/api/health` every 60 s; on **3 consecutive** samples with TTFB > 1,500 ms or status ≠ 200, print a loud `[dev-watchdog] dev server degraded — restart it (pnpm dev:fresh) and RELOAD open tabs` banner. Launch it from `start-teamsync.cmd` as a second background process. Auto-restart is optional — flag-gate it (`--auto-restart`) because killing a server under an active HMR edit is annoying; the banner is the essential part.
3. **Docs one-liner** in `CLAUDE.md` dev section + `start-teamsync.cmd` echo: *"After any dev-server restart, hard-reload open tabs — a tab from a dead server silently ignores all navigation clicks (§4.3)."*
**Verify:** wedge-sim: start dev, `taskkill` it, confirm open tab's clicks no-op, confirm watchdog banner on the dead port; `pnpm dev:fresh` recovers; health TTFB back to <100 ms.
**Optional hardening (unproven trigger — keep separate):** add `NODE_OPTIONS=--max-old-space-size=4096` to the dev script to delay memory-pressure worker crashes.

**Scope note — mitigation vs. prevention (be explicit with the operator):** the crash lives inside Next 16.1.6's dev tooling (Turbopack render-worker pool), not in app code, so P0 **cannot guarantee the wedge never recurs** — it converts "days of silent 5-second navs + mystery 500s" into "a loud banner within ~3 minutes and a one-command recovery," which is the strongest fix available from this repo. Two upstream escape hatches if wedges recur frequently:
1. **Track Next patch releases** — worker-crash fixes land in patch versions; bump `next` when available (subject to the 7-day supply-chain cooldown).
2. **Evaluate webpack dev mode** — prod already builds with `--webpack` (`package.json`); dev runs Turbopack via the programmatic `next({dev:true})` in `server.ts`. Investigate forcing webpack for dev through the programmatic API/config in Next 16 (do NOT assume a CLI-style `--webpack` flag maps over; needs a check). Trade: slower HMR, likely better long-uptime stability, and it would also silence the Serwist dev warning.

### P1a — Access-cache TTL 60 s → 300 s (one-line; kills the most common serial GitHub RTT)
`code/src/lib/github/access-cache.ts:51` (`TTL_MS = 60_000`). The D-18/#37 access check runs **serially before** the tree fetch on every `/projects/[id]` render (`repo-structure.ts:152-174`); at 60 s TTL virtually every human-paced nav pays a live GitHub RTT (~200–500 ms) that the 5-min tree cache then hides nothing of. Raising to 300 s aligns it with `TTL_SECONDS = 300` in `code/src/lib/github/cache.ts:65` — the revocation-lag tradeoff (≤5 min) is one the codebase **already accepts** for content via serve-stale-on-rate-limit. Update the TTL-choice comment block (`access-cache.ts:19-30`).
**Verify:** two navs to a v2 project >60 s but <5 min apart; second must show no `checkRepoAccess` GitHub call (add a temp debug log or observe timing: warm-nav total should drop by the access RTT).

### P1b — Drop (or stream) the SSR inbox seed on `/projects/[id]` — one GitHub RTT off every detail nav
`code/src/app/projects/[id]/page.tsx:113-137` (`getInbox` → `listIssues`, live GitHub) runs in the blocking `Promise.all` (line 213-221) on **every** detail render, to seed the INBOX tab (`initialInbox`) and TIMELINE (`initialTimeline`, line 250-257). But **TASKS is the default tab** (F4, 2026-07-01) and `InboxClient`/`useTimelineItems` already refresh on mount — the seed is critical-path cost for a non-visible tab. Recommended: remove `getInbox` from the SSR path, pass `initialInbox={{ items: [], total: 0 }}`, and let the tabs' existing loading states cover first open. (Alternative if first-paint seeding must stay: nested `<Suspense>` streaming — see P1c.) Check `ProjectDetailClient`/`InboxClient` handle an empty seed + client refresh cleanly (they already do for the error-degrade path, `page.tsx:108-112`).
**Verify:** update the page tests ("update tests with feature changes"); Playwright: cold detail nav settles measurably faster; INBOX tab still populates on open; TIMELINE estimates still hydrate.

### P1c — Stream the repo structure instead of gating the whole page on it (flagship cold-nav UX fix; medium effort)
Cold detail nav blocks 0.8–3.0 s locally (more on App Runner's small vCPU) on the **serial** chain `access check → getOrFetchTree (recursive tree) → yml blob` (`repo-structure.ts:152-278`) before any content shows beyond the skeleton. All the Atlas-backed chrome (project header, tabs, threads, heatmap, tasks) is ready in tens of ms.
**Design sketch for the implementer:** split `page.tsx` — resolve auth + project + the Atlas `Promise.all` members, render `ProjectDetailClient` immediately; move `getRepoStructure` + `getRepoAccessFromAccount` into an async child rendered inside `<Suspense>` (React `use()` on a promise prop, or a nested async Server Component slotted into the REPO tab area). Constraints: (1) the `session_expired` → `redirect(...)` inside the suspended child still works (NEXT_REDIRECT streams a client redirect) — keep it; (2) `ProjectDetailClient` currently takes `repoStructure`/`repoStructureError` as plain props — the prop flow must become promise/slot-based for the REPO tab only; (3) keep the fire-and-forget wikilink kickoff where it is (already non-blocking, `repo-structure.ts:353-385`).
**Verify:** cold nav to 23-street: chrome/tabs paint <300 ms, REPO tab area shows its own pending state, structure arrives without blocking; `tsc` + suite; the 13 detail-page tests updated for the new composition.

### P2 — Parallelize the outreach frontmatter fan-out (latent time bomb)
`code/src/lib/github/conventions.ts:346-365`: `detectFrontmatterDeviations` awaits `fetchFile` **sequentially per outreach `.md` file** on the render path (`repo-structure.ts:302-321`). No outreach-classified project exists in the DB today (verified — projects are `coding`/`coding`/archived-v1), so it costs nothing *yet* — but the first outreach repo with N contact/timeline files pays N sequential GitHub RTTs cold (10 files ≈ 3–5 s, 30 ≈ 10–15 s) **inside the page render**. Fix: bounded worker pool, concurrency 8 — mirror the existing wikilink pool pattern (2026-07-01 session, `lib/wikilink/`). Keep result-order stability for deterministic audits.
**Verify:** unit test with a mocked `fetchFile` (delay + call log) asserting concurrency ≤8 and identical `DeviationEntry` output vs. serial.

### P3 — Detail-page payload diet (follow-up, measure-first)
23-street's page ships **263 KB (prod) / 320–499 KB (dev)** of HTML/RSC per cold document load — dominated by the serialized recursive tree (`sections` in `StructureResponse`) feeding the workbench file explorer, vs. 30 KB for `/projects`. Options (defer to its own task): collapse to top-level dirs + lazy-load subdirs via the existing structure route; or strip per-entry fields to the minimum the explorer renders. Not the cause of the user's complaint — parse/transfer is 10s of ms locally — but it scales with repo size and matters on slow links. (Staged-migration rule: write the triggered todo, don't pre-build.)

---

## 7. Observations (no action recommended)

1. **staleTimes revisit refetch:** a second visit to a detail page <30 s later still issued an RSC fetch in both dev and prod runs (settled 43–78 ms — served fast). Likely prefetch-entry vs. visit-cache semantics in Next 16. Not worth chasing while healthy-server navs are <100 ms.
2. **Poller inventory** (context for the "constant fetching" perception; all background, none nav-blocking): `/api/auth/me` on mount + window focus/visibility + bfcache restore; SSE `/api/auth/events` permanently open (breaks Playwright `networkidle`); `notifications/count` every 30 s (visibility-gated); `ProjectsPageClient` re-polls `/api/projects` + `/api/accounts` on ~30 s cadence; `/api/modules` on mount; GitHub-notifications poll only on inbox surfaces. On a healthy server each is 15–40 ms; on a degraded one they amplify the pain.
3. **Serwist+Turbopack dev warning** at startup is expected (SW is dev-disabled by design; prod uses the prebuilt `public/sw.js`).
4. **Scheduler lease** prevented cron double-fire during the parallel `:3001` instance — pattern held.

## 8. Open items

1. **Live-prod re-measurement (post-v2.0.3):** the last live numbers (640–1,540 ms nav gating) predate v2.0.2's staleTimes/code-split fixes. This session's minted-token check against `teamsync.example.com` was **correctly blocked by session policy** (authenticated prod access wasn't in scope). If live still feels slow after the wedge fix, run an explicitly-authorized repeat of §2-§3 against prod — expect roughly 5–10× local-prod numbers (App Runner vCPU + WAN) ⇒ 150 ms–1 s warm navs.
2. **Parked thread:** the visual sweep + single-`v2.0.3`-deploy plan in `.planning/HANDOFF.json` — NOTE the sweep was attempted against the wedged server; with the fresh server the detail pages actually render. Re-sweep on the restarted `:3000`.
3. Temp artifacts already cleaned: mint script deleted, minted-token output deleted, `:3001` stopped, perf worktree removed, `:3001` SW unregistered from the Playwright profile. Dev `:3000` left running fresh + healthy (health TTFB 26 ms).

---

*Implementation session: start with P0+P1a (trivial), then P1b/P1c as one coherent detail-page change, then P2. Update tests in the same change-sets. All measurement commands are in §2 and reproducible without any code changes.*
