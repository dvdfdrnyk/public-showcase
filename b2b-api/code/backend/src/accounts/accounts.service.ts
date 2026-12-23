import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Tier } from '../auth/api-key.decorator';
import { API_KEY_REPO, type ApiKeyRepo } from '../auth/key-repo.interface';

/**
 * Per-tier max concurrent ACTIVE keys (D-03). The `full: 23` cap is the
 * intentional 23 Street nod. New accounts default to `base` (cap 1).
 */
export const CAP_BY_TIER: Record<Tier, number> = {
  base: 1,
  standard: 5,
  full: 23,
};

/** Tier ordering for the per-key-tier <= account-tier invariant (D-03). */
const TIER_RANK: Record<Tier, number> = { base: 0, standard: 1, full: 2 };

/** True iff `candidate` tier is <= `ceiling` tier in the cumulative ladder. */
export function tierWithin(candidate: Tier, ceiling: Tier): boolean {
  return TIER_RANK[candidate] <= TIER_RANK[ceiling];
}

/**
 * A per-key tier held to the account's subscription tier: the lower of the two.
 * An unknown candidate falls to the ceiling (tierWithin is false for it).
 */
export function clampTier(candidate: Tier, ceiling: Tier): Tier {
  return tierWithin(candidate, ceiling) ? candidate : ceiling;
}

@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);

  constructor(@Inject(API_KEY_REPO) private readonly repo: ApiKeyRepo) {}

  /** Max active keys allowed at a given subscription tier. */
  capFor(tier: Tier): number {
    return CAP_BY_TIER[tier];
  }

  async getSubscriptionTier(accountId: string): Promise<Tier> {
    const account = await this.repo.getAccount(accountId);
    if (!account) throw new NotFoundException('account not found');
    return account.subscriptionTier;
  }

  /**
   * Set the account subscription tier (immediate, self-serve — D-16). On a
   * downgrade below the new cap, the NEWEST N (N = new cap) active keys stay
   * active; the excess oldest keys are DISABLED (never deleted) and any
   * surviving key whose outputTier exceeds the new account tier is clamped.
   */
  async setSubscriptionTier(accountId: string, tier: Tier): Promise<void> {
    const account = await this.repo.getAccount(accountId);
    if (!account) throw new NotFoundException('account not found');

    await this.repo.setAccountTier(accountId, tier);

    const cap = CAP_BY_TIER[tier];
    // listActiveKeys returns newest-first; keep the first `cap`, disable the rest.
    const active = await this.repo.listActiveKeys(accountId);
    const survivors = active.slice(0, cap);
    const excess = active.slice(cap);

    for (const key of excess) {
      await this.repo.setKeyStatus(key.apiKeyId, 'disabled');
    }
    // Clamp surviving keys to <= the new account tier (T-09-09 invariant): the
    // output tier AND the rate tier, so a downgraded account loses the higher
    // per-minute and daily limits too, not only the extra report fields.
    for (const key of survivors) {
      if (!tierWithin(key.outputTier, tier)) {
        await this.repo.setKeyOutputTier(key.apiKeyId, tier);
      }
      if (!tierWithin(key.rateTier, tier)) {
        await this.repo.setKeyRateTier(key.apiKeyId, tier);
      }
    }

    this.logger.log(
      `account tier -> ${tier} (cap ${cap}); kept ${survivors.length}, disabled ${excess.length}`,
    );
  }
}
