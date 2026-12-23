import { Injectable, Logger } from '@nestjs/common';
import type { EligibilityOutcome, EligibilityReasonCode } from '@23-street/risk-core';

/**
 * Phase 5.1 D-09: EligibilityOutcomeChanged event emission.
 *
 * Emitted on outcome transitions by EligibilityService.evaluate AFTER the
 * eligibility_evaluations row commits. Event delivery is best-effort —
 * Phase 5.1 writes the DB row first, then emits (CONTEXT.md D-09):
 *
 *   > No internal blocking on event delivery — Phase 5.1 writes the DB row
 *   > first, then emits.
 *
 * Consumers (Phase 6.5 LendAPI, future NotificationModule, audit pipeline)
 * subscribe asynchronously.
 *
 * ## Local-dev vs production path
 *
 * Local-dev / CI / test environments: log-only. No AWS credentials present,
 * `@aws-sdk/client-eventbridge` is NOT installed in apps/api/package.json
 * (deferred until the CDK monitoring stack lands in a future infra phase).
 * In log-only mode, the publisher emits a nestjs-pino structured log line
 * carrying the full payload at INFO and returns.
 *
 * Production (AWS-deployed): when @aws-sdk/client-eventbridge is installed
 * AND `process.env.AWS_REGION` is set AND NODE_ENV !== 'test', the service
 * lazy-imports the SDK and calls PutEventsCommand with the payload. The
 * lazy import keeps the service buildable today (SDK not on disk) — once
 * the CDK monitoring stack adds the SDK to package.json, the dynamic import
 * resolves and PutEventsCommand fires for real.
 *
 *   TODO(phase-5.1-aws): once `@aws-sdk/client-eventbridge` lands in
 *   apps/api/package.json (alongside the CDK monitoring stack work), this
 *   service should switch to a top-level static import. Until then, the
 *   dynamic `await import(...)` keeps the build green without the SDK.
 *
 * ## Bus naming (Claude's-Discretion per CONTEXT.md)
 *
 * Per CONTEXT.md "EligibilityOutcomeChanged event format / EventBridge bus
 * name — align with Phase 6 D-19 event-bus naming convention" — Phase 6
 * isn't planned yet. Forward-compatible suggestion: name the bus
 * `23-street.eligibility`; runtime uses whatever `ELIGIBILITY_EVENT_BUS_NAME`
 * env var resolves to so future renaming is a config-only change. Default
 * is the AWS account-default bus (`default`).
 *
 * ## Payload privacy (threat T-5.1-EVENT-PRIV)
 *
 * The Detail payload contains ONLY:
 *   { userId, previous_outcome, new_outcome, reason_codes_added,
 *     reason_codes_removed, timestamp }
 *
 * No position_ids, no classified_positions snapshot, no raw holdings. The
 * full snapshot lives in the eligibility_evaluations DB row (cascade-delete
 * on user removal). The event is a fan-out signal carrying only opaque
 * outcome + reason-code strings — even a misconfigured cross-account
 * consumer cannot harvest PII via this channel.
 *
 * TODO(phase-6.5-or-later): EventBridge bus policy — restrict subscribers to
 * known AWS account principals (T-5.1-EVENT-AUTH primary mitigation, deferred
 * to LendAPI consumer wire-up in Phase 6.5). Payload privacy via the closed
 * 6-key schema (T-5.1-EVENT-PRIV above) is the active mitigation in Phase
 * 5.1; bus-policy lockdown is defense-in-depth that lands alongside the first
 * real cross-account subscriber.
 *
 * ## Transition detection
 *
 * `publish(userId, previous, current)` is a no-op when:
 *   - previous !== null AND
 *   - previous.outcome === current.outcome AND
 *   - reason codes are identical (same code set, by .code field)
 *
 * Otherwise the event publishes. This eliminates event noise on no-change
 * refreshes (the common case once steady-state is reached).
 */
@Injectable()
export class EligibilityEventsService {
  private readonly logger = new Logger(EligibilityEventsService.name);
  private readonly busName = process.env.ELIGIBILITY_EVENT_BUS_NAME || 'default';

  async publish(
    userId: string,
    previous: EligibilityOutcome | null,
    current: EligibilityOutcome,
  ): Promise<void> {
    try {
      if (!this.shouldPublish(previous, current)) return;

      const payload = this.buildPayload(userId, previous, current);

      // Test + local-dev: log-only. No AWS call, no SDK dependency.
      if (process.env.NODE_ENV === 'test' || !process.env.AWS_REGION) {
        this.logger.log(
          { ...payload, mode: 'log-only' },
          `[eligibility-event] ${payload.previous_outcome ?? 'null'} -> ${payload.new_outcome}`,
        );
        return;
      }

      // Production: publish to EventBridge.
      // TODO(phase-5.1-aws): once @aws-sdk/client-eventbridge is installed in
      // apps/api/package.json (alongside the CDK monitoring stack), switch
      // this lazy import to a top-level static import.
      //
      // @ts-expect-error — the SDK module is intentionally NOT installed in
      //   apps/api/package.json for Phase 5.1 (local-mvp build); the dynamic
      //   import is gated by the NODE_ENV !== 'test' && AWS_REGION env check
      //   above and only fires in production-AWS environments. The `.catch()`
      //   handles the case where the SDK is missing at runtime (production
      //   before CDK lands) and falls back to log-only.
      const sdk: any = await import('@aws-sdk/client-eventbridge').catch(
        () => null,
      );
      if (!sdk || !sdk.EventBridgeClient || !sdk.PutEventsCommand) {
        this.logger.warn(
          { ...payload },
          '[eligibility-event] @aws-sdk/client-eventbridge not installed — falling back to log-only',
        );
        return;
      }
      const { EventBridgeClient, PutEventsCommand } = sdk;
      const client = new EventBridgeClient({});
      await client.send(
        new PutEventsCommand({
          Entries: [
            {
              Source: '23-street.eligibility',
              DetailType: 'EligibilityOutcomeChanged',
              EventBusName: this.busName,
              Detail: JSON.stringify(payload),
              Time: new Date(),
            },
          ],
        }),
      );
    } catch (err) {
      // D-09: no internal blocking on event delivery. The DB row is the
      // source of truth; the event is a fan-out signal. Swallow + log.
      const msg = err instanceof Error ? err.message : 'unknown error';
      this.logger.warn(
        { errMsg: msg, userIdPrefix: userId.slice(0, 8) },
        '[eligibility-event] publish failed — event lost',
      );
    }
  }

  /**
   * Transition check: emit only when something meaningful changed.
   * - First-ever evaluation (previous === null) → emit.
   * - Outcome name changed → emit.
   * - Reason-code set changed (added OR removed) → emit.
   * - Otherwise → no-op.
   */
  private shouldPublish(
    previous: EligibilityOutcome | null,
    current: EligibilityOutcome,
  ): boolean {
    if (!previous) return true;
    if (previous.outcome !== current.outcome) return true;

    const prevCodes = new Set(previous.reasonCodes.map((r) => r.code));
    const currCodes = new Set(current.reasonCodes.map((r) => r.code));
    if (prevCodes.size !== currCodes.size) return true;
    for (const c of currCodes) if (!prevCodes.has(c)) return true;
    return false;
  }

  /**
   * Build the closed D-09 payload schema. ONLY 6 fields ship in the Detail
   * blob — userId, previous_outcome, new_outcome, reason_codes_added,
   * reason_codes_removed, timestamp. Reason codes are STRING codes only —
   * never full EligibilityReasonCode objects (which would carry position_ids
   * and violate T-5.1-EVENT-PRIV).
   */
  private buildPayload(
    userId: string,
    previous: EligibilityOutcome | null,
    current: EligibilityOutcome,
  ): {
    userId: string;
    previous_outcome: string | null;
    new_outcome: string;
    reason_codes_added: string[];
    reason_codes_removed: string[];
    timestamp: string;
  } {
    const prevCodeStrings = (previous?.reasonCodes ?? []).map(
      (r: EligibilityReasonCode) => r.code,
    );
    const currCodeStrings = current.reasonCodes.map(
      (r: EligibilityReasonCode) => r.code,
    );
    const prevSet = new Set(prevCodeStrings);
    const currSet = new Set(currCodeStrings);
    const reason_codes_added: string[] = [];
    const reason_codes_removed: string[] = [];
    for (const c of currSet) if (!prevSet.has(c)) reason_codes_added.push(c);
    for (const c of prevSet) if (!currSet.has(c)) reason_codes_removed.push(c);

    return {
      userId,
      previous_outcome: previous?.outcome ?? null,
      new_outcome: current.outcome,
      reason_codes_added,
      reason_codes_removed,
      timestamp: new Date().toISOString(),
    };
  }
}
