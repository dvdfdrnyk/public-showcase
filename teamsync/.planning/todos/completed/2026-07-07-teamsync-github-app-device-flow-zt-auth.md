---
title: "TeamSync GitHub App + OAuth device flow — zero-trust auth for the /teamsync:* CLI"
created: 2026-07-07
target_milestone: "post-v2.0.5 (auth maturity upgrade)"
priority: low
trigger: "When the E-11 /teamsync:* CLI outgrows per-developer fine-grained PATs, or when a higher-maturity (zero-trust) auth posture is wanted. Surfaced by the 2026-07-07 CISO review of the E-11 GitHub-API auth decision."
related:
  - .planning/E-11-teamsync-cli-integration-SPEC.md (§2 Auth — the v2.0.5 answer is a fine-grained PAT in GCM)
---

# TeamSync GitHub App + OAuth device flow (zero-trust auth)

The CISO review (2026-07-07) named this the **higher-maturity target** for how the `/teamsync:*` CLI authenticates to GitHub, once it outgrows the per-developer fine-grained-PAT approach shipped in v2.0.5.

**Design (from the CISO appendix):**
- Register one **"TeamSync" GitHub App** in the example-org org with a **single permission — Issues: Read and write**. An org admin installs it on the selected repos → scope is org-controlled at install time, not scattered across many personal tokens.
- Each developer authorizes via **OAuth device flow** (dependency-free: `POST /login/device/code` → show the dev the code → poll `POST /login/oauth/access_token` until approved — plain HTTPS, Node built-ins).
- The dev gets a **user-to-server token** that is (a) bounded to the App's permissions ∩ the dev's own repo access, (b) **short-lived (~8h) with a refresh token**, (c) acts *as the developer* (correct attribution for confirmation-gated comment/close).
- **No long-lived secret at rest** — store only the refresh token in the OS keychain; access tokens stay ephemeral in memory. Revocation is centralized (uninstall the App / revoke authorization → all devs cut at once).

**Why deferred:** requires registering the App, a device-flow implementation, and an org install — heavier than the v2.0.5 "no new server / GitHub-is-the-bus / dep-free" brief. The **fine-grained PAT in GCM** (E-11 SPEC §2) is the right *now* answer; this is the next step.
