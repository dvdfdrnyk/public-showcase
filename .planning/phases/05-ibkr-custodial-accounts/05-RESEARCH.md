# Phase 5: IBKR Custodial Accounts - Research

**Researched:** 2026-03-31
**Domain:** IBKR Web API integration, OAuth 2.0 RSA authentication, EC2 TWS Gateway provisioning, NestJS service architecture
**Confidence:** MEDIUM-HIGH

## Summary

Phase 5 integrates with two distinct IBKR systems: (1) the IBKR Web API (REST) for account management -- creating custodial sub-accounts, polling status, and retrieving account details; and (2) the IBKR TWS API (persistent TCP socket) for real-time connectivity, which requires a dedicated EC2 instance running IB Gateway + IBC. The phase also introduces user KYC data collection and a sensitive data storage layer.

The IBKR Web API uses OAuth 2.0 with `private_key_jwt` (RSA) authentication -- not standard username/password OAuth. This means the NestJS backend must generate signed JWT assertions using an RSA private key, exchange them for access tokens, and manage token refresh. The account creation flow is asynchronous: submit application via POST, then poll for status changes over 1-5 business days.

The EC2 TWS Gateway is provisioned in Phase 5 but only actively used for trading in Phase 6. Phase 5 validates connectivity (startup health check + hourly heartbeat). The gateway requires Xvfb (virtual framebuffer) because IB Gateway is a Java Swing application that needs an X11 display even in headless mode.

**Primary recommendation:** Build the IbkrModule and IbkrWebApiService as a clean NestJS module with injectable configuration, use `jsonwebtoken` for RSA JWT signing, provision EC2 via CDK with User Data bootstrap script, and implement the account status polling via EventBridge Scheduler + Lambda (same pattern as Phase 4's Plaid refresh).

<user_constraints>

## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Account type (FA vs IB ND): Phase 5 plans for both. API integration is ~90% identical either way.
- **D-02:** OAuth 2.0 using `private_key_jwt` (RSA key pair, 2048-bit minimum). IBKR requires RSA private key signing of JWTs.
- **D-03:** RSA key pair stored in AWS Secrets Manager: `23-street/{env}/ibkr/rsa_private_key`.
- **D-04:** OAuth token flow: generate signed JWT assertion -> POST to IBKR token endpoint -> receive access + refresh tokens. Tokens stored in Secrets Manager with automatic refresh.
- **D-05:** Custodial account creation via IBKR Web API Account Management (DAM). IBKR performs compliance checks (1-5 business days).
- **D-06:** Account status polling: EventBridge Scheduler -> Lambda every 4 hours. User can trigger immediate poll via GET endpoint.
- **D-07:** User-facing status messages defined for each account state.
- **D-08:** ACATS receiving account data stored. IBKR DTC participant number is always "0534".
- **D-09:** EC2 t3.large, Ubuntu 22.04 LTS, 50 GB gp3 EBS, private IBKR subnet (10.0.30.0/24). Single primary for MVP. Auto-Recovery + IBC for resilience. NAT Gateway for networking. CDK (TypeScript) for IaC.
- **D-10:** IB Gateway ports: 4002 (live) / 4001 (paper). NestJS IbkrTwsService wraps socket connection.
- **D-11:** Phase 5 validates TWS connection: startup health check + hourly @Cron() heartbeat.
- **D-12:** Web API for account management; TWS API for real-time trading. Never cross these roles.
- **D-13:** KYC endpoint (PATCH /profile/kyc-info) lives in UserModule, not IbkrModule.
- **D-14:** Zod validation at API layer for SSN, DOB (18+), US address, zip format.
- **D-15:** KYC data in dedicated `sensitive_user_profile` table with column-level KMS encryption.
- **D-16:** Linear onboarding status machine: waitlist_pending -> account_created -> kyc_data_submitted -> ibkr_pending -> active / ibkr_failed.
- **D-17:** Demo accounts return pre-seeded IBKR data. No real API calls for demo accounts.
- **D-18:** Four endpoints: PATCH /profile/kyc-info, POST /ibkr/account, GET /ibkr/account, GET /ibkr/account/status-poll.
- **D-19:** Exponential backoff: 1s -> 2s -> 4s (3 max retries). Specific error handling per error type.
- **D-20:** Phase 5 provisions: SAM template (EventBridge + Lambda for polling) + CDK app (EC2 TWS Gateway).
- **D-21 to D-24:** Testing: mocked unit tests + paper trading integration tests. 80% line / 70% branch coverage.

### Claude's Discretion

No areas explicitly marked for Claude's discretion in the CONTEXT.md. All major decisions are locked.

### Deferred Ideas (OUT OF SCOPE)

- TWS trading (anti-positions) -- Phase 6
- Real-time market data via TWS -- Phase 6
- ACATS transfer execution -- Liquidation Engine (v2)
- Position monitoring -- Phase 6
- TWS rate limit management -- Phase 6
- Persona KYC identity verification -- v2
- Issuing-bank account creation -- v2
- User notifications on IBKR events -- Phase 5+
- EC2 hot standby (second AZ) -- Phase 6
- ASG for EC2 TWS Gateway -- Phase 6
- Network architecture review for TWS Gateway -- Phase 6
- Custom AMI for IB Gateway -- Post-MVP
- EventEmitter async pattern (UserModule -> IbkrModule) -- Post-MVP
- Parallel onboarding states -- Post-MVP

</user_constraints>

<phase_requirements>

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PORT-05 | System creates an IBKR custodial sub-account per user via IBKR Web API + OAuth for collateral holding | IBKR Web API Account Management (DAM) endpoint `POST /gw/api/v1/accounts` with OAuth 2.0 `private_key_jwt` auth. Full request/response schemas documented in canonical ref. Account creation is asynchronous (1-5 business days). IbkrWebApiService handles auth + submission + status polling. |
| PORT-06 | User can see the status of their IBKR account creation (pending / active) | `ibkr_accounts` table tracks status enum (pending_application, pending_review, active, rejected, suspended). EventBridge Scheduler + Lambda polls IBKR every 4 hours. GET /ibkr/account endpoint returns current status with user-friendly message mapping (D-07). |

</phase_requirements>

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@nestjs/jwt` | 11.0.2 | JWT utilities for NestJS (wraps jsonwebtoken) | NestJS-native JWT module; supports RS256, injectable service |
| `jsonwebtoken` | 9.0.3 | RSA JWT signing for IBKR OAuth `private_key_jwt` assertions | Industry standard JWT library; required for RS256 signing with PEM private keys |
| `@stoqey/ib` | 1.5.3 | TWS API client for Node.js (TypeScript) | Only maintained TypeScript TWS API client; port of IBKR Java Client 10.32.01; last updated Oct 2025 |
| `@aws-sdk/client-secrets-manager` | 3.x (latest) | Read RSA private key + store OAuth tokens in Secrets Manager | Official AWS SDK v3; tree-shakeable, TypeScript-native |
| `aws-cdk-lib` | 2.245.0 | EC2 TWS Gateway infrastructure as code | CDK is the locked IaC choice (D-09); TypeScript-consistent with stack |
| `zod` | (already in stack) | KYC data validation | Per D-14: SSN format, DOB age check, US address validation at API layer |
| `@prisma/client` | (already in stack) | Database access for ibkr_accounts + sensitive_user_profile | Project ORM; already provisioned in Phase 2 |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `uuid` | (already in stack) | Generate externalId for IBKR account applications | Each IBKR application needs a unique externalId |
| `axios` or `@nestjs/axios` | (already in stack) | HTTP client for IBKR Web API REST calls | All REST calls to `https://api.ibkr.com` |
| IB Gateway | 10.31+ | Headless TWS gateway software (installed on EC2) | TWS socket connection for Phase 5 validation, Phase 6 trading |
| IBC | 3.23.0 | IB Gateway automation / watchdog | Auto-start, headless auth, crash recovery on EC2 |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `@stoqey/ib` | Direct TCP socket implementation | @stoqey/ib provides full TWS API coverage; rolling your own would take months and miss edge cases |
| `jsonwebtoken` | `jose` (JOSE library) | jose is more modern (Web Crypto API), but jsonwebtoken is battle-tested for RS256 and matches IBKR's documented examples |
| EC2 User Data bootstrap | Pre-baked AMI | AMI is faster boot but adds AMI maintenance burden; User Data is simpler for MVP (per D-09-Bootstrap) |
| CDK for EC2 | Terraform | CDK is the locked decision (D-09-IaC); TypeScript-native consistency with the rest of the 23-street stack |

**Installation (Phase 5 additions):**
```bash
# NestJS service dependencies
npm install jsonwebtoken @stoqey/ib @aws-sdk/client-secrets-manager
npm install -D @types/jsonwebtoken

# CDK app dependencies (in infra/ directory)
npm install aws-cdk-lib constructs
```

## Architecture Patterns

### Recommended Project Structure
```
apps/api/src/
  ibkr/
    ibkr.module.ts              # NestJS module registration
    ibkr.controller.ts          # POST /ibkr/account, GET /ibkr/account, GET /ibkr/account/status-poll
    ibkr-web-api.service.ts     # IBKR Web API REST client (account creation, status polling)
    ibkr-auth.service.ts        # OAuth 2.0 private_key_jwt token management
    ibkr-tws.service.ts         # TWS socket connection wrapper (startup health check, heartbeat)
    dto/
      create-account.dto.ts     # Request validation
      account-status.dto.ts     # Response shape
    ibkr.constants.ts           # DTC_PARTICIPANT_NUMBER = '0534', status enums, port numbers
  user/
    dto/
      kyc-info.dto.ts           # Zod schema for PATCH /profile/kyc-info
    user.controller.ts          # Add PATCH /profile/kyc-info endpoint
    user.service.ts             # Add KYC submission + trigger ibkrService.createAccount()

infra/
  cdk/
    bin/
      ibkr-gateway.ts           # CDK app entry point
    lib/
      ibkr-gateway-stack.ts     # EC2 instance, security group, EBS, Auto-Recovery
    scripts/
      user-data.sh              # EC2 bootstrap: Java 11, IB Gateway, IBC, Xvfb, systemd services

  sam/
    ibkr-polling/
      template.yaml             # EventBridge Scheduler + Lambda for 4-hour status polling
      src/
        handler.ts              # Lambda: poll IBKR status for pending accounts, update Aurora
```

### Pattern 1: OAuth 2.0 private_key_jwt Authentication
**What:** IBKR requires clients to authenticate by signing a JWT with their RSA private key, then exchanging it for an access token.
**When to use:** Every IBKR Web API call requires a valid access token.
**Example:**
```typescript
// Source: phase_1_ibkr_subaccount_creation.md section 4.4
import * as jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';

export class IbkrAuthService {
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;

  async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiry) {
      return this.accessToken;
    }
    return this.refreshAccessToken();
  }

  private async refreshAccessToken(): Promise<string> {
    const privateKey = await this.secretsManager.getSecret(
      `23-street/${this.env}/ibkr/rsa_private_key`
    );

    const now = Math.floor(Date.now() / 1000);
    const clientAssertion = jwt.sign(
      {
        iss: this.clientId,
        sub: this.clientId,
        aud: 'https://api.ibkr.com/v1/api/oauth/token',
        iat: now,
        exp: now + 300, // 5 minutes
        jti: randomUUID(),
      },
      privateKey,
      { algorithm: 'RS256' }
    );

    const response = await this.httpService.post(
      'https://api.ibkr.com/v1/api/oauth/token',
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: clientAssertion,
        scope: 'account_management',
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    this.accessToken = response.data.access_token;
    this.tokenExpiry = Date.now() + (response.data.expires_in - 60) * 1000;
    return this.accessToken;
  }
}
```

### Pattern 2: IBKR Account Creation Flow (Asynchronous)
**What:** Account creation is a multi-step asynchronous process -- submit application, poll for status, handle pending tasks.
**When to use:** When user submits KYC data and triggers account creation.
**Example:**
```typescript
// Source: phase_1_ibkr_subaccount_creation.md section 7.1
async createAccount(userId: string, kycData: KycData): Promise<IbkrAccount> {
  const accessToken = await this.authService.getAccessToken();

  // IBKR requires base64-encoded JSON for POST/PATCH bodies
  const payload = {
    customer: {
      type: 'INDIVIDUAL',
      externalId: userId,
      email: kycData.email,
      name: { first: kycData.legalFirstName, last: kycData.legalLastName },
      dateOfBirth: kycData.dateOfBirth,
      residenceAddress: {
        street1: kycData.street,
        city: kycData.city,
        state: kycData.state,
        postalCode: kycData.zip,
        country: 'USA',
      },
      phones: [{ type: 'MOBILE', countryCode: '1', number: kycData.phoneNumber }],
      taxResidencies: [{ country: 'USA', tin: kycData.idNumber }],
    },
    accounts: [{
      type: 'INDIVIDUAL',
      baseCurrency: 'USD',
      externalId: `acct-${userId}`,
      margin: 'REGTSIMPLE',
      tradingPermissions: { stocks: true, options: true, optionLevel: 2 },
    }],
  };

  const response = await this.httpService.post(
    'https://api.ibkr.com/gw/api/v1/accounts',
    payload,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  // Store in ibkr_accounts table
  return this.prisma.ibkrAccount.create({
    data: {
      userId,
      ibkrAccountId: response.data.accountId,
      status: 'pending_application',
      applicationSubmittedAt: new Date(),
    },
  });
}
```

### Pattern 3: Demo/Real Account Routing
**What:** Service methods check `account_type` flag and short-circuit for demo accounts.
**When to use:** Every IbkrService method.
**Example:**
```typescript
async getAccountStatus(userId: string): Promise<AccountStatusDto> {
  const user = await this.prisma.user.findUnique({ where: { id: userId } });

  if (user.accountType === 'demo') {
    return {
      status: 'active',
      ibkrAccountId: 'DEMO-U0000001',
      message: 'Your collateral account is ready.',
      activatedAt: new Date('2026-01-01'),
    };
  }

  const ibkrAccount = await this.prisma.ibkrAccount.findUnique({
    where: { userId },
  });

  return {
    status: ibkrAccount.status,
    ibkrAccountId: ibkrAccount.ibkrAccountId,
    message: STATUS_MESSAGES[ibkrAccount.status], // D-07 mapping
    activatedAt: ibkrAccount.activatedAt,
  };
}
```

### Pattern 4: EC2 User Data Bootstrap
**What:** EC2 User Data script installs Java, IB Gateway, IBC, and Xvfb on first boot.
**When to use:** CDK stack defines the EC2 instance.
**Example:**
```bash
#!/bin/bash
# Source: roblav96/headless-ib-gateway-installation-ubuntu-server + IbcAlpha/IBC docs
set -euxo pipefail

# Install dependencies
apt-get update && apt-get install -y openjdk-11-jre xvfb x11vnc unzip wget

# Install IB Gateway (stable channel)
wget -q https://download2.interactivebrokers.com/installers/ibgateway/stable-standalone/ibgateway-stable-standalone-linux-x64.sh
chmod +x ibgateway-stable-standalone-linux-x64.sh
echo "y" | ./ibgateway-stable-standalone-linux-x64.sh -q -dir /opt/ibgateway

# Install IBC 3.23.0
wget -q https://github.com/IbcAlpha/IBC/releases/download/3.23.0/IBCLinux-3.23.0.zip
unzip IBCLinux-3.23.0.zip -d /opt/ibc
chmod +x /opt/ibc/*.sh

# Configure IBC
cat > /opt/ibc/config.ini << 'IBCEOF'
FIX=no
IbLoginId=
IbPassword=
TradingMode=paper
IbDir=/opt/ibgateway
AcceptNonBrokerageAccountWarning=yes
ExistingSessionDetectedAction=primary
IBCEOF

# Create systemd services for Xvfb and IBC
cat > /etc/systemd/system/xvfb.service << 'SVCEOF'
[Unit]
Description=Xvfb Virtual Framebuffer
After=network.target

[Service]
ExecStart=/usr/bin/Xvfb :1 -screen 0 1024x768x24
Restart=always

[Install]
WantedBy=multi-user.target
SVCEOF

cat > /etc/systemd/system/ibc.service << 'SVCEOF'
[Unit]
Description=IBC - IB Gateway Controller
After=xvfb.service
Requires=xvfb.service

[Service]
Environment="DISPLAY=:1"
ExecStart=/opt/ibc/gatewaystart.sh -inline
Restart=always
RestartSec=30

[Install]
WantedBy=multi-user.target
SVCEOF

systemctl enable xvfb ibc
systemctl start xvfb ibc
```

### Anti-Patterns to Avoid
- **Using TWS API for account management:** The TWS API (socket) does NOT support account creation. Only the Web API (REST) supports this. D-12 enforces this separation.
- **Storing RSA private key in code or .env files:** Private key goes in Secrets Manager only. Local dev uses `.env.local` (gitignored) populated via CLI script.
- **Storing OAuth tokens in the database:** Token pointers (Secrets Manager key paths) go in the database; actual tokens go in Secrets Manager.
- **Synchronous account creation expectation:** IBKR account creation takes 1-5 business days. The flow is submit-and-poll, not request-response.
- **Calling IBKR API for demo accounts:** All demo routing must short-circuit before any real API call.
- **Storing SSN in the main users table:** SSN goes only in `sensitive_user_profile` with KMS column-level encryption.
- **Putting KYC endpoint in IbkrModule:** KYC data is user profile data consumed by multiple services. It belongs in UserModule (D-13).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JWT RS256 signing | Custom RSA signing logic | `jsonwebtoken` (RS256 algorithm option) | Crypto is easy to get wrong; jsonwebtoken handles PEM parsing, algorithm selection, claim validation |
| TWS socket protocol | Custom TCP client for IBKR TWS API | `@stoqey/ib` | TWS protocol is complex binary wire format; @stoqey/ib is a complete port of IBKR's Java client |
| EC2 provisioning | Manual AWS Console setup | AWS CDK (TypeScript) | Reproducible, version-controlled, parameterized per environment |
| IB Gateway crash recovery | Custom watchdog process | IBC (IB Controller) 3.23.0 | IBC handles headless login, crash detection, auto-restart, session management |
| Headless X11 for IB Gateway | Custom display server | Xvfb (X virtual framebuffer) | IB Gateway is a Java Swing app -- requires X11 display even headless. Xvfb is the standard solution |
| Retry with backoff | Custom retry loop | NestJS interceptor or utility function | Reusable across IBKR + Plaid; Phase 4 likely already implements this pattern |
| Secrets rotation | Manual key rotation | AWS Secrets Manager rotation Lambda | Secrets Manager has built-in rotation support |

**Key insight:** The IBKR integration has two fundamentally different transport layers (REST for Web API, TCP socket for TWS) that must never be mixed. The Web API handles account lifecycle; the TWS API handles real-time market operations. Phase 5 uses both but only the Web API for actual business logic -- TWS is just validated for connectivity.

## Common Pitfalls

### Pitfall 1: IBKR Base64 Encoding Requirement
**What goes wrong:** IBKR requires POST and PATCH request bodies to be JSON encoded in base64.
**Why it happens:** This is a non-standard requirement that is easy to miss in the documentation. Standard JSON POST requests will be rejected.
**How to avoid:** Wrap all POST/PATCH request bodies in base64 encoding before sending. Verify with IBKR's sandbox.
**Warning signs:** 400 errors on account creation with unclear error messages.

### Pitfall 2: IBKR Account Status Codes vs. Internal Status Enum
**What goes wrong:** IBKR returns single-letter status codes (N, P, O, C, A, R, E, Q) plus a separate "state" string. The internal `ibkr_accounts.status` enum uses different names (pending_application, pending_review, active, rejected, suspended).
**Why it happens:** Two different status systems that must be mapped correctly.
**How to avoid:** Create a clear mapping function: N/P -> pending_review (when state = "Under Review with IBKR"), O -> active, R -> rejected, etc. Include the state string for sub-status granularity.
**Warning signs:** Users stuck in wrong status; status not updating after IBKR approves.

### Pitfall 3: IB Gateway Requires X11 Display
**What goes wrong:** IB Gateway fails to start on headless EC2 with "No X11 DISPLAY variable" error.
**Why it happens:** IB Gateway is built on Java Swing and requires a display, even in headless mode.
**How to avoid:** Install Xvfb (virtual framebuffer), start it as a systemd service, set DISPLAY=:1 before running IBC.
**Warning signs:** IBC starts but IB Gateway crashes immediately; Java AWT/Swing errors in logs.

### Pitfall 4: IBKR One-Session-Per-Account Constraint
**What goes wrong:** If a developer connects from their local machine while EC2 is connected, the EC2 session is kicked off.
**Why it happens:** IBKR allows only one active TWS session per account at a time. A new login forces the existing session to disconnect.
**How to avoid:** Use separate paper trading accounts for dev vs. EC2. Configure IBC with `ExistingSessionDetectedAction=primary` so the EC2 instance always claims priority.
**Warning signs:** Intermittent TWS disconnections; heartbeat failures during development.

### Pitfall 5: RSA Key Size -- IBKR Recommends 3072 or 4096 bits
**What goes wrong:** Using 2048-bit keys (the D-02 "minimum") works but IBKR's documentation recommends 3072 or 4096.
**Why it happens:** D-02 says "2048-bit minimum" but the canonical IBKR doc (section 4.1) says "3072 or 4096 bits".
**How to avoid:** Generate 4096-bit RSA keys. The performance difference is negligible for OAuth token generation (done infrequently).
**Warning signs:** IBKR may reject 2048-bit keys during onboarding or in future API versions.

### Pitfall 6: Token Refresh Race Condition
**What goes wrong:** Multiple concurrent requests detect expired token and all attempt refresh simultaneously.
**Why it happens:** No mutex/lock on token refresh logic.
**How to avoid:** Use a simple in-memory lock (or NestJS singleton scope) so only one refresh executes at a time. Other requests wait for the refresh to complete.
**Warning signs:** Multiple token refresh calls to IBKR in quick succession; potential rate limiting.

### Pitfall 7: EventBridge Lambda Cold Start in VPC
**What goes wrong:** Lambda in VPC has cold start times of 5-10 seconds, which may cause timeout issues when connecting to Aurora.
**Why it happens:** Lambda needs to attach an ENI to the VPC on cold start.
**How to avoid:** Use provisioned concurrency for the polling Lambda (1 instance is sufficient for MVP scale), or set timeout to 60s+. The 4-hour polling interval means cold starts are acceptable -- just ensure the timeout accommodates it.
**Warning signs:** Lambda invocation timeouts; CloudWatch logs showing ENI attachment delays.

## Code Examples

### IBKR Account Creation POST Request Body (Full Integration)
```typescript
// Source: phase_1_ibkr_subaccount_creation.md section 7.1
// IBKR requires base64-encoded JSON for POST bodies
const payload = Buffer.from(JSON.stringify({
  customer: {
    type: 'INDIVIDUAL',
    externalId: userId,
    email: user.email,
    name: { first: kyc.legalFirstName, last: kyc.legalLastName },
    dateOfBirth: kyc.dateOfBirth.toISOString().split('T')[0], // YYYY-MM-DD
    residenceAddress: {
      street1: kyc.street,
      city: kyc.city,
      state: kyc.state,
      postalCode: kyc.zip,
      country: 'USA',
    },
    phones: [{ type: 'MOBILE', countryCode: '1', number: kyc.phoneNumber.replace(/\D/g, '') }],
    taxResidencies: [{ country: 'USA', tin: kyc.idNumber }],
  },
  accounts: [{
    type: 'INDIVIDUAL',
    baseCurrency: 'USD',
    externalId: `acct-${userId}`,
    margin: 'REGTSIMPLE',
    tradingPermissions: { stocks: true, options: true, optionLevel: 2 },
  }],
})).toString('base64');
```

### IBKR Status Mapping
```typescript
// Source: phase_1_ibkr_subaccount_creation.md section 7.2
const IBKR_STATUS_MAP: Record<string, string> = {
  'N': 'pending_application',  // New - application submitted
  'P': 'pending_review',       // Pending - under IBKR review
  'O': 'active',               // Open - ready for use
  'R': 'rejected',             // Rejected by compliance
  'C': 'suspended',            // Closed
  'A': 'rejected',             // Abandoned
};

// User-facing messages (D-07)
const STATUS_MESSAGES: Record<string, string> = {
  'pending_application': "We're setting up your collateral account.",
  'pending_review': 'Your account is under review. This typically takes 1-5 business days.',
  'active': 'Your collateral account is ready.',
  'rejected': 'We were unable to open your collateral account. Please contact support.',
  'suspended': 'Your collateral account has been suspended. Please contact support.',
};
```

### Prisma Schema Additions
```prisma
// sensitive_user_profile table (D-15)
model SensitiveUserProfile {
  id              String   @id @default(uuid())
  userId          String   @unique @map("user_id")
  user            User     @relation(fields: [userId], references: [id])
  legalFirstName  String   @map("legal_first_name")
  legalLastName   String   @map("legal_last_name")
  dateOfBirth     DateTime @map("date_of_birth") @db.Date
  idType          IdType   @default(SSN) @map("id_type")
  idNumber        String   @map("id_number")  // KMS encrypted at column level
  street          String
  city            String
  state           String   @db.Char(2)
  zip             String   @db.VarChar(10)
  country         String   @default("US") @db.Char(2)
  phoneNumber     String   @map("phone_number")
  phoneVerified   Boolean  @default(false) @map("phone_verified")
  kycSubmittedAt  DateTime? @map("kyc_submitted_at")
  createdAt       DateTime @default(now()) @map("created_at")
  updatedAt       DateTime @updatedAt @map("updated_at")

  @@map("sensitive_user_profile")
}

enum IdType {
  SSN  @map("ssn")
  ITIN @map("itin")
  PASSPORT @map("passport")

  @@map("id_type")
}

// ibkr_accounts table (D-05, D-06)
model IbkrAccount {
  id                      String       @id @default(uuid())
  userId                  String       @unique @map("user_id")
  user                    User         @relation(fields: [userId], references: [id])
  ibkrAccountId           String?      @map("ibkr_account_id")
  status                  IbkrStatus   @default(PENDING_APPLICATION)
  applicationSubmittedAt  DateTime?    @map("application_submitted_at")
  activatedAt             DateTime?    @map("activated_at")
  rejectionReason         String?      @map("rejection_reason")
  oauthTokenKey           String?      @map("oauth_token_key")
  createdAt               DateTime     @default(now()) @map("created_at")
  updatedAt               DateTime     @updatedAt @map("updated_at")

  @@map("ibkr_accounts")
}

enum IbkrStatus {
  PENDING_APPLICATION @map("pending_application")
  PENDING_REVIEW      @map("pending_review")
  ACTIVE              @map("active")
  REJECTED            @map("rejected")
  SUSPENDED           @map("suspended")

  @@map("ibkr_status")
}
```

### KYC Zod Validation Schema
```typescript
// Source: D-14 validation rules
import { z } from 'zod';

const US_STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'] as const;

export const kycInfoSchema = z.object({
  legalFirstName: z.string().min(1).max(100),
  legalLastName: z.string().min(1).max(100),
  dateOfBirth: z.string().refine((dob) => {
    const date = new Date(dob);
    const age = (Date.now() - date.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    return age >= 18;
  }, 'Must be at least 18 years old'),
  idNumber: z.string().regex(/^\d{9}$/, 'SSN must be exactly 9 digits'),
  street: z.string().min(1).max(200),
  city: z.string().min(1).max(100),
  state: z.enum(US_STATES),
  zip: z.string().regex(/^\d{5}(-\d{4})?$/, 'ZIP must be 5 or 9 digits'),
  phoneNumber: z.string().regex(/^\d{10,15}$/, 'Phone must be 10-15 digits'),
});
```

### CDK EC2 Stack (Simplified)
```typescript
// Source: D-09, aws_hosting_architecture.md
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { Construct } from 'constructs';

export class IbkrGatewayStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps & { vpcId: string }) {
    super(scope, id, props);

    const vpc = ec2.Vpc.fromLookup(this, 'Vpc', { vpcId: props.vpcId });

    const securityGroup = new ec2.SecurityGroup(this, 'IbkrGatewaySg', {
      vpc,
      description: 'IBKR TWS Gateway - allow inbound from EKS only',
      allowAllOutbound: true, // Outbound to IBKR via NAT Gateway
    });

    // Allow inbound from EKS pods on TWS ports
    securityGroup.addIngressRule(
      ec2.Peer.ipv4('10.0.10.0/24'), // EKS private subnet
      ec2.Port.tcp(4001),             // Paper trading
      'TWS paper trading from EKS'
    );
    securityGroup.addIngressRule(
      ec2.Peer.ipv4('10.0.10.0/24'),
      ec2.Port.tcp(4002),             // Live trading
      'TWS live trading from EKS'
    );

    const userData = ec2.UserData.forLinux();
    userData.addCommands(
      // ... bootstrap script from Pattern 4 above
    );

    const instance = new ec2.Instance(this, 'IbkrGateway', {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.LARGE),
      machineImage: ec2.MachineImage.lookup({
        name: 'ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-amd64-server-*',
        owners: ['099720109477'], // Canonical
      }),
      blockDevices: [{
        deviceName: '/dev/sda1',
        volume: ec2.BlockDeviceVolume.ebs(50, { volumeType: ec2.EbsDeviceVolumeType.GP3 }),
      }],
      userData,
      securityGroup,
    });

    // EC2 Auto-Recovery (D-09)
    new cdk.CfnResource(this, 'AutoRecoveryAlarm', {
      type: 'AWS::CloudWatch::Alarm',
      properties: {
        AlarmDescription: 'Auto-recover IBKR Gateway on system check failure',
        Namespace: 'AWS/EC2',
        MetricName: 'StatusCheckFailed_System',
        Dimensions: [{ Name: 'InstanceId', Value: instance.instanceId }],
        Statistic: 'Maximum',
        Period: 60,
        EvaluationPeriods: 2,
        Threshold: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        AlarmActions: [`arn:aws:automate:${this.region}:ec2:recover`],
      },
    });

    // TODO Phase 6: Uncomment for hot standby in second AZ
    // const standbyInstance = new ec2.Instance(this, 'IbkrGatewayStandby', { ... });
  }
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| IBController (ib-controller) | IBC (IbcAlpha/IBC) 3.23.0 | 2018 fork, actively maintained | Use IBC, not the original IBController |
| IBKR Client Portal API (v1) | IBKR Web API (unified) | 2024-2025 | Web API documentation is in beta but is the current recommended path |
| Oracle JRE for IB Gateway | Azul Zulu Java 17 | IBC 3.20+ | IB Gateway 1035+ uses Zulu Java 17 instead of Oracle 8 JRE |
| @stoqey/ib based on IBKR Java Client 9.x | @stoqey/ib 1.5.3 (Java Client 10.32.01) | Oct 2025 | Use latest version for compatibility with current IB Gateway |

**Deprecated/outdated:**
- **IBController (ib-controller/ib-controller):** Original project; maintainer withdrew in 2018. Use IBC (IbcAlpha/IBC) instead.
- **IBKR Client Portal API v1 (cpapi-v1):** Being superseded by the unified Web API. The new documentation is in beta but is the forward path.

## Open Questions

1. **IBKR Base64 Encoding for POST Bodies**
   - What we know: Multiple sources mention IBKR requires base64-encoded JSON for POST/PATCH requests. The canonical doc (section 7.1) shows raw JSON examples, but the IBKR campus documentation states "POST and PATCH will include JSON request that is encoded in base64."
   - What's unclear: Whether this applies to all endpoints or only account management endpoints. The sandbox will clarify.
   - Recommendation: Implement base64 encoding in the IbkrWebApiService for all POST/PATCH calls. Verify against sandbox on first integration test.

2. **Full vs. Hybrid Integration Path**
   - What we know: IBKR offers Full Integration (platform collects all data) and Hybrid (minimal data, user completes rest in IBKR portal). The CONTEXT.md describes collecting full KYC data per D-13/D-14.
   - What's unclear: Whether the integration manager will steer toward Full or Hybrid during onboarding. Full is more work but preserves the brand experience.
   - Recommendation: Build for Full Integration (D-13/D-14 already specify full KYC collection). If IBKR steers toward Hybrid during onboarding, the KYC data collection still serves Persona (v2) and the issuing bank (v2).

3. **IBKR Sandbox Availability Before Master Account Approval**
   - What we know: IBKR provides sandbox/QA credentials after the services agreement is signed and integration questionnaire is completed.
   - What's unclear: How long until paper trading credentials are available. The 10-21 week timeline suggests this could take weeks.
   - Recommendation: Build all NestJS service code with mocked IBKR responses first (Jest mocks). Paper trading integration tests are added when credentials arrive. This is already the strategy per D-21.

4. **KMS Column-Level Encryption for sensitive_user_profile**
   - What we know: D-15 specifies column-level KMS encryption for id_number (SSN).
   - What's unclear: Whether to use Prisma middleware for transparent encrypt/decrypt, Aurora's native encryption functions, or application-level encryption before Prisma.
   - Recommendation: Application-level encryption using `@aws-sdk/client-kms` encrypt/decrypt in a service wrapper. This keeps encryption visible and testable rather than hidden in middleware. Prisma middleware is an alternative but makes testing harder.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | NestJS backend | Must verify at build time | 18+ required | -- |
| OpenSSL | RSA key generation | Standard on Ubuntu | -- | -- |
| Java 17 (Azul Zulu) | IB Gateway on EC2 | Installed via User Data | 17 | -- |
| Xvfb | Headless display for IB Gateway | Installed via User Data | -- | -- |
| AWS CDK CLI | EC2 provisioning | Must be installed in CI | 2.x | -- |
| AWS SAM CLI | Lambda provisioning | Must be installed in CI | -- | -- |
| IBKR Paper Trading Credentials | Integration testing | NOT AVAILABLE until IBKR onboarding completes | -- | Jest mocks for unit tests; paper trading tests deferred until credentials arrive |

**Missing dependencies with no fallback:**
- IBKR master account (FA or IB ND) -- execution blocker per BLOCKER 1. Development can proceed with mocks.

**Missing dependencies with fallback:**
- IBKR paper trading credentials -- fallback is Jest mocks (D-21). Paper trading integration tests added when credentials arrive.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Jest (NestJS default) |
| Config file | To be created in Phase 2 monorepo setup |
| Quick run command | `npx jest --testPathPattern=ibkr --no-coverage` |
| Full suite command | `npx jest --coverage --coverageThreshold='{"global":{"lines":80,"branches":70}}'` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PORT-05 | KYC submission triggers IBKR account creation | unit | `npx jest ibkr-web-api.service.spec.ts -x` | Wave 0 |
| PORT-05 | OAuth JWT assertion generated with correct claims | unit | `npx jest ibkr-auth.service.spec.ts -x` | Wave 0 |
| PORT-05 | Demo accounts skip real IBKR API calls | unit | `npx jest ibkr.service.spec.ts -x` | Wave 0 |
| PORT-05 | Full account creation flow (paper trading) | integration | `npx jest ibkr-integration.spec.ts -x` | Wave 0 (deferred until credentials) |
| PORT-06 | Status polling maps IBKR codes to internal enum | unit | `npx jest ibkr-web-api.service.spec.ts -x` | Wave 0 |
| PORT-06 | GET /ibkr/account returns correct status + message | unit + e2e | `npx jest ibkr.controller.spec.ts -x` | Wave 0 |
| PORT-06 | Status polling Lambda updates Aurora correctly | unit | `npx jest polling-handler.spec.ts -x` | Wave 0 |
| D-23-1 | Happy path: KYC -> create -> poll -> active | integration | `npx jest ibkr-integration.spec.ts -x` | Wave 0 (deferred) |
| D-23-2 | Rejection handling: rejected status + reason stored | unit | `npx jest ibkr-web-api.service.spec.ts -x` | Wave 0 |
| D-23-3 | OAuth token refresh on expiry | unit | `npx jest ibkr-auth.service.spec.ts -x` | Wave 0 |
| D-23-4 | TWS Gateway connectivity: health check + heartbeat | integration | Manual verification on EC2 | Manual |

### Sampling Rate
- **Per task commit:** `npx jest --testPathPattern=ibkr --no-coverage`
- **Per wave merge:** `npx jest --coverage --coverageThreshold='{"global":{"lines":80,"branches":70}}'`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `apps/api/src/ibkr/__tests__/ibkr-auth.service.spec.ts` -- covers OAuth JWT assertion, token refresh, race condition handling
- [ ] `apps/api/src/ibkr/__tests__/ibkr-web-api.service.spec.ts` -- covers account creation, status polling, error handling, status mapping
- [ ] `apps/api/src/ibkr/__tests__/ibkr.controller.spec.ts` -- covers endpoint routing, demo/real branching, response shapes
- [ ] `apps/api/src/ibkr/__tests__/ibkr-tws.service.spec.ts` -- covers TWS connection, heartbeat, reconnection
- [ ] `apps/api/src/user/__tests__/kyc-info.spec.ts` -- covers Zod validation, age check, SSN format, state enum
- [ ] `infra/sam/ibkr-polling/src/__tests__/handler.spec.ts` -- covers Lambda polling logic, Aurora update, error handling
- [ ] Jest config: ensure test file patterns include `__tests__` directories

## Sources

### Primary (HIGH confidence)
- `phase_1_ibkr_subaccount_creation.md` -- Complete IBKR implementation roadmap with endpoint schemas, OAuth flow, status codes, test cases
- `phase_1_tech_flow.md` section 4 -- IBKR Account Creation Flow with data requirements and ACATS setup
- `05-CONTEXT.md` -- All 24 implementation decisions (D-01 through D-24) with rationale
- `EC2-TWS-PRIMER.md` -- EC2 HA, recovery, and network architecture decisions

### Secondary (MEDIUM confidence)
- [IBKR Account Management Web API](https://www.interactivebrokers.com/campus/ibkr-api-page/web-api-account-management/) -- Official IBKR documentation (in beta)
- [IBKR Web API Reference](https://www.interactivebrokers.com/campus/ibkr-api-page/webapi-ref/) -- Endpoint reference
- [@stoqey/ib npm](https://www.npmjs.com/package/@stoqey/ib) -- Package info, version 1.5.3, last updated Oct 2025
- [IBC GitHub](https://github.com/IbcAlpha/IBC) -- IBC 3.23.0 release, configuration docs
- [Headless IB Gateway on Ubuntu](https://github.com/roblav96/headless-ib-gateway-installation-ubuntu-server) -- Community guide for EC2 setup

### Tertiary (LOW confidence)
- IBKR base64 encoding requirement for POST/PATCH bodies -- mentioned in IBKR campus docs and community sources but needs sandbox verification

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries verified against npm registry with current versions; IBKR API patterns confirmed against canonical docs
- Architecture: HIGH -- follows established Phase 4 patterns (EventBridge + Lambda, SAM + CDK, NestJS module structure); all decisions locked in CONTEXT.md
- Pitfalls: MEDIUM -- pitfalls 1 (base64) and 6 (token race condition) need sandbox verification; others are well-documented in community sources
- EC2/TWS Gateway: MEDIUM -- IBC 3.23.0 confirmed; Xvfb requirement confirmed via multiple sources; specific IB Gateway version compatibility with IBC needs testing

**Research date:** 2026-03-31
**Valid until:** 2026-04-30 (30 days -- IBKR API documentation is in beta and may change)
