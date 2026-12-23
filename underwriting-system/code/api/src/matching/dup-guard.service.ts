import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * DupGuardService — the duplicate-submission guard (Plan 10-11, Task 3 — req 10,
 * T-10-51). A lender is LOCKED for a merchant when the merchant's file was sent to that
 * lender within a configurable resubmission window; the unlock date (last send +
 * windowDays) is shown so the rep knows when they can resubmit.
 *
 * The check reads the most recent SendRecord for (org, deal, lender) — org-scoped (orgId
 * IN the WHERE, D-19/T-10-52) — and compares its sentAt against `now - windowDays`. The
 * window is org-configurable via SUS_RESUBMISSION_WINDOW_DAYS (default 30).
 *
 * This is the MATCH-TIME surface of the guard (it flags a locked lender in the match
 * result); the send path (10-13) re-checks before it writes a new SendRecord so the lock
 * is enforced, not merely advisory (T-10-51).
 */
@Injectable()
export class DupGuardService {
  constructor(private readonly prisma: PrismaService) {}

  /** The resubmission window in days (org-configurable; default 30). */
  static windowDays(): number {
    const raw = Number(process.env.SUS_RESUBMISSION_WINDOW_DAYS);
    return Number.isFinite(raw) && raw > 0 ? raw : 30;
  }

  /**
   * Is (deal, lender) locked by a recent send within the resubmission window?
   *
   * Returns `{ locked, unlockDate? }`. `locked` is true when the most recent SendRecord
   * for this (org, deal, lender) is inside the window; `unlockDate` is that send's sentAt
   * plus windowDays. Org-scoped — a cross-tenant deal/lender simply has no matching
   * SendRecord and reads as unlocked.
   */
  async isLocked(scope: {
    orgId: string;
    dealId: string;
    lenderId: string;
    windowDays?: number;
  }): Promise<{ locked: boolean; unlockDate?: Date }> {
    const windowDays = scope.windowDays ?? DupGuardService.windowDays();

    const lastSend = await this.prisma.sendRecord.findFirst({
      where: {
        orgId: scope.orgId,
        dealId: scope.dealId,
        lenderId: scope.lenderId,
      },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    });

    if (!lastSend) return { locked: false };

    const unlockDate = new Date(
      lastSend.sentAt.getTime() + windowDays * 24 * 60 * 60 * 1000,
    );
    const locked = unlockDate.getTime() > Date.now();
    return locked ? { locked: true, unlockDate } : { locked: false };
  }
}
