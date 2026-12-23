// idempotency.service.ts — Stripe-style sync-path idempotency (Plan 10, D-20).
//
// DEFAULT behavior is recompute + a new report on every sync underwrite. An
// OPTIONAL Idempotency-Key header makes a repeat request within the TTL return the
// PRIOR report instead of recomputing (no new report row, no double-meter). The key
// is scoped PER (account_id, idempotency_key) — one tenant's key never collides
// with another's (T-09-39 cross-tenant disclosure mitigation): lookup goes through
// the BOLA-scoped reports.findOwned, so even a forged mapping can only ever resolve
// the calling tenant's own report.
//
// CONCURRENCY (WR-07, 09-REVIEW): the "no recompute / no double-meter" guarantee is
// BEST-EFFORT, not hard. The mapping is stored post-hoc (after the first compute),
// so two near-simultaneous requests with the same key can both MISS and recompute
// before the first mapping commits. The unique constraint dedupes the mapping ROW,
// not the compute. An upfront (account, key) reservation before compute is the
// deferred hard-guarantee upgrade; v1 accepts best-effort under concurrency.
//
// DEFERRED upgrade (flag, don't build — revisit before closing Phase 9): auto-dedupe
// by subject-ref + portfolio-hash (D-20). v1 dedupes ONLY on the explicit header.

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsRepository } from '../reports/reports.repository';
import type { KeyEnv } from '../auth/api-key.decorator';

/** A per-account idempotency lookup/store request. */
export interface IdempotencyScope {
  accountId: string;
  env: KeyEnv;
  key: string;
}

/** Default idempotency TTL (ms). Override via IDEMPOTENCY_TTL_MS. */
function ttlMs(): number {
  return Number(process.env.IDEMPOTENCY_TTL_MS ?? 24 * 60 * 60 * 1000); // 24h
}

@Injectable()
export class IdempotencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsRepository,
  ) {}

  /**
   * Resolve a stored report for (account, key) IF the key is present and not
   * expired, else null. The report itself is fetched through the BOLA-scoped
   * findOwned (account_id + env in the WHERE clause) so a mapping can only ever
   * resolve the calling tenant's OWN report (T-09-39). An expired mapping resolves
   * null (→ recompute) and is best-effort cleaned up.
   */
  async lookup(scope: IdempotencyScope): Promise<unknown | null> {
    const row = await this.prisma.idempotencyKey.findUnique({
      where: { accountId_idempotencyKey: { accountId: scope.accountId, idempotencyKey: scope.key } },
    });
    if (!row) return null;

    if (row.expiresAt.getTime() < Date.now()) {
      // Expired → treat as unseen (recompute). Best-effort purge.
      await this.prisma.idempotencyKey
        .delete({ where: { id: row.id } })
        .catch(() => undefined);
      return null;
    }

    // Fetch the stored report through the BOLA boundary — per-account scoped.
    return this.reports.findOwned({
      id: row.reportId,
      accountId: scope.accountId,
      env: scope.env,
    });
  }

  /**
   * Persist the (account, key) → report mapping with a TTL. Idempotent on the
   * unique (account_id, idempotency_key): a concurrent duplicate is swallowed so a
   * race never throws (the first writer wins; both callers got the same compute).
   */
  async store(scope: IdempotencyScope, reportId: string): Promise<void> {
    const expiresAt = new Date(Date.now() + ttlMs());
    await this.prisma.idempotencyKey
      .create({
        data: {
          accountId: scope.accountId,
          idempotencyKey: scope.key,
          reportId,
          expiresAt,
        },
      })
      .catch(() => undefined); // unique-violation on a race → ignore (first wins)
  }
}
