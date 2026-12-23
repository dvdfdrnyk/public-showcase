---
phase: 5
slug: ibkr-custodial-accounts
status: draft
shadcn_initialized: true
preset: default (slate base, CSS variables)
created: 2026-03-30
---

# Phase 5 — UI Design Contract

> Visual and interaction contract for IBKR custodial account integration. Phase 5 is backend-dominant -- no standalone frontend screens are shipped. This contract defines the **copywriting, status states, and form validation rules** that downstream phases (7, 8) consume when rendering IBKR-related UI. It also defines the KYC data collection form contract for when a frontend form is built.

---

## Design System

| Property | Value |
|----------|-------|
| Tool | shadcn (existing in sterling-portfolio) |
| Preset | default style, slate base, CSS variables enabled |
| Component library | Radix UI (via shadcn) |
| Icon library | Lucide React (consistent with Phase 1) |
| Font | Inter (UI/forms/labels), system sans-serif (body text) |

**Note:** Phase 5 delivers API endpoints and backend services. The design system values here are inherited from the existing sterling-portfolio app and are provided for downstream phases that will render Phase 5 data. No new frontend screens are built in Phase 5 itself.

---

## Spacing Scale

Inherited from Phase 1 contract (no changes for Phase 5):

| Token | Value | Usage |
|-------|-------|-------|
| xs | 4px | Icon gaps, inline padding |
| sm | 8px | Compact element spacing, form field gaps |
| md | 16px | Default element spacing, form field vertical rhythm |
| lg | 24px | Card internal padding, form section spacing |
| xl | 32px | Section padding |
| 2xl | 48px | Major section breaks |
| 3xl | 64px | Page-level spacing |

Exceptions: none

---

## Typography

Inherited from Phase 1 contract. Phase 5 introduces no new typographic roles. The KYC form and status displays use the existing type scale:

| Role | Size | Weight | Line Height |
|------|------|--------|-------------|
| Body | 16px | 400 | 1.5 |
| Label | 12px | 400 | 1.4 |
| Heading | 24px | 400 | 1.3 |
| Display | 48px | 400 | 1.2 |

**Phase 5-specific usage:**
- KYC form field labels: Label role (12px, 400, uppercase, 0.2em tracking)
- IBKR status message: Body role (16px, 400)
- KYC section heading: Heading role (24px, 400)
- Validation error text: Label role (12px, 400) in destructive color

---

## Color

Inherited from Phase 1 monochromatic warm palette. Phase 5 introduces one semantic addition: a status-specific color for pending/active/failed states.

| Role | Value | Usage |
|------|-------|-------|
| Dominant (60%) | #121212 (midnight) | Page background, form section background |
| Secondary (30%) | #232323 (charcoal) | Card backgrounds, form input backgrounds, status card background |
| Accent (10%) | #EFECE7 (ivory) | Active status indicator dot, primary text on dark surfaces |
| Destructive | hsl(var(--destructive)) | Rejection status indicator, validation error text, "ibkr_failed" status badge |

**Status indicator colors (semantic subset of existing palette):**

| Status | Indicator | Text Color |
|--------|-----------|------------|
| pending_application | #A39C8F (stone) | #A39C8F (stone) |
| pending_review | #DEDEDE (silver) | #DEDEDE (silver) |
| active | #EFECE7 (ivory) | #EFECE7 (ivory) |
| rejected / ibkr_failed | hsl(var(--destructive)) | hsl(var(--destructive)) |

Accent reserved for: active IBKR status indicator, primary CTA button hover, primary text headings. No new accent usage introduced.

**Note:** The monochromatic warm palette (no blues, greens, golds) is a brand constraint from REQUIREMENTS.md Out of Scope. Status differentiation uses brightness hierarchy (stone < silver < ivory) rather than hue variation, with destructive red as the sole exception for failure states.

---

## Component Inventory

### No New Frontend Components Built in Phase 5

Phase 5 delivers backend services (IbkrModule, KYC endpoint, EC2 TWS Gateway). The following component contracts are defined for **downstream phases** that will render Phase 5 data:

### Contracted for Phase 7/8 (not built here)

| Component | Purpose | Data Source |
|-----------|---------|-------------|
| IbkrStatusCard | Displays IBKR account status with indicator dot + message | `GET /ibkr/account` |
| KycDataForm | Multi-field form for legal name, DOB, SSN, address, phone | `PATCH /profile/kyc-info` |
| OnboardingProgress | Linear stepper showing onboarding_status position | `users.onboarding_status` |

---

## Interaction Contracts

### IBKR Account Status Display

**Data source:** `GET /ibkr/account` returns `{ status, ibkr_account_id, rejection_reason }`

| State | Visual Treatment | User Action Available |
|-------|-----------------|----------------------|
| `pending_application` | Stone indicator dot + status message. No action available. | None -- system is processing |
| `pending_review` | Silver indicator dot + status message. "Check Status" link available. | Tap "Check Status" triggers `GET /ibkr/account/status-poll` |
| `active` | Ivory indicator dot + status message. Account ID shown as `U1234567`. | None -- complete state |
| `rejected` | Destructive indicator dot + status message. "Contact Support" link. | Tap opens support channel |

**Indicator dot spec:** 8px diameter circle, `border-radius: 50%`, inline before status text, 8px gap (sm token).

### KYC Data Collection Form

**Data source:** `PATCH /profile/kyc-info`

**Form fields (in order):**

| Field | Input Type | Placeholder / Label | Validation |
|-------|-----------|-------------------|------------|
| Legal first name | text | "LEGAL FIRST NAME" | Required. Must match government ID. |
| Legal last name | text | "LEGAL LAST NAME" | Required. Must match government ID. |
| Date of birth | date picker | "DATE OF BIRTH" | Required. Must be 18+ years old. Valid date. |
| SSN | masked text (XXX-XX-XXXX) | "SOCIAL SECURITY NUMBER" | Required. Exactly 9 digits. Masked after entry (shows last 4 only). |
| Street address | text | "STREET ADDRESS" | Required. |
| City | text | "CITY" | Required. |
| State | select (dropdown) | "STATE" | Required. US states from allowed list. |
| ZIP code | text | "ZIP CODE" | Required. 5 or 9 digits (XXXXX or XXXXX-XXXX). |
| Phone number | tel | "PHONE NUMBER" | Required. US phone format. |

**Form states:**

| State | Visual Treatment |
|-------|-----------------|
| **idle** | All fields empty, labels visible, CTA disabled until all fields valid |
| **filling** | Progressive validation -- field-level errors appear on blur, not on keystroke |
| **submitting** | CTA shows "Submitting..." and is disabled. All fields disabled. |
| **success** | Form replaced with confirmation: "Your information has been submitted." Onboarding stepper advances to `kyc_data_submitted`. |
| **error (validation)** | Field-level error text below the invalid field in destructive color. CTA remains disabled. |
| **error (server)** | Inline error below form: "We couldn't save your information. Please try again." Form remains editable. CTA re-enables. |

**Form layout:**

| Viewport | Layout |
|----------|--------|
| Desktop (>=640px) | Two-column grid: first/last name side by side, city/state/zip in a row, remaining fields full-width. 16px gap (md token). |
| Mobile (<640px) | Single column stack. All fields full-width. 16px gap (md token). |

**SSN handling:** Input is masked with bullet characters after the user leaves the field. Only last 4 digits remain visible (e.g., "***-**-1234"). The full value is submitted but never re-displayed after save. This is a security requirement per D-15.

### Onboarding Status Stepper

**Data source:** `users.onboarding_status`

Linear 5-step indicator showing the user's position in the onboarding funnel:

| Step | Status Value | Label |
|------|-------------|-------|
| 1 | `account_created` | "Account Created" |
| 2 | `kyc_data_submitted` | "Identity Submitted" |
| 3 | `ibkr_pending` | "Account Opening" |
| 4 | `active` | "Ready" |
| -- | `ibkr_failed` | "Action Required" (branches off step 3) |

**Visual treatment:** Horizontal stepper on desktop, vertical on mobile. Completed steps use ivory fill. Current step uses silver outline. Future steps use stone at 30% opacity. Failed state uses destructive color at step 3.

---

## Copywriting Contract

| Element | Copy | Source |
|---------|------|--------|
| Status: pending_application | "We're setting up your collateral account." | D-07 locked decision |
| Status: pending_review | "Your account is under review. This typically takes 1-5 business days." | D-07 locked decision |
| Status: active | "Your collateral account is ready." | D-07 locked decision |
| Status: rejected | "We were unable to open your collateral account. Please contact support." | D-07 locked decision |
| KYC form heading | "Verify Your Identity" | Phase 5 contract -- matches onboarding context |
| KYC form subheading | "We need a few details to open your collateral custody account." | Phase 5 contract -- explains why data is needed |
| KYC submit CTA | "Submit Information" | Specific verb + noun per contract requirement |
| KYC submitting state | "Submitting..." | Minimal, active verb |
| KYC success message | "Your information has been submitted." | Confirmation, no over-explanation |
| KYC server error | "We couldn't save your information. Please try again." | Problem + solution path |
| KYC validation: SSN invalid | "Enter a valid 9-digit Social Security Number." | Field-specific, actionable |
| KYC validation: age under 18 | "You must be at least 18 years old." | Clear, direct |
| KYC validation: ZIP invalid | "Enter a valid US ZIP code (5 or 9 digits)." | Format hint included |
| KYC validation: required field | "This field is required." | Generic fallback for empty required fields |
| Status poll button | "Check Status" | Action verb, minimal |
| Rejection support link | "Contact Support" | Direct, no apology |
| Onboarding step: failed | "Action Required" | Urgent but not alarming |
| Empty state (no IBKR account) | "Complete identity verification to open your collateral account." | Next step clearly stated |
| Demo account status | "Your collateral account is ready." (same as active) | D-17: demo accounts show active status |

**Tone:** Consistent with Phase 1 brand voice -- short sentences, no fluff, no apologies, no exclamation marks. Financial language is precise ("collateral account" not "investment account"). No use of "IBKR" or "Interactive Brokers" in user-facing copy -- always "collateral account" or "custody account."

**Forbidden in all Phase 5 user-facing copy:**
- "IBKR" or "Interactive Brokers" (internal implementation detail)
- "Sub-account" (internal terminology)
- "OAuth" / "API" / any technical jargon
- All forbidden phrases from Phase 1 contract (disrupting, democratizing, etc.)

---

## Responsive Contract

| Breakpoint | Width | Key Behaviors |
|------------|-------|---------------|
| Mobile | <640px | KYC form single-column. Status card full-width. Stepper vertical. |
| Tablet | 640px-1023px | KYC form two-column where applicable. Status card centered, max-width 480px. |
| Desktop | >=1024px | KYC form two-column grid. Status card within profile layout context. Stepper horizontal. |

---

## Registry Safety

| Registry | Blocks Used | Safety Gate |
|----------|-------------|-------------|
| shadcn official | Input, Button, Select, Card, Badge, Label | not required |
| Third-party | none | not applicable |

**Note:** The shadcn components listed above are contracted for use in downstream phases (7, 8) when building the KYC form and status display. Phase 5 itself ships no frontend code.

---

## Accessibility Baseline

| Concern | Requirement |
|---------|-------------|
| SSN field | `type="password"` with `inputmode="numeric"` for masked entry. `aria-label="Social Security Number"`. Never auto-complete (`autocomplete="off"`). |
| Status messages | Status text is rendered as visible content, not color-only. Indicator dots are decorative (`aria-hidden="true"`); status is conveyed by adjacent text. |
| Form validation | Error messages use `aria-describedby` linking error text to its field. Errors announced on blur via `aria-live="polite"` region. |
| Stepper | Uses `aria-current="step"` for active step. Completed steps include `aria-label` with "Complete" suffix. |
| Date of birth | Native date picker or three separate dropdowns (month/day/year) -- never a free-text field. Accessible to screen readers. |
| Phone number | `type="tel"` with `inputmode="tel"`. |

---

## Checker Sign-Off

- [ ] Dimension 1 Copywriting: PASS
- [ ] Dimension 2 Visuals: PASS
- [ ] Dimension 3 Color: PASS
- [ ] Dimension 4 Typography: PASS
- [ ] Dimension 5 Spacing: PASS
- [ ] Dimension 6 Registry Safety: PASS

**Approval:** pending
