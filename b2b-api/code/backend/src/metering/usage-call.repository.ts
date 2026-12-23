import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { CostBreakdown, MeterCall, MeterResult } from './metering.service';
import type { Tier } from '../auth/api-key.decorator';

/**
 * UsageCallRepository — the DB-backed store for the per-call usage history (F-13).
 *
 * The in-memory MeterCall log in MeteringService RESETS on restart; reports/audit
 * (DB-backed) survive. This repo mirrors every metered call into the `usage_calls`
 * table so GET /subscriber/usage/history survives restarts too. GET /subscriber/usage
 * (the dashboard's cost summary) sums the SAME rows, scoped the same way, so the
 * summary and the list always agree.
 *
 * api_key_id is a PLAIN column with NO foreign-key relation (same discipline as the
 * Audit model): a key hard-delete never cascades away the history; the deleted key
 * resolves to null ("(deleted)") at read time in the controller.
 */

/** The fields needed to persist one metered call. */
export interface CreateUsageCallInput {
  accountId: string;
  apiKeyId: string;
  endpoint: string;
  tier: Tier;
  simulatedCostUsd: number;
  /** The per-dimension split of simulatedCostUsd, so the summary can break it down. */
  breakdown: CostBreakdown;
}

/** Round to 6 decimals, as the meter does, so float sums read cleanly. */
function round6(n: number | null): number {
  return Math.round((n ?? 0) * 1e6) / 1e6;
}

@Injectable()
export class UsageCallRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Persist one metered call (called fire-and-forget from MeteringService.increment). */
  async record(call: CreateUsageCallInput): Promise<void> {
    await this.prisma.usageCall.create({
      data: {
        accountId: call.accountId,
        apiKeyId: call.apiKeyId,
        endpoint: call.endpoint,
        tier: call.tier,
        simulatedCostUsd: call.simulatedCostUsd,
        perRequestUsd: call.breakdown.perRequest,
        perUnderwriteComputeUsd: call.breakdown.perUnderwriteCompute,
        marketDataUsd: call.breakdown.marketData,
        overageUsd: call.breakdown.overage,
        outputTierPremiumUsd: call.breakdown.outputTierPremium,
      },
    });
  }

  /**
   * This account's usage totals: the call count, the simulated cost and its
   * per-dimension breakdown, summed over exactly the rows listForAccount() returns
   * (account_id in the WHERE clause, whichever key made the call). The dashboard's
   * summary used to add up the in-memory meter key by key over the account's
   * current keys, so it missed any call metered under another id (the Hosted Link
   * webhook's report, a hard-deleted key) and reset on restart, while the list
   * still showed them.
   */
  async summarizeForAccount(accountId: string): Promise<MeterResult> {
    const agg = await this.prisma.usageCall.aggregate({
      where: { accountId },
      _count: { _all: true },
      _sum: {
        simulatedCostUsd: true,
        perRequestUsd: true,
        perUnderwriteComputeUsd: true,
        marketDataUsd: true,
        overageUsd: true,
        outputTierPremiumUsd: true,
      },
    });
    const sum = agg._sum;
    return {
      counts: agg._count._all,
      simulatedCostUsd: round6(sum.simulatedCostUsd),
      breakdown: {
        perRequest: round6(sum.perRequestUsd),
        perUnderwriteCompute: round6(sum.perUnderwriteComputeUsd),
        marketData: round6(sum.marketDataUsd),
        overage: round6(sum.overageUsd),
        outputTierPremium: round6(sum.outputTierPremiumUsd),
      },
    };
  }

  /**
   * This account's metered calls, newest-first — the F-13 history feed. Maps the
   * DB `createdAt` back to the MeterCall `at` (epoch ms) so the controller shape is
   * byte-identical to the prior in-memory feed.
   */
  async listForAccount(accountId: string): Promise<MeterCall[]> {
    const rows = await this.prisma.usageCall.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      at: r.createdAt.getTime(),
      accountId: r.accountId,
      apiKeyId: r.apiKeyId,
      endpoint: r.endpoint,
      tier: r.tier as Tier,
      simulatedCostUsd: r.simulatedCostUsd,
    }));
  }
}
