import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { PortfolioService } from '../portfolio.service';
import { EligibilityService } from '../../eligibility/eligibility.service';

/**
 * Local-mvp replacement for the AWS Lambda + EventBridge Scheduler pattern (D-09, D-20).
 *
 * `@nestjs/schedule` runs the cron in-process. When deployed to AWS, the cron
 * decorator is stripped, the same logic moves to a Lambda handler, and
 * EventBridge fires the schedule.
 *
 * Per D-28: scheduled-refresh failure logs to plaid_items.last_refresh_error
 * and retries on the next 6am UTC tick.
 *
 * Phase 5.1 D-04: every scheduled refresh wires EligibilityService.evaluate
 * through PortfolioService.refreshHoldings's afterPersistInTx callback so the
 * eligibility_evaluations row writes inside the same prisma.$transaction as
 * the holdings refresh.
 */
@Injectable()
export class PortfolioRefreshService {
  private readonly logger = new Logger(PortfolioRefreshService.name);

  constructor(
    private readonly portfolio: PortfolioService,
    private readonly prisma: PrismaService,
    private readonly eligibility: EligibilityService,
  ) {}

  // Daily 6am UTC per D-09
  @Cron('0 6 * * *', { timeZone: 'UTC' })
  async runDailyRefresh(): Promise<void> {
    const items = await this.portfolio.listActiveItems();
    this.logger.log(`scheduled refresh starting for ${items.length} items`);

    let succeeded = 0;
    let failed = 0;

    for (const { userId, itemId } of items) {
      try {
        // WR-02/WR-03: capture the D-09 publish closure inside the tx hook;
        // invoke it AFTER refreshHoldings returns so the EventBridge round-trip
        // doesn't block tx commit.
        let publishEligibilityEvent: (() => Promise<void>) | null = null;
        await this.portfolio.refreshHoldings(userId, itemId, {
          afterPersistInTx: async (tx) => {
            try {
              const evalResult = await this.eligibility.evaluate(userId, 'scheduled', tx);
              publishEligibilityEvent = evalResult.publishEvent;
            } catch (err) {
              // Deliberate atomicity-vs-availability tradeoff (per Plan 04
              // <action> Task 2 comment block + CONTEXT.md <deferred> "Not asked
              // but noted"): a classifier crash inside the eligibility hook
              // must NOT cascade and roll back the holdings refresh. Swallow +
              // log; the next refresh re-evaluates. D-04 atomicity holds for
              // the happy path of the row write; the unhappy path prefers
              // keeping the user's portfolio data fresh.
              this.logger.warn(
                `scheduled eligibility evaluation failed user=${userId.slice(0, 8)}...: ${err instanceof Error ? err.message : 'unknown'}`,
              );
            }
          },
        });
        // Post-commit fan-out: publisher swallows its own errors per D-09.
        if (publishEligibilityEvent) {
          await (publishEligibilityEvent as () => Promise<void>)();
        }
        succeeded++;
      } catch (err: any) {
        failed++;
        this.logger.error(`refresh failed user=${userId} item=${itemId}: ${err.message}`);
        await this.prisma.plaidItem
          .update({
            where: { itemId },
            data: { lastRefreshError: err.message?.slice(0, 1000) ?? 'unknown error' },
          })
          .catch(() => undefined);
      }
    }

    this.logger.log(
      `scheduled refresh complete: ${succeeded} succeeded, ${failed} failed`,
    );
  }
}
