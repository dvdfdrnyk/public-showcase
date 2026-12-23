# Phase 5: IBKR Custodial Accounts — Context

**Gathered:** 2026-03-24
**Updated:** 2026-03-30
**Status:** Ready — all decisions complete

<domain>
## Phase Boundary

Integrate with the IBKR Web API to programmatically create a custodial sub-account for each user. This account serves as the collateral custody destination — the receiving account for ACATS transfers when a user's debt ratio reaches the liquidation threshold. Phase 5 also provisions the EC2 infrastructure for the IBKR TWS Gateway, even though TWS trading functionality (anti-positions, real-time monitoring) is used in later phases.

**What this phase delivers:**
- IBKR Web API integration (OAuth 2.0 with RSA `private_key_jwt`)
- User KYC data collection endpoint (legal name, DOB, SSN, address, phone) — used by IBKR now, the issuing bank and Persona in v2
- Per-user custodial sub-account creation via programmatic API
- Account status tracking (pending → active → failed) surfaced to the user
- ACATS receiving account data stored (receiving account number, IBKR DTC `0534`)
- EC2 TWS Gateway provisioned with IB Gateway + IBC (ready for Phase 6 real-time use)
- IBKR error handling, exponential backoff retry, and status polling
- Demo/real account branching: demo accounts return pre-seeded IBKR status

**What this phase does NOT deliver:**
- TWS trading (anti-positions) — Phase 6+
- Real-time market data streaming — Phase 6
- ACATS transfer execution — Liquidation Engine (v2)
- Position monitoring — Phase 6
- Persona KYC identity verification — v2 (Phase 5 collects KYC data; Persona verification is post-funding)
- Issuing-bank account creation — v2 (Phase 5 structures data for reuse when the issuing bank is activated)
- User notifications on IBKR events — Phase 5 stores state; notification service is Phase 5+

**Dependency:** Requires Phase 3 (user profile with basic auth). Can run in parallel with Phase 4.

</domain>

<blockers>
## CRITICAL BLOCKERS — Phase 5 Cannot Proceed Without These

### BLOCKER 1: IBKR Account Type Decision (OQ-01)

The platform must choose between Financial Advisor (FA) account and Introducing Broker (IB) account. The API integration is ~90% the same either way, so Phase 5 can be **planned** with both paths documented. However, Phase 5 **production execution** waits on the master account being set up under the chosen type.

The account type is a business decision, not a developer decision.

See D-01 for full comparison.

### BLOCKER 2: IBKR API Onboarding (OQ-02)

API access goes through IBKR's API onboarding (approval, then RSA key registration per D-03). See `phase_1_ibkr_subaccount_creation.md` §3.1 for the required information.

</blockers>

<decisions>
## Implementation Decisions

### IBKR Account Structure — Critical Prerequisite

This is the highest-risk item in the entire Phase 1 stack. **Standard retail accounts cannot create sub-accounts via API.** The platform must operate under an FA (Financial Advisor) or IB (Introducing Broker) master account structure.

- **D-01:** The plan covers both account-type paths, so the integration does not depend on which one is chosen.

**Account type comparison:**

| Type | Registration | Best For | The Standard Fit |
|------|-------------|----------|-----------------|
| **FA (Financial Advisor)** | SEC-registered RIA or state-registered advisor | Asset managers with discretionary authority | ✓ Needed: discretionary authority required for automated liquidation hedge |
| **IB Fully-Disclosed (FD)** | FINRA broker-dealer | Platforms introducing clients to IBKR execution | ✗ Breaks Standard brand: users see IBKR branding |
| **IB Non-Disclosed (ND)** | FINRA broker-dealer | Platforms owning full client relationship + KYC | ✓ Best product fit |

- **D-01-Note:** Both paths require discretionary authority per the liquidation model.
- **D-01-API-impact:** The IBKR Web API integration code is ~90% identical between FA and IB ND. The difference is master account configuration during onboarding, not the API calls themselves. Phase 5 plans document both paths; the branching point is the master account application step.
- **D-01-Flag:** Application must be submitted on Day 1 of the project (10–21 week onboarding timeline). See `phase_1_ibkr_subaccount_creation.md` §1.

### IBKR API Authentication

Per `phase_1_ibkr_subaccount_creation.md` §4:

- **D-02:** OAuth 2.0 using `private_key_jwt` (RSA key pair, 2048-bit minimum). IBKR does not use standard username/password OAuth — it requires RSA private key signing of JWTs.
- **D-03:** RSA key pair generated once, public key submitted to IBKR during onboarding. Private key stored in AWS Secrets Manager: `23-street/{env}/ibkr/rsa_private_key`.
- **D-04:** OAuth token flow: generate signed JWT assertion → POST to IBKR token endpoint → receive access token + refresh token. Tokens stored in Secrets Manager with automatic refresh logic. On token expiry: auto-refresh using stored refresh token. If refresh fails: log error and alert ops team.

### User KYC Data Collection

Phase 5 introduces user KYC data collection — this data is used by IBKR account creation now, and will be consumed by Persona (v2) and the issuing bank (v2) without modification.

- **D-13:** `PATCH /profile/kyc-info` lives in **UserModule** (not IbkrModule). Rationale: KYC data is user profile data consumed by multiple downstream services (IBKR, Persona, the issuing bank). UserModule owns all user data; IbkrModule owns IBKR integration.
- **D-14:** Zod validation runs at the API layer before any storage. Format validation: SSN (9 digits), DOB (must be 18+, valid date), US address (state from allowed list, zip 5 or 9 digits). Invalid data is rejected with a 400 + field-level error before being sent to IBKR.
- **D-15:** KYC data stored in a dedicated `sensitive_user_profile` table with column-level KMS encryption. SSN/id_number is never stored in the main `users` table. Access is restricted by IAM to services that explicitly need it.

**`sensitive_user_profile` table:**
```
sensitive_user_profile:
  id                  UUID PK
  user_id             UUID FK → users.id (unique)
  legal_first_name    VARCHAR
  legal_last_name     VARCHAR
  date_of_birth       DATE
  id_type             ENUM: ssn | itin | passport  (v1: ssn only; field exists for v2 international)
  id_number           VARCHAR (KMS encrypted at column level)
  street              VARCHAR
  city                VARCHAR
  state               CHAR(2)
  zip                 VARCHAR(10)
  country             CHAR(2) DEFAULT 'US'
  phone_number        VARCHAR
  phone_verified      BOOLEAN DEFAULT false
  kyc_submitted_at    TIMESTAMP
  created_at          TIMESTAMP
  updated_at          TIMESTAMP
```

### User Onboarding Status Machine

- **D-16:** `users.onboarding_status` is a linear state machine for v1 MVP:

```
waitlist_pending
    → account_created        (Phase 3: email/password signup complete)
        → kyc_data_submitted (Phase 5: PATCH /profile/kyc-info complete)
            → ibkr_pending   (Phase 5: account creation submitted to IBKR)
                → active     (Phase 5: IBKR account approved and active)
                → ibkr_failed (Phase 5: IBKR rejected the application)
```

- **D-16-Rejection:** `users.onboarding_status = 'ibkr_failed'` is a top-level state. The `ibkr_accounts.status = 'rejected'` + `rejection_reason` field holds the detailed reason. Users table reflects the funnel state; ibkr_accounts table provides the specifics.
- **D-16-Post-MVP upgrade:** Move to parallel states (profile_complete + ibkr_status + kyc_verification_status) when v2's Persona + issuing-bank multi-service onboarding is built.

### Custodial Account Creation Flow

Per `phase_1_tech_flow.md` §4 (IBKR Account Creation Flow):

**Trigger:** User submits complete KYC data via `PATCH /profile/kyc-info`. UserModule directly calls `ibkrService.createAccount(userId)` (MVP). Post-MVP: EventEmitter async pattern with flow tracing.

**Data required from user profile (from sensitive_user_profile):**
- Full legal name (first + last — must match government ID exactly)
- Date of birth
- SSN/Tax ID (id_type + id_number)
- US residential address
- Phone number

**Account configuration:**
```
Account type:    Custodial / FA Sub-account (managed by 23-street platform)
Base currency:   USD
Trading perms:   Stocks, ETFs, Options (required for anti-positions in Phase 6+)
Margin:          Enabled (required for short positions in liquidation hedge)
```

- **D-05:** Custodial account creation is initiated programmatically via IBKR Web API Account Management (DAM). The API call submits an account application with user profile data. IBKR then performs compliance checks (typically 1–5 business days for sub-accounts under an approved FA/IB master).
- **D-06:** Account status polling: EventBridge Scheduler → Lambda fires every 4 hours. For each `ibkr_accounts` record with `status = 'pending_review'`, calls IBKR status endpoint and updates the record. The user can trigger an immediate status check via `GET /ibkr/account/status-poll`.

### Account Status Tracking

**`ibkr_accounts` table (updated):**
```
ibkr_accounts:
  id                  UUID PK
  user_id             UUID FK → users.id (unique — one IBKR account per user)
  ibkr_account_id     VARCHAR (IBKR-assigned, e.g. U1234567 sub-account)
  status              ENUM: pending_application | pending_review | active | rejected | suspended
  application_submitted_at TIMESTAMP
  activated_at        TIMESTAMP (nullable)
  rejection_reason    TEXT (nullable)
  oauth_token_key     VARCHAR (pointer to Secrets Manager key, not the token itself)
  created_at          TIMESTAMP
  updated_at          TIMESTAMP
```

- **D-07:** User-facing status messages:
  - `pending_application` → "We're setting up your collateral account."
  - `pending_review` → "Your account is under review. This typically takes 1–5 business days."
  - `active` → "Your collateral account is ready."
  - `rejected` → "We were unable to open your collateral account. Please contact support."

### Demo / Real Account Split

- **D-17:** Demo accounts (`users.account_type = 'demo'`, already in AUTH-05 schema) return pre-seeded IBKR data. All endpoints exist and function normally — the `account_type` flag routes execution inside service methods.
- **D-17-Demo data:** Demo ibkr_accounts record: `status = 'active'`, `ibkr_account_id = 'DEMO-U0000001'`, `activated_at = seeded date`. No real IBKR API calls are made for demo accounts.
- **D-17-Post-MVP:** When Phase 6 activates live trading, the demo routing stays in place. Investor demos always use demo accounts regardless of production readiness.

### ACATS Receiving Account Data

- **D-08:** Once an IBKR account is active, store the receiving-side ACATS identifiers. These are used when a liquidation transfer is initiated.
- **D-08-Data stored:**
  - `ibkr_accounts.ibkr_account_id` — the receiving account number for ACATS
  - IBKR's DTC participant number is always **"0534"** (fixed constant, per `phase_1_tech_flow.md` §4.4)

### EC2 TWS Gateway (Phase 5 Provisions, Phase 6 Uses)

Per `aws_hosting_architecture.md` §EC2 for IBKR TWS Gateway:

- **D-09:** EC2 instance provisioned in Phase 5 with IB Gateway and IBC (IB Controller) installed. The gateway is kept alive and connected to IBKR, but Phase 6 is the first phase to actually send it trading commands.
- **D-09-Spec:**
  - Instance type: `t3.large` (minimum) — TWS + IBC require ~3–4 GB RAM
  - AMI: Ubuntu 22.04 LTS
  - Storage: 50 GB gp3 EBS
  - Subnet: Private (IBKR) subnet — `10.0.30.0/24` (dedicated per VPC design)
  - Auto-Recovery enabled (automatic restoration on hardware failure)
  - HA standby: single primary for MVP (see D-09-HA)

- **D-09-HA (High Availability):**
  - **MVP:** Single primary EC2 instance. CDK stub for the standby instance (second AZ, `10.0.31.0/24`) is written but commented out in Phase 5 — ready for Phase 6 activation. Phase 5 does not carry live trading, so brief hardware-failure downtime is recoverable.
  - **Production (pre-launch):** Activate hot standby — two instances running in separate AZs. Requires session management to handle IBKR's one-active-session-per-account constraint: health-check promotion logic ensures only one instance connects at a time; standby takes over only when primary is confirmed dead.
  - **Flag for Phase 6:** Hot standby activation is a Phase 6 infrastructure task, not Phase 5.

- **D-09-Recovery (Application Recovery):**
  - **MVP:** EC2 Auto-Recovery (hardware failure) + IBC watchdog (IB Gateway application crash). Together these cover both failure modes without an ASG. IBC restarts IB Gateway if it crashes; Auto-Recovery restores the EC2 instance on underlying hardware failure. Recovery window: 1–10 minutes.
  - **Production (pre-launch):** Replace with an Auto-Scaling Group (ASG). ASG handles both hardware and application-level health checks, replaces failed instances automatically, and is required to target 100% uptime excluding major infrastructure outages. ASG is a Phase 6 infrastructure task.
  - **Flag for Phase 6:** ASG configuration (min: 1, desired: 1 or 2 with hot standby, health check: TWS socket ping) is scoped to Phase 6.

- **D-09-Network:**
  - **MVP:** NAT Gateway (Phase 2's shared NAT). EC2 sits in private subnet, outbound traffic routes through the NAT Gateway's Elastic IP. Sufficient for dev/staging; IBKR sees the NAT's IP.
  - **Production planning gate:** Do NOT silently switch to a dedicated Elastic IP. Before activating live trading, explicitly revisit this decision. Questions to address: (1) Does IBKR require IP whitelisting for the production live trading environment? (2) Does sharing the NAT IP across other services create any security or compliance concern? (3) Are there alternatives (e.g., dedicated NAT Gateway per service, VPC endpoint) that provide IP isolation without directly exposing EC2? The decision to add a dedicated Elastic IP should be made with full awareness of the security surface-area tradeoffs.
  - **Flag for Phase 6:** Network architecture review for TWS Gateway is a Phase 6 pre-production checklist item.

- **D-09-IaC:** **AWS CDK (TypeScript)** provisions the EC2 instance. CDK is TypeScript-consistent with the existing stack. Phase 5 adds a CDK app alongside the existing SAM template (Lambda) and ArgoCD/EKS manifests. CloudFormation, Terraform, and custom AMI are documented as future upgrade options.

- **D-09-Bootstrap:** IB Gateway + IBC installed via **EC2 User Data script** (runs on first boot: installs Java 11, downloads IB Gateway, runs IBC setup, configures auto-start on reboot). Custom pre-baked AMI is a post-MVP upgrade.

- **D-09-Network:** EC2 uses the existing Phase 2 NAT Gateway for outbound traffic to IBKR servers. No dedicated Elastic IP in Phase 5 (NAT Gateway's Elastic IP is sufficient for dev/staging). Dedicated Elastic IP evaluated when Phase 6 activates live trading (IBKR may require IP whitelisting for production).

- **D-10:** IB Gateway runs on port 4002 (live trading) / 4001 (paper trading). NestJS services communicate with TWS Gateway via an internal NestJS `IbkrTwsService` that wraps the IB API socket connection.
- **D-11:** Phase 5 validates the TWS Gateway connection: (1) startup health check — on NestJS startup, `IbkrTwsService` connects, requests account summary, logs result; (2) hourly `@Cron()` heartbeat — verifies connection is alive, reconnects if dropped. Phase 6 may replace or expand the heartbeat when live trading adds more sophisticated monitoring requirements.

### IBKR Web API vs TWS API — Role Separation

| API | Transport | Used For | Phase |
|-----|-----------|----------|-------|
| **IBKR Web API** | REST | Account creation, account status, portfolio positions polling | Phase 5 |
| **IBKR TWS API** | Persistent socket | Real-time market data, order placement, anti-positions | Phase 6 |

- **D-12:** Never use TWS API for account management tasks. Never use Web API for real-time market data. This separation is architectural per `full_tech_stack.md`.

### NestJS IbkrModule API Endpoints

- **D-18:** `IbkrModule` exposes these endpoints (Phase 5 scope):

| Method | Path | Module | Purpose |
|--------|------|--------|---------|
| PATCH | `/profile/kyc-info` | UserModule | Collect/update KYC data (SSN, DOB, address, phone) |
| POST | `/ibkr/account` | IbkrModule | Trigger IBKR account creation manually (also auto-triggered by UserModule) |
| GET | `/ibkr/account` | IbkrModule | Return ibkr_accounts status for authenticated user |
| GET | `/ibkr/account/status-poll` | IbkrModule | Trigger immediate status poll to IBKR |

- **D-18-Demo routing:** All endpoints exist for both demo and real accounts. IbkrService checks `account_type` flag and returns pre-seeded results for demo accounts without calling IBKR.

### Error Handling

Per `phase_1_risk_model_data_inputs.md` Appendix C:

- **D-19:** Exponential backoff on IBKR API errors: wait 1s → retry, 2s → retry, 4s → retry (3 max retries). If all retries fail: log to CloudWatch, mark the job as failed, retry on next scheduled run. Same pattern as Phase 4's Plaid error handling.

| Error | Handling |
|-------|---------|
| Account application rejected | Set `ibkr_accounts.status = 'rejected'`, `rejection_reason`, set `users.onboarding_status = 'ibkr_failed'`. Surface to user with rejection message. Create support ticket. Do not retry automatically. |
| OAuth token expired | Auto-refresh using stored refresh token. If refresh fails: alert ops team, do not surface to user. |
| `Market data farm connection is broken` (TWS) | Reconnect TWS via heartbeat. Fallback to Web API for position data. |
| `No security definition found` (TWS) | Verify contract specs; security may be delisted. |
| IBKR API rate limit (429) | Exponential backoff (D-19). |

### AWS Infrastructure (Phase 5 Scope)

- **D-20:** Phase 5 provisions its own Plaid-analogous resources. Governing principle: each phase owns its own AWS resources.
- **D-20-SAM template:** EventBridge Scheduler rule (4-hour polling), account status polling Lambda, Lambda execution role (Secrets Manager read for IBKR RSA key + Aurora write).
- **D-20-CDK app:** EC2 instance (TWS Gateway), security group, EBS volume, Auto-Recovery alarm, EC2 IAM role.
- **D-20-Secrets Manager:** `23-street/{env}/ibkr/rsa_private_key`, `23-street/{env}/ibkr/oauth_tokens/{userId}` — provisioned by Phase 5 CDK.

### Testing Strategy

- **D-21:** Both mocked unit tests (Jest, fast, no network) and paper trading integration tests (slow, validates real IBKR API). Same pattern as Phase 4's Plaid Sandbox approach.
- **D-22:** Paper trading credentials: local dev uses `.env.test` (gitignored). CI uses Secrets Manager path `23-street/staging/ibkr/*`.
- **D-23:** Required test scenarios for Phase 5 completion:
  1. **Happy path:** Submit KYC data → IBKR account created → status polled → `ibkr_accounts.status = 'active'` → `users.onboarding_status = 'active'`
  2. **Rejection handling:** Simulate IBKR rejection → `ibkr_accounts.status = 'rejected'` + rejection_reason stored → `users.onboarding_status = 'ibkr_failed'`
  3. **OAuth token refresh:** Simulate access token expiry → auto-refresh logic using stored refresh token → subsequent IBKR calls succeed
  4. **TWS Gateway connectivity:** EC2 starts → IB Gateway connects → NestJS startup health check passes → hourly heartbeat reconnects on simulated drop
- **D-24:** Test coverage thresholds (MVP): **80% lines, 70% branches**. Increase post-MVP as product moves toward production. Enforced in CI.

</decisions>

<api_reference>
## Key IBKR API Endpoints (Phase 5 Usage)

| Endpoint | When Called | Notes |
|----------|-------------|-------|
| `POST /gw/api/v1/oauth/token` | On startup and token refresh | RSA JWT assertion flow |
| `POST /gw/api/v1/accounts` | After KYC data submitted | Account application creation |
| `GET /gw/api/v1/accounts/{accountId}/status` | Every 4 hours (scheduled Lambda) + on-demand | Status polling |
| `GET /gw/api/v1/accounts/{accountId}` | After account is active | ACATS receiving account number |

</api_reference>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### IBKR Integration Docs
- `1. Claude Context/2. Phase 1 Scope/phase_1_ibkr_subaccount_creation.md` — Complete IBKR implementation roadmap: account structure requirements (FA/IB), API onboarding process, OAuth 2.0 RSA setup, endpoint reference, account lifecycle management
- `1. Claude Context/2. Phase 1 Scope/phase_1_tech_flow.md` §4 (IBKR Account Creation Flow) — Application trigger, OAuth setup, ACATS authorization setup, data requirements table

### API Reference
- `1. Claude Context/2. Phase 1 Scope/phase_1_risk_model_data_inputs.md` §5 (ACATS Transfer Tracking) — ACATS form data requirements, endpoint-to-field mapping, completion detection logic; Appendix C (Error handling matrix)
- `1. Claude Context/1. Full Project Scope/full_tech_stack.md` §IBKR Web API and §IBKR TWS API — Role separation and usage summary

### Architecture
- `1. Claude Context/1. Full Project Scope/aws_hosting_architecture.md` §EC2 for IBKR TWS Gateway — Instance spec, IBC setup, multi-AZ configuration
- `.planning/phases/02-monorepo-infrastructure/02-CONTEXT.md` — VPC subnet design (`10.0.30.0/24` for IBKR), Secrets Manager conventions, IaC patterns
- `.planning/phases/05-ibkr-custodial-accounts/EC2-TWS-PRIMER.md` — EC2 HA decision context (hot standby vs. single primary, Auto-Recovery vs. ASG, NAT Gateway vs. Elastic IP)

### Requirements
- `.planning/REQUIREMENTS.md` — PORT-05, PORT-06 are the acceptance criteria for this phase

</canonical_refs>

<lead_time_warning>
## CRITICAL: Lead Time Warning

From `phase_1_ibkr_subaccount_creation.md` §1 (Timeline Overview):

| Phase | Duration |
|-------|----------|
| Prerequisites & Account Structure Setup | 1–4 weeks |
| API Integration Onboarding (IBKR approval) | 2–3 weeks |
| Technical Setup & Authentication | 1–2 weeks |
| Development (sandbox integration) | 4–8 weeks |
| Production Deployment | 2–4 weeks |
| **Total** | **10–21 weeks** |

IBKR onboarding is on the critical path from Day 1 of the project. The ROADMAP.md already notes this. The required information is in `phase_1_ibkr_subaccount_creation.md` §3.1.

Even starting on Day 1, the 10–21 week timeline means Phase 5 cannot be fully live until 2.5–5 months into the project. The investor demo uses pre-seeded demo accounts to bridge this gap.

**Phase 5 EXECUTION gate:** Phase 5 development can proceed using IBKR paper trading for all integration work. However, the master account (FA or IB ND) must be set up before Phase 5 is declared complete for production.

</lead_time_warning>

<deferred>
## Deferred to Later Phases

- **TWS trading (anti-positions)** — Phase 6. EC2 is provisioned here; Phase 6 uses it.
- **Real-time market data via TWS** — Phase 6. `reqMktData()`, `reqAccountSummary()`, `reqRealTimeBars()` are Phase 6 concerns.
- **ACATS transfer execution** — Liquidation Engine (v2). Phase 5 only stores receiving-side data.
- **Position monitoring for liquidation** — Phase 6. Phase 5 confirms account is active.
- **TWS rate limit management** — Phase 6 concern. IBKR TWS pacing guidelines (max 50 simultaneous market data subscriptions, 6 historical data requests per 2 seconds) are documented in `phase_1_risk_model_data_inputs.md` Appendix B.
- **Persona KYC identity verification** — v2 (post-funding). Phase 5 collects KYC data in a schema designed to integrate with Persona. Persona verification is not in v1 scope.
- **Issuing-bank account creation** — v2. Phase 5 structures KYC data for reuse when the issuing bank is activated.
- **User notifications on IBKR events** — Phase 5 stores state (onboarding_status, ibkr_accounts.status); notification delivery is Phase 5+.
- **EC2 hot standby (second AZ)** — Phase 6. Phase 5 provisions one primary EC2 with a commented-out CDK stub for the standby. Phase 6 activates it. Requires IBKR session management (one-active-session constraint).
- **ASG for EC2 TWS Gateway** — Phase 6 (pre-production). MVP uses Auto-Recovery + IBC. ASG replaces this for production-grade uptime. Phase 6 task.
- **Network architecture review for TWS Gateway** — Phase 6 pre-production checklist. NAT Gateway is fine for MVP. Before live trading, revisit: IBKR IP whitelisting requirements, shared NAT security concerns, and alternatives (dedicated NAT, Elastic IP, VPC endpoints). Do not switch to Elastic IP without an explicit review — see D-09-Network.
- **Custom AMI for IB Gateway** — Post-MVP. Phase 5 uses User Data bootstrap script; AMI baking is a future upgrade.
- **EventEmitter async pattern (UserModule → IbkrModule)** — Post-MVP. Phase 5 uses direct service call for KYC-complete trigger; async EventEmitter with flow tracing deferred for production architecture.
- **Parallel onboarding states** — Post-MVP. Phase 5 uses linear status machine; parallel states (profile_complete + ibkr_status + kyc_verification_status) deferred for v2 multi-service onboarding.

</deferred>

---

*Phase: 05-ibkr-custodial-accounts*
*Context gathered: 2026-03-24*
*Context updated: 2026-03-24*
