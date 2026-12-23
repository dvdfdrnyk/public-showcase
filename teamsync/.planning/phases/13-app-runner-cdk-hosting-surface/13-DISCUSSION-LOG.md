# Phase 13: App Runner CDK + Hosting Surface - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `13-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 13-app-runner-cdk-hosting-surface
**Areas discussed:** #1 CDK stack location, #2 Build + deploy pipeline (ECR + auto-deploy), #4 App Runner instance scaling + cost monitoring

**Areas at Claude's discretion (not discussed):** #3 Atlas IP allowlist setup mechanism, #5 ACM cert + DNS validation flow

---

## Area #1 — CDK Stack Location

**Initial selection (gray-area pick):** Locked the `infra/` at project root recommendation (parallel to `code/`, matching Standard Card's `23-street/infra/` layout). CDK deps isolated from app deps.

**Sub-decision asked:** Single stack vs split-by-concern (3 stacks) vs two-stack middle-ground (foundation + app)?

| Option | Description | Selected |
|--------|-------------|----------|
| Single stack `TeamSync-app` | ONE stack contains: ECR, App Runner, IAM, ACM, Atlas user. Simplest deploys (`cdk deploy TeamSync-app`). Cons: every update redeploys everything; bigger blast radius. | |
| Split: TeamSync-network + TeamSync-data + TeamSync-app | Three stacks. Cleaner separation; smaller per-change blast radius. Matches Standard Card stack-splitting. Cons: 3x setup overhead; cross-stack refs; overkill for v2.0 scope. | |
| Two stacks: TeamSync-foundation + TeamSync-app | Foundation: ECR + ACM + Atlas user + IAM (rare changes). App: App Runner service (frequent redeploys). Pros: separates rare-change from frequent-change. Cons: some cross-stack ref boilerplate. | ✓ |

**User's choice:** Option 3 (two stacks).

**Notes:** Middle-ground choice. Foundation rarely changes (ACM auto-renews; IAM stable); App redeploys with every v2.0.x tag. Phases 14 + 15 extend these same two stacks — Phase 14 adds Secrets Manager grants + SES IAM into foundation; Phase 15 adds CloudWatch metric filter + scheduler SNS alarm into app. NO third stack should be introduced. Captured in CONTEXT.md D-01 + D-02 + Specifics.

---

## Area #2 — Build + Deploy Pipeline

**Initial selection (gray-area pick):** Locked the GitHub Actions + OIDC recommendation. Workflow triggers a build → ECR push → App Runner auto-deploy via `AutoDeploymentsEnabled = true` on the `:latest` tag.

**Sub-decision asked:** Auto-deploy on every main push vs tag-only vs manual approval gate?

| Option | Description | Selected |
|--------|-------------|----------|
| Continuous — every push to main auto-deploys | Push to main → build → ECR push → App Runner picks up `:latest`. Fast iteration. Trust gate = PR review. Health-check rollback catches startup-broken images. Cons: every commit deploys; no staging buffer. | |
| Tag-only — push triggers build only when commit is tagged `v2.0.x` | Builds + ECR push only on tagged releases. Regular pushes don't deploy. Cleaner release cadence; explicit "I'm shipping this" moment. Cons: requires tag-and-push workflow discipline. | ✓ |
| Manual approval gate | Builds + pushes on every main push, but App Runner deploy step pauses for GH Environment approval. Safest; most friction. Best for multi-person team. | |

**User's choice:** Option 2 (tag-only) for v2.0, with option 3 (manual approval gate) noted as v2.1+ upgrade trigger.

**Notes:** User direction: "commits should not run the risk of breaking the app." Tag-only forces explicit `git tag v2.0.X && git push --tags` for every release — friction-as-safety pattern. Manual approval gate becomes meaningful when team grows beyond solo dev (multiple reviewers add real value); overkill in v2.0 cutover. Captured in CONTEXT.md D-03..D-06.

OIDC trust policy scoping: role assumable only from `repo:example-org/team-sync:ref:refs/tags/v2.0.*` — combined with workflow filter, defense-in-depth against compromised actions on other branches/repos.

---

## Area #4 — App Runner Instance Scaling + Cost Monitoring

**Initial selection (gray-area pick):** Locked the `min=1, max=1` always-on recommendation. Cron jobs decided it — scale-to-zero would miss daily firings if no HTTP traffic at scheduled times.

**Sub-decision asked:** Cost monitoring — single billing alarm at $75/mo (50% over expected) vs per-service alarms vs defer to Phase 15?

| Option | Description | Selected |
|--------|-------------|----------|
| Add billing alarm: $75/mo threshold | Single CloudWatch alarm on total `AWS/Billing EstimatedCharges` at $75 (50% over $50 target). Catches unexpected spikes early. | |
| Add billing alarm AND per-service alarms (App Runner, ECR, SES) | Total alarm + per-service alarms for forensic isolation. More setup. Better for compliance / SOC 2 evidence. | ✓ |
| Defer cost monitoring to Phase 15 | Phase 13 ships hosting only; alarms land alongside scheduler observability in Phase 15. Keeps Phase 13 tight. Risk: first weeks of v2.0 deploy have no cost visibility. | |

**User's choice:** Option 2 (per-service + total), with multi-tier billing threshold expansion: "add billing alarms at multiple points relative to the expected budget, not just over: 50%, 75%, 90%, 95%, 100% for under budget; then 110%, 125%, and 150% for over budget."

**Notes:** Final design has 8 billing-threshold alarms on total spend (5 under-budget milestones for burn-rate tracking + 3 over-budget escalations) PLUS per-service alarms on App Runner / ECR / SES (SES alarm pre-configured but only fires after Phase 14 ships SES). Total monthly target anchor: $50/mo (mid-high of C-10's $25-50/mo accepted range; conservative). Researcher should confirm anchor against current App Runner pricing at plan-phase; if observed steady-state differs materially, shift all 8 thresholds proportionally — the structure stays.

Under-budget tiers route to a `cost-info` SNS topic that just logs (informational); over-budget tiers route to a `cost-warn` SNS topic with email subscription. Captured in CONTEXT.md D-07..D-10.

Per HANDOFF, `IamUserAccessToBilling=ALLOW` is already set on the new team-sync account, so non-root IAM (IdC `<idc-user>`) can read billing data + create CloudWatch billing alarms. No root-user action needed.

---

## Claude's Discretion (defaults locked without discussion)

### #3 — Atlas IP allowlist setup mechanism
- Manual one-time toggle in Atlas UI to `0.0.0.0/0` at PC-02 deploy
- Captured as runbook step in Phase 13 plan
- Programmatic via CDK custom resource (Atlas API key is pre-staged) flagged as v2.X polish trigger

### #5 — ACM cert + DNS validation flow
- App Runner custom-domain auto-validation flow with manual GoDaddy CNAME copy/paste
- 2 manual CNAME insertion steps (1 for ACM cert validation + 1 for App Runner domain association)
- Pure DNS — no Route 53 needed; consistent with the deferred Route 53 cutover TODO

### #14 — ECR image scanning
- `ImageScanningConfiguration.ScanOnPush = true` (ECR basic scanning, free)
- No auto-rejection gate in v2.0 (vulnerability-gate deferred to v2.X CISO review pass)

### #15 — IAM role layout
- 3 roles in TeamSync-foundation: AppRunnerInstanceRole (runtime), AppRunnerAccessRole (ECR pull), GHActionsDeployRole (OIDC trust)
- Phase 14 extends AppRunnerInstanceRole with Secrets Manager grants (no new role)

---

## Deferred Ideas

- **Manual approval gate for deploys** — v2.1+ trigger when team grows beyond solo dev
- **Programmatic Atlas IP allowlist via CDK custom resource** — v2.X polish trigger (API key pre-staged; just implementation deferred)
- **ECR vulnerability gate** — v2.X CISO review pass (paired with Phase 10 D-17 branch-protection enforcement)
- **App Runner VPC connector + NAT for static egress IP** (C-02 v2.3+ trigger) — replaces Atlas 0.0.0.0/0 with NAT-IP-only allowlist; or PrivateLink (~$60/mo)
- **EventBridge cron migration** (C-01/C-09 v2.3+ trigger) — replaces node-cron with EventBridge rules; lifts the `min=max=1` scaling constraint

### Cross-phase prereqs noted for downstream
- **Phase 14 SEC-01:** stage `teamsync/github-oauth-enc-key` (carry-forward from Phase 10 D-19) — NOT a Phase 13 responsibility but the plan-phase researcher for Phase 14 needs this on their list
- **Phase 15 OBS-02:** CloudWatch Logs metric filter on `[scheduler] Firing X` pattern + 25hr-absent SNS alarm — Phase 13's billing SNS topic is INDEPENDENT of Phase 15's scheduler SNS topic (different escalation paths; don't consolidate)

---

*Phase: 13-app-runner-cdk-hosting-surface*
*Discussion logged: 2026-05-21*
