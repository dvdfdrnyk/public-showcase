import { Injectable, Logger } from '@nestjs/common';
import type {
  Holding,
  Security as PlaidSecurity,
  AccountBase,
  OptionContract,
  FixedIncome,
} from 'plaid';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { classifyHoldings, evaluateEligibility } from '@23-street/risk-core';
import { EligibilityEventsService } from './eligibility-events.service';
import { REASON_CODES, SEVERITY_BY_CODE } from '@23-street/risk-core';
import type { EligibilityOutcome, EligibilityReasonCode, RefreshTrigger } from '@23-street/risk-core';

/**
 * Phase 5.1 D-06: NestJS service — the public API for eligibility.
 *
 * Consumed by:
 *   - PortfolioRefreshService (D-04 scheduled trigger): passes a Prisma.TransactionClient
 *     via the afterPersistInTx callback so the row write commits in the same
 *     prisma.$transaction as the holdings refresh.
 *   - PortfolioController.refresh (D-04 on_demand trigger): same callback shape.
 *   - PortfolioController.summary (D-10 Option P): reads getLatest + getMostRecentConfirmed
 *     and short-circuits non-eligible outcomes BEFORE invoking RiskEngineService.assess.
 *
 * Schema dependency (Phase 5.1a, migration 20260513140854_extend_security_for_eligibility):
 *   The 6 new optional Security columns — subtype, isCashEquivalent, marketIdentifierCode,
 *   cfiCode, optionContract Json?, fixedIncome Json? — are READ DIRECTLY by this service
 *   when adapting DB rows back into Plaid-shaped inputs for the classifier. No TODO
 *   (phase-5.1-followup) hard-coded nulls remain — the upsertSecurities path already
 *   persists every value Plaid forwards.
 */

// D-07: 24h max decision lag for partial multi-leg classification (Plan 04 truths line 13).
// Boundary semantics: comparison is `priorEvaluatedAt >= (now - 24h)`. At exactly 24h
// elapsed, the prior row IS still within the window and the grace is EXPIRED. At 24h+1ms
// the prior row falls OUTSIDE the window and a FRESH grace begins.
const D07_GRACE_WINDOW_MS = 24 * 60 * 60 * 1000;

// D-04: callers that already hold a transaction (e.g. PortfolioService.refreshHoldings
// via the afterPersistInTx callback) pass `tx` so the eligibility row writes inside
// the same prisma.$transaction as the holdings refresh.
type DbClient = PrismaService | Prisma.TransactionClient;

/**
 * Result of {@link EligibilityService.evaluate}.
 *
 * WR-02/WR-03: `publishEvent` is a deferred closure — callers invoke it AFTER
 * the surrounding `prisma.$transaction` commits so the EventBridge round-trip
 * latency doesn't block tx commit (D-09 "no internal blocking on event
 * delivery"). The closure already captures the (previousOutcome, currentOutcome)
 * pair so it has no remaining DB reads. The publisher itself swallows its own
 * errors per D-09 best-effort delivery; callers don't need their own try/catch.
 *
 * Empty-portfolio fast paths (no row written) return a no-op publishEvent that
 * resolves immediately with no side effects.
 */
export interface EligibilityEvaluateResult {
  outcome: EligibilityOutcome;
  publishEvent: () => Promise<void>;
}

@Injectable()
export class EligibilityService {
  private readonly logger = new Logger(EligibilityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EligibilityEventsService,
  ) {}

  /**
   * Public API: classify + gate the user's current holdings and write one
   * eligibility_evaluations row (D-03). Returns the resulting EligibilityOutcome
   * for the caller (D-10 controller short-circuit).
   *
   * @param userId       the application user owning the PortfolioHolding rows.
   * @param refreshTrigger which Plaid refresh pipeline produced this evaluation
   *                       — persisted on the eligibility_evaluations row for D-04 audit.
   * @param tx           OPTIONAL — when provided, all DB reads + the row write
   *                     happen on this Prisma.TransactionClient. Callers using
   *                     PortfolioService.refreshHoldings's afterPersistInTx callback
   *                     pass `tx` to land the row in the SAME transaction as the
   *                     holdings refresh (D-04 atomicity).
   */
  async evaluate(
    userId: string,
    refreshTrigger: RefreshTrigger,
    tx?: Prisma.TransactionClient,
  ): Promise<EligibilityEvaluateResult> {
    const dbClient: DbClient = tx ?? this.prisma;

    // 1. Fetch holdings + (joined) securities — Phase 5.1a extended columns are
    // available on `security.*` directly.
    const dbHoldings = await dbClient.portfolioHolding.findMany({
      where: { userId },
      include: { security: true },
    });

    if (dbHoldings.length === 0) {
      // Empty / unconnected pass-through — no eligibility_evaluation row written.
      // Controller falls through to RiskEngineService.assess which handles
      // activeItemCount === 0 via unconnected_30pct.
      this.logger.log(
        `eligibility skipped: user=${userId.slice(0, 8)}... has no holdings (unconnected pass-through)`,
      );
      return {
        outcome: {
          outcome: 'eligible',
          reasonCodes: [],
          filteredHoldingIds: new Set(),
          engineInvoked: true,
        },
        // No row was written → nothing to broadcast. WR-02/WR-03 keeps the
        // closure shape uniform so callers don't branch on null.
        publishEvent: async () => {},
      };
    }

    // 2. Adapt DB rows → Plaid-shaped inputs.
    //
    // 5.1a SCHEMA CONSUMPTION: subtype, isCashEquivalent, marketIdentifierCode,
    // cfiCode, optionContract, fixedIncome are now LIVE columns. Read them
    // directly — no TODO(phase-5.1-followup) hard-coded nulls.
    //
    // JSONB null handling: upsertSecurities writes Prisma.JsonNull (JSON `null`)
    // for absent OptionContract / FixedIncome, so reading back gives JavaScript
    // `null` (NOT Prisma.DbNull, NOT undefined). `=== null` is the correct
    // absence check.
    const holdingKeyToDbId = new Map<string, string>();
    const seenSecurityIds = new Set<string>();
    const seenAccountIds = new Set<string>();
    const plaidHoldings: Holding[] = [];
    const plaidSecurities: PlaidSecurity[] = [];
    const plaidAccounts: AccountBase[] = [];

    for (const h of dbHoldings) {
      const key = `${h.plaidAccountId}:${h.security.plaidSecurityId}`;
      holdingKeyToDbId.set(key, h.id);

      plaidHoldings.push({
        account_id: h.plaidAccountId,
        security_id: h.security.plaidSecurityId,
        quantity: Number(h.quantity),
        institution_value: h.institutionValue !== null ? Number(h.institutionValue) : null,
        institution_price: h.institutionPrice !== null ? Number(h.institutionPrice) : null,
        cost_basis: h.costBasis !== null ? Number(h.costBasis) : null,
        iso_currency_code: h.isoCurrencyCode,
        unofficial_currency_code: null,
        vested_quantity: h.vestedQuantity !== null ? Number(h.vestedQuantity) : null,
        vested_value: null,
        institution_price_as_of: h.priceAsOf ? h.priceAsOf.toISOString().slice(0, 10) : null,
      } as Holding);

      if (!seenSecurityIds.has(h.security.plaidSecurityId)) {
        seenSecurityIds.add(h.security.plaidSecurityId);
        // 5.1a columns read DIRECTLY from the Prisma row:
        const optionContract =
          h.security.optionContract === null
            ? null
            : (h.security.optionContract as unknown as OptionContract);
        const fixedIncome =
          h.security.fixedIncome === null
            ? null
            : (h.security.fixedIncome as unknown as FixedIncome);

        plaidSecurities.push({
          security_id: h.security.plaidSecurityId,
          ticker_symbol: h.security.tickerSymbol,
          cusip: h.security.cusip,
          isin: h.security.isin,
          name: h.security.name,
          type: h.security.type,
          subtype: h.security.subtype, // 5.1a
          option_contract: optionContract, // 5.1a
          fixed_income: fixedIncome, // 5.1a
          iso_currency_code: h.security.isoCurrencyCode,
          unofficial_currency_code: null,
          market_identifier_code: h.security.marketIdentifierCode, // 5.1a
          cfi_code: h.security.cfiCode, // 5.1a
          is_cash_equivalent: h.security.isCashEquivalent, // 5.1a
          close_price: h.security.closePrice !== null ? Number(h.security.closePrice) : null,
          close_price_as_of: h.security.closePriceAsOf
            ? h.security.closePriceAsOf.toISOString().slice(0, 10)
            : null,
        } as PlaidSecurity);
      }

      if (!seenAccountIds.has(h.plaidAccountId)) {
        seenAccountIds.add(h.plaidAccountId);
        plaidAccounts.push({
          account_id: h.plaidAccountId,
          type: 'investment',
          subtype: 'brokerage',
        } as AccountBase);
      }
    }

    // 3. Classify + gate, with D-08 fail-closed wrap (WR-05: narrowed to ONLY
    // the pure-function classifier + gate. The D-07 grace lookup at step 4 has
    // its own error handling inside maybeApplyD07Grace so a transient Prisma
    // fault on the grace query can't coerce a legitimate hard_reject into
    // classifier_error and deny the user their 24h grace window).
    const detectedAt = new Date();
    let outcome: EligibilityOutcome;
    let snapshot: unknown = {};
    try {
      const classification = classifyHoldings(plaidHoldings, plaidSecurities, plaidAccounts);
      snapshot = { positions: classification.positions, strategies: classification.strategies };
      outcome = evaluateEligibility(classification, refreshTrigger);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown classifier error';
      // PII-redacted log: ONLY structural counts + errMsg + masked userId.
      // T-5.1-PII1 mitigation — never log raw holdings/securities/tickers.
      this.logger.error(
        { errMsg: message, holdingCount: plaidHoldings.length, securityCount: plaidSecurities.length },
        `classifier_error fail-closed (D-08): user=${userId.slice(0, 8)}...`,
      );
      // WR-04: persist the error message into the snapshot's `error` field so
      // operators reading CloudWatch alarms can correlate to the row via
      // `classified_positions_snapshot->>'error'`. JSONB round-trip — no
      // migration. The deserializer at deserializeRow() reads this back for
      // the classifier_error case.
      snapshot = { error: message };
      outcome = {
        outcome: 'classifier_error',
        reasonCodes: [
          {
            code: REASON_CODES.classifier_error,
            tier: 'unknown',
            section: 'A',
            severity: SEVERITY_BY_CODE.classifier_error,
            position_ids: [],
            detected_at: detectedAt.toISOString(),
          },
        ],
        engineInvoked: false,
        errorMessage: message,
      };
    }

    // 4. D-07 grace check. No-op for classifier_error (the helper returns
    // early when outcome is not hard_reject). maybeApplyD07Grace catches its
    // own Prisma errors (WR-05) — a failed grace lookup is treated as
    // "no prior in window" → fresh grace → pending_classification, so the
    // user keeps their 24h grace window even on transient DB hiccups.
    outcome = await this.maybeApplyD07Grace(userId, outcome, dbClient, detectedAt);

    // 5. Remap classifier holdingIds (`${accountId}:${securityId}` keys) →
    // DB UUIDs. Keys not present in the map (shouldn't happen for legitimate
    // inputs) fall through to the original string defensively.
    if ('reasonCodes' in outcome) {
      for (const rc of outcome.reasonCodes) {
        rc.position_ids = rc.position_ids.map((k) => holdingKeyToDbId.get(k) ?? k);
      }
    }
    if (outcome.outcome === 'eligible') {
      const remapped = new Set<string>();
      for (const id of outcome.filteredHoldingIds) {
        remapped.add(holdingKeyToDbId.get(id) ?? id);
      }
      outcome = { ...outcome, filteredHoldingIds: remapped };
    }

    // 6. Read the prior row BEFORE writing the new one (transition-delta
    // capture for D-09). Moved up from step 7 per WR-02/WR-03 so the event
    // publish closure can be returned to the caller without any post-write
    // DB reads — every async step that runs inside the D-04 tx is now a
    // step the row write actually depends on. Pre-write read means we can
    // also drop the `NOT: { evaluatedAt: detectedAt }` filter the post-write
    // version needed.
    //
    // Wrapped in try/catch so a transient Prisma fault on the prior-row read
    // never cascades into the caller's holdings-refresh path; the publish
    // closure just becomes a no-op for that evaluation.
    let previousOutcome: EligibilityOutcome | null = null;
    try {
      const previousRow = await dbClient.eligibilityEvaluation.findFirst({
        where: { userId },
        orderBy: { evaluatedAt: 'desc' },
      });
      previousOutcome = previousRow ? this.deserializeRow(previousRow) : null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown';
      this.logger.warn(`prior-row lookup failed (event-publish path): ${msg}`);
    }

    // 7. Persist the eligibility_evaluations row — D-03. When `tx` is provided,
    // this commits in the SAME transaction as the holdings refresh (D-04).
    await dbClient.eligibilityEvaluation.create({
      data: {
        userId,
        evaluatedAt: detectedAt,
        outcome: outcome.outcome,
        reasonCodes: outcome.reasonCodes as unknown as Prisma.InputJsonValue,
        classifiedPositionsSnapshot: snapshot as Prisma.InputJsonValue,
        engineInvoked: outcome.engineInvoked,
        refreshTrigger,
      },
    });

    this.logger.log(
      `eligibility: user=${userId.slice(0, 8)}... outcome=${outcome.outcome} engineInvoked=${outcome.engineInvoked} trigger=${refreshTrigger}`,
    );

    // 8. D-09: prepare the EligibilityOutcomeChanged publish closure. WR-02/
    // WR-03 — DO NOT fire it here. The publisher round-trips to EventBridge in
    // production; firing inside the D-04 tx would block tx commit on a network
    // call. Caller invokes after `prisma.$transaction` resolves.
    //
    // The publisher swallows its own errors per D-09 best-effort delivery, so
    // the closure is safe to await without try/catch at the call site.
    const finalOutcome = outcome;
    const finalPrevious = previousOutcome;
    return {
      outcome: finalOutcome,
      publishEvent: () => this.events.publish(userId, finalPrevious, finalOutcome),
    };
  }

  /**
   * Public API: read the most recent eligibility_evaluations row for a user.
   * Returns null when the user has never been evaluated. Used by
   * PortfolioController (D-10 primary gate read).
   */
  async getLatest(userId: string): Promise<EligibilityOutcome | null> {
    const row = await this.prisma.eligibilityEvaluation.findFirst({
      where: { userId },
      orderBy: { evaluatedAt: 'desc' },
    });
    if (!row) return null;
    return this.deserializeRow(row);
  }

  /**
   * Public API: read the most recent CONFIRMED outcome — i.e., the most recent
   * row whose outcome is NOT 'pending_classification' or 'classifier_error'.
   * Used by PortfolioController per D-10b: when the latest row is
   * pending_classification, the controller falls back to the most recent
   * confirmed outcome so pending is purely internal and never surfaces.
   */
  async getMostRecentConfirmed(userId: string): Promise<EligibilityOutcome | null> {
    const row = await this.prisma.eligibilityEvaluation.findFirst({
      where: {
        userId,
        outcome: { notIn: ['pending_classification', 'classifier_error'] },
      },
      orderBy: { evaluatedAt: 'desc' },
    });
    if (!row) return null;
    return this.deserializeRow(row);
  }

  /**
   * D-07: when the gate emits hard_reject driven ONLY by `lone_leg_no_cover`,
   * check whether the SAME user already has a prior row with `lone_leg_no_cover`
   * within the 24h window. If yes, the second observation confirms the rejection
   * (grace EXPIRED). If no, downgrade to pending_classification (fresh grace).
   *
   * 24h boundary semantics (PAUSED.md item #8 / Warning #9):
   *   `priorEvaluatedAt >= (now - 24h)` (gte is inclusive of windowStart).
   *   At evaluatedAt === windowStart (i.e. exactly 24h elapsed) → still within
   *   window → grace EXPIRED → hard_reject. At evaluatedAt < windowStart →
   *   outside window → fresh grace → pending_classification.
   */
  private async maybeApplyD07Grace(
    userId: string,
    outcome: EligibilityOutcome,
    dbClient: DbClient,
    detectedAt: Date,
  ): Promise<EligibilityOutcome> {
    if (outcome.outcome !== 'hard_reject') return outcome;
    const hardRejectReasons = outcome.reasonCodes.filter((r) => r.severity === 'hard_reject');
    const onlyLoneLeg =
      hardRejectReasons.length > 0 &&
      hardRejectReasons.every((r) => r.code === REASON_CODES.lone_leg_no_cover);
    if (!onlyLoneLeg) return outcome;

    const windowStart = new Date(detectedAt.getTime() - D07_GRACE_WINDOW_MS);

    // WR-05: a transient Prisma fault on the grace lookup MUST NOT cascade
    // into classifier_error. Treat lookup failure as "no prior row in window"
    // → fall through to fresh grace → pending_classification. The next refresh
    // re-evaluates; user keeps their 24h grace window.
    let priorWithinWindow: { reasonCodes: unknown } | null = null;
    try {
      priorWithinWindow = await dbClient.eligibilityEvaluation.findFirst({
        where: { userId, evaluatedAt: { gte: windowStart } },
        orderBy: { evaluatedAt: 'desc' },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown';
      this.logger.warn(
        `D-07 grace lookup failed for user=${userId.slice(0, 8)}... (${msg}); treating as fresh grace (no prior row in window)`,
      );
      // priorWithinWindow stays null → fall through to fresh-grace branch.
    }

    if (priorWithinWindow) {
      const priorCodes =
        (priorWithinWindow.reasonCodes as unknown as EligibilityReasonCode[]) ?? [];
      if (priorCodes.some((r) => r.code === REASON_CODES.lone_leg_no_cover)) {
        // Same lone leg observed within 24h — grace EXPIRED → confirm hard_reject.
        return outcome;
      }
    }
    // Fresh grace (no prior lone-leg row within 24h, OR grace-lookup failed
    // and we're treating it as fresh per WR-05 fail-safe).
    return {
      outcome: 'pending_classification',
      reasonCodes: outcome.reasonCodes,
      engineInvoked: false,
    };
  }

  /**
   * Deserialize a persisted eligibility_evaluations row back into the
   * EligibilityOutcome discriminated union. JSONB columns come back as
   * `unknown` — we trust the schema to have persisted a typed shape.
   */
  private deserializeRow(row: {
    outcome: string;
    reasonCodes: unknown;
    engineInvoked: boolean;
    classifiedPositionsSnapshot: unknown;
  }): EligibilityOutcome {
    const reasonCodes = (row.reasonCodes as EligibilityReasonCode[]) ?? [];
    switch (row.outcome) {
      case 'eligible': {
        const filteredHoldingIds = new Set<string>();
        for (const r of reasonCodes) {
          if (r.severity === 'position_drop') {
            for (const id of r.position_ids) filteredHoldingIds.add(id);
          }
        }
        return { outcome: 'eligible', reasonCodes, filteredHoldingIds, engineInvoked: true };
      }
      case 'soft_demote':
        return {
          outcome: 'soft_demote',
          reasonCodes,
          // WR-01 CONFIG-DRIFT-RISK: hardcoded $1,500 fallback — sync with
          // risk-engine config when Phase 6.5 lands. The risk-engine emits the
          // same $1,500 for unconnected_30pct via UNCONNECTED_DEFAULT_LIMIT in
          // risk-engine.service.ts; if the LendAPI demoted tier moves to a
          // different limit (e.g. apr_tier_22 at $2,500), this constant must
          // change in lockstep. Path (b) per REVIEW.md WR-01 — comment only,
          // no schema migration.
          fallbackLimit: 1500,
          engineInvoked: false,
        };
      case 'hard_reject':
        return { outcome: 'hard_reject', reasonCodes, engineInvoked: false };
      case 'pending_classification':
        return { outcome: 'pending_classification', reasonCodes, engineInvoked: false };
      case 'classifier_error': {
        // WR-04: extract the error message persisted into the JSONB snapshot
        // by step 3's catch branch (`snapshot = { error: message }`). Falls
        // back to the legacy placeholder for older rows that pre-date this
        // fix (snapshot was `{}` then).
        const snapshot = (row.classifiedPositionsSnapshot ?? {}) as {
          error?: unknown;
        };
        const errorMessage =
          typeof snapshot.error === 'string' && snapshot.error.length > 0
            ? snapshot.error
            : 'see persisted snapshot';
        return {
          outcome: 'classifier_error',
          reasonCodes,
          engineInvoked: false,
          errorMessage,
        };
      }
      default:
        return {
          outcome: 'classifier_error',
          reasonCodes: [],
          engineInvoked: false,
          errorMessage: `unknown outcome: ${row.outcome}`,
        };
    }
  }
}
