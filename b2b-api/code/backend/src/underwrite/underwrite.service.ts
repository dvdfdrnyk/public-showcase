// underwrite.service.ts — the Mode-A synchronous underwrite (Req 1/2/8/11, D-18/29).
//
// The core product surface: eligibility → compute → decision_status → persist
// (no raw input) → audit once → meter once → serialize to the caller's tier.
//
// Modes B/C (Plan 09, Plaid-verified) and the bulk async variant (Plan 10) layer
// onto this. They MUST reuse the shared persist+audit+meter tail (persistAndMeter)
// so the once-per-underwrite audit + metering invariant (Req 9/11) and the
// no-raw-input promise (Req 8) hold for every mode. Mode A is the v1 DEFAULT and
// always carries self-reported provenance → apr_tier 'unconnected_30pct' (D-18).

import { Injectable } from '@nestjs/common';
import { runRiskCompute } from '@23-street/risk-core';
import { EligibilityAdapter } from './eligibility.adapter';
import { RiskInputAdapter } from './risk-input.adapter';
import { serialize } from './report.serializer';
import type { FullReport, TieredReport } from './report.types';
import { buildReportAnalytics, type ReportAnalytics } from './report.analytics';
import { ReportsRepository } from '../reports/reports.repository';
import { AuditService } from '../audit/audit.service';
import { MeteringService } from '../metering/metering.service';
import type { ApiKeyPrincipal } from '../auth/api-key.decorator';
import type { ModeARequestDto } from './dto/mode-a.dto';

/** Report schema version stamped on every persisted report (envelope field). */
const SCHEMA_VERSION = '1.0.0';

/**
 * Provenance → APR tier (D-18). Mode A is unconnected (raw JSON, not Plaid-verified)
 * → 30% APR. Modes B/C (Plaid Hosted Link / delegated token) are Plaid-verified →
 * connected_12pct / 1200 bps (Plan 09). The provenance is resolved server-side from
 * the input mode — NEVER from caller input.
 */
export type Provenance = 'unconnected_30pct' | 'connected_12pct';

const APR_BY_PROVENANCE: Record<Provenance, number> = {
  unconnected_30pct: 3000,
  connected_12pct: 1200,
};

/**
 * Configurable credit floor (D-18): a computed limit below this denies. Default
 * $0 means only a non-positive limit denies on the floor; set
 * UNDERWRITE_CREDIT_FLOOR_USD to raise it.
 */
function creditFloor(): number {
  return Number(process.env.UNDERWRITE_CREDIT_FLOOR_USD ?? 0);
}

/** The intermediate result the persist+audit+meter tail consumes. */
interface UnderwriteOutcome {
  decisionStatus: 'approved' | 'denied';
  creditLimit: number;
  ltv: number | null;
  reasonCodes: string[];
  inputsSummary: { positionCount: number; totalValue: number };
  /**
   * Captured analytics (Phase-9 expansion, Bucket A): VaR/CVaR + concentration +
   * portfolio value, projected from the otherwise-discarded runRiskCompute()
   * result. Null on the denial/ineligible path (no compute ran).
   */
  analytics: ReportAnalytics | null;
}

@Injectable()
export class UnderwriteService {
  constructor(
    private readonly eligibility: EligibilityAdapter,
    private readonly riskInput: RiskInputAdapter,
    private readonly reports: ReportsRepository,
    private readonly audit: AuditService,
    private readonly metering: MeteringService,
  ) {}

  /**
   * Mode-A synchronous underwrite. Returns the tier-minimized report.
   *
   * @param dto       the validated Mode-A request body
   * @param principal the guard-attached API-key principal (account/env/tier)
   * @param sourceIP  caller IP for the audit row (defaults to 'unknown')
   */
  async underwriteModeA(
    dto: ModeARequestDto,
    principal: ApiKeyPrincipal,
    sourceIP = 'unknown',
  ): Promise<TieredReport> {
    // Mode A → self-reported provenance (D-18).
    return this.underwriteFromPortfolio(dto, principal, 'unconnected_30pct', sourceIP);
  }

  /**
   * The SHARED, provenance-parameterized underwrite path. Mode A (self-reported)
   * and Modes B/C (Plaid-verified) all route through here — the ONLY difference is
   * the provenance → apr_tier/apr_bps stamp (D-18). Eligibility → compute → decision
   * → the shared persist+audit+meter tail. The portfolio is a ModeARequestDto-shaped
   * value; for Modes B/C it is the Plaid-ingested holdings (compute-then-discard, the
   * raw holdings are NEVER persisted — Req 8).
   *
   * @param provenance 'unconnected_30pct' (Mode A) | 'connected_12pct' (Modes B/C)
   */
  async underwriteFromPortfolio(
    dto: ModeARequestDto,
    principal: ApiKeyPrincipal,
    provenance: Provenance,
    sourceIP = 'unknown',
  ): Promise<TieredReport> {
    const inputsSummary = this.summarize(dto);
    const eligibility = this.eligibility.toEligibility(dto);

    let outcome: UnderwriteOutcome;

    if (eligibility.outcome !== 'eligible') {
      // D-29: ECOA adverse-action reasons — reason_codes exposed at full tier only; base/standard tiers see a denial without reason detail (see 09-CONTEXT.md D-29)
      outcome = {
        decisionStatus: 'denied',
        creditLimit: 0,
        ltv: null,
        reasonCodes: eligibility.reasonCodes.map((r) => r.code),
        inputsSummary,
        // Ineligible: no compute ran, so there are no analytics to capture.
        analytics: null,
      };
    } else {
      const compute = runRiskCompute(this.riskInput.toComputeInput(dto));
      const creditLimit = compute.credit.creditLim;
      // D-29: the floor-breach denial reuses the same reason-code-tier-gating
      // rationale above — a denied report's reason_codes (when present) stay
      // full-tier only; base/standard see a bare denial (09 D-29).
      const denied = creditLimit < creditFloor();
      outcome = {
        decisionStatus: denied ? 'denied' : 'approved',
        creditLimit,
        ltv: compute.credit.adjustedLTV,
        reasonCodes: [],
        inputsSummary,
        // Phase-9 expansion (Bucket A): CAPTURE the VaR/CVaR + concentration the
        // engine already computed (previously discarded). Portfolio value is the
        // submitted total (inputs_summary.totalValue) — see summarize()/WR-08.
        analytics: buildReportAnalytics(compute, inputsSummary.totalValue),
      };
    }

    return this.persistAndMeter(dto, principal, outcome, provenance, sourceIP);
  }

  /**
   * Shared tail — persist (no raw input), audit once, meter once, serialize.
   * Modes B/C (Plan 09) and the bulk path (Plan 10) MUST call this so the
   * once-per-underwrite audit+metering invariant holds on EVERY path (approved,
   * denied, classifier_error). If a new mode path is added it MUST route here.
   */
  private async persistAndMeter(
    dto: ModeARequestDto,
    principal: ApiKeyPrincipal,
    outcome: UnderwriteOutcome,
    provenance: Provenance,
    sourceIP: string,
  ): Promise<TieredReport> {
    // Persist the COMPUTED report only. inputs_summary is a counts/value summary —
    // dto.positions (the raw portfolio) is NEVER written (Req 8).
    const row = await this.reports.create({
      accountId: principal.accountId,
      env: principal.env,
      subjectRef: dto.subject_ref,
      schemaVersion: SCHEMA_VERSION,
      decisionStatus: outcome.decisionStatus,
      // D-18: provenance resolved server-side from the input mode (never caller input).
      aprTier: provenance,
      aprBps: APR_BY_PROVENANCE[provenance],
      creditLimit: outcome.creditLimit,
      ltv: outcome.ltv,
      reasonCodes: outcome.reasonCodes,
      inputsSummary: outcome.inputsSummary,
      // Phase-9 expansion (Bucket A / DEP-1): persist the captured analytics blob
      // (computed OUTPUT — VaR/CVaR + concentration + portfolio value; never raw
      // input). Null on denial/ineligible. Cast through unknown because the
      // ReportAnalytics shape is wider than the repo's Record<string, unknown>.
      analytics: (outcome.analytics as unknown as Record<string, unknown> | null) ?? null,
      computedAt: new Date(),
    });

    // Exactly one append-only audit row per underwrite (Req 9).
    await this.audit.record({
      apiKeyId: principal.apiKeyId,
      endpoint: 'POST /v1/underwrite',
      subjectRef: dto.subject_ref,
      outcome: outcome.decisionStatus,
      sourceIP,
    });

    // Exactly one meter increment per underwrite, on EVERY path (Req 11 call-site).
    this.metering.increment({
      apiKeyId: principal.apiKeyId,
      accountId: principal.accountId,
      tier: principal.outputTier,
      endpoint: 'POST /v1/underwrite',
      isUnderwrite: true,
    });

    return serialize(this.toFullReport(row), principal.outputTier);
  }

  /**
   * Summarize the input to counts/value only — never the raw positions (Req 8).
   *
   * WR-08 (09-REVIEW): `totalValue` is the RAW SUBMITTED total — cash_value plus
   * the value of EVERY submitted position. It is NOT the scored-collateral total:
   * risk-input.adapter.toComputeInput drops non-equity / tickerless positions
   * from the compute universe (eligibility gates them), so the value the engine
   * actually treated as collateral can be lower. This field therefore reflects
   * what the caller SUBMITTED, not what backed the credit_limit decision; treat
   * it as the submitted total, not the scored collateral.
   */
  private summarize(dto: ModeARequestDto): { positionCount: number; totalValue: number } {
    let totalValue = dto.cash_value ?? 0;
    for (const p of dto.positions) totalValue += p.value;
    return { positionCount: dto.positions.length, totalValue };
  }

  /**
   * Map the persisted report row (Prisma camelCase) to the FullReport envelope.
   *
   * KNOWN DRY VIOLATION: this mapper is duplicated in reports.controller.ts
   * (the read path). Both MUST stay in sync — see toFullReportRow() there.
   */
  private toFullReport(row: {
    id: string;
    subjectRef: string;
    env: string;
    schemaVersion: string;
    decisionStatus: string;
    aprTier: string;
    aprBps: number | null;
    creditLimit: number;
    ltv: number | null;
    reasonCodes: string[];
    inputsSummary: unknown;
    analytics?: unknown;
    computedAt: Date | string;
  }): FullReport {
    return toFullReportRow(row);
  }
}

/**
 * Shared row → FullReport projection (Phase-9 expansion). Lives at module scope so
 * BOTH toFullReport sites (this service AND reports.controller.ts) project the
 * SAME shape — the analysis doc's known DRY violation, now centralized here so the
 * new analytics fields cannot drift between write-time and read-time mapping.
 */
export function toFullReportRow(row: {
  id: string;
  subjectRef: string;
  env: string;
  schemaVersion: string;
  decisionStatus: string;
  aprTier: string;
  aprBps: number | null;
  creditLimit: number;
  ltv: number | null;
  reasonCodes: string[];
  inputsSummary: unknown;
  analytics?: unknown;
  computedAt: Date | string;
}): FullReport {
  const analytics = (row.analytics as ReportAnalytics | null | undefined) ?? null;
  const inputs = (row.inputsSummary as Record<string, unknown> | null) ?? {};
  // F1: portfolio_value lives in the analytics blob on the computed path; fall back
  // to the persisted inputs_summary.totalValue on the denial/ineligible path so the
  // base-tier field is still populated (0 when neither is present).
  const portfolioValue =
    analytics?.portfolio_value ??
    (typeof inputs.totalValue === 'number' ? inputs.totalValue : 0);

  return {
    report_id: row.id,
    subject_ref: row.subjectRef,
    env: row.env as 'sandbox' | 'live',
    schema_version: row.schemaVersion,
    credit_limit: row.creditLimit,
    decision_status: row.decisionStatus,
    apr_tier: row.aprTier,
    portfolio_value: portfolioValue,
    ltv: row.ltv ?? 0,
    apr_bps: row.aprBps ?? 0,
    computedAt:
      row.computedAt instanceof Date ? row.computedAt.toISOString() : String(row.computedAt),
    reason_codes: row.reasonCodes,
    inputs,
    var: analytics?.var ?? null,
    concentration: analytics?.concentration ?? null,
  };
}
