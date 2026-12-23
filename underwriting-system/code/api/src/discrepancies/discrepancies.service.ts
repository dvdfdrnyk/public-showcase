import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import { AuditService } from '../audit/audit.service';

/**
 * DiscrepanciesService — the per-deal Discrepancy Review register (Plan 10.5-05, REQ-4,
 * D-04/D-05). The ONE discriminated table (`kind`) is shared by two producers:
 *   - §9 consistency rows (kind='consistency') written API-SIDE by the cross-reference service.
 *   - §10 statistical rows (kind='statistical') written WORKER-SIDE by the four fraud signals
 *     (plan 10.5-04).
 *
 * KIND-AGNOSTIC by design: `listForDeal` and `countUnresolved` filter ONLY on org / deal / status,
 * NEVER on kind — so the worker-written §10 rows surface in the Review and gate the send the same
 * way the §9 rows do (REQ-4: "lists EVERY open discrepancy for a deal regardless of kind").
 *
 * INVARIANTS:
 *   - ORG-SCOPED (D-19): orgId IS in every WHERE; a cross-org resolve updates nothing (count 0)
 *     and maps to 403 (notFoundOrForbidden) — no existence leak (T-105-09).
 *   - APPEND-ONLY AUDIT (T-105-11): every resolution writes one immutable AuditService.record row
 *     (no update/delete on the audit log). The blocked-send audit lives on ReviewService.
 *   - ADVISORY (D-06): a discrepancy is created status='open'; resolution (approve | disqualify
 *     with reason) is a SEPARATE org-scoped action; no §9/§10 row ever auto-disqualifies a deal.
 */

/** The shape the cross-reference service inserts a §9 consistency row with. */
export interface CreateDiscrepancyInput {
  orgId: string;
  dealId: string;
  /** consistency (§9, api) | statistical (§10, worker) — this service writes consistency rows. */
  kind: string;
  checkName: string;
  severity: string;
  detail: string;
  comparedStatement?: string | null;
  comparedApplication?: string | null;
  similarity?: number | null;
}

/** The resolution payload (approve = one-click; disqualify = reason required, enforced by DTO). */
export interface ResolveDiscrepancyInput {
  orgId: string;
  dealId: string;
  discrepancyId: string;
  actorId: string;
  action: 'approve' | 'disqualify';
  reason?: string;
}

/**
 * The idempotency key for ONE §9 consistency occurrence: the check name PLUS the statement-side
 * value it compared. The statement-identity checks (holder_name / holder_address / ein /
 * bank_account) are emitted PER STATEMENT, so many rows share a `checkName` but differ by
 * `comparedStatement` — this key distinguishes those occurrences. Two statements that print the
 * IDENTICAL value collapse to a single occurrence (so the count is the number of DISTINCT statement
 * values, and a re-run is stable). The NUL (\u0000) separator can never occur in a value, so the key is
 * unambiguous. regenerateConsistency resolves the resolved-skip + dedup against this key.
 */
export function consistencyOccurrenceKey(row: {
  checkName: string;
  comparedStatement?: string | null;
}): string {
  return `${row.checkName}\u0000${row.comparedStatement ?? ''}`;
}

@Injectable()
export class DiscrepanciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Insert one advisory discrepancy (status defaults to 'open' in the schema). Called by the §9
   * cross-reference service for kind='consistency' rows; the §10 kind='statistical' rows are
   * inserted WORKER-SIDE (plan 10.5-04), so there is no §10 path here.
   */
  async create(input: CreateDiscrepancyInput) {
    return this.prisma.discrepancy.create({
      data: {
        orgId: input.orgId,
        dealId: input.dealId,
        kind: input.kind,
        checkName: input.checkName,
        severity: input.severity,
        detail: input.detail,
        comparedStatement: input.comparedStatement ?? null,
        comparedApplication: input.comparedApplication ?? null,
        similarity: input.similarity ?? null,
      },
    });
  }

  /**
   * Idempotently regenerate a deal's §9 consistency (`kind='consistency'`) discrepancies with STABLE
   * row ids. The §9 cross-reference re-runs on every profile build / match, so a plain create per run
   * ACCUMULATES duplicates; the earlier fix delete-then-recreated the open set, which cured
   * accumulation but CHANGED every row id each run. A FE that read a discrepancy id and then resolved
   * it could then 404 if a rebuild churned the id in between (the discrepancy-resolution race).
   *
   * This RECONCILES instead of delete-then-recreate, keyed per occurrence (checkName + statement
   * identity via consistencyOccurrenceKey). In ONE transaction:
   *   1. read the deal's still-OPEN consistency rows (ids, keyed) AND the occurrences a rep has
   *      already RESOLVED (approved | disqualified) — keyed per (checkName + statement value), NOT per
   *      checkName alone, because the statement-identity checks emit one row PER STATEMENT so a single
   *      finding (e.g. bank_account) can have many open occurrences and resolving ONE must not skip
   *      the rest;
   *   2. compute the desired failing set (dedupe duplicate occurrence keys, skip resolved keys);
   *   3. for each desired occurrence UPDATE the existing OPEN row in place if one exists (its id is
   *      PRESERVED; only the mutable fields refresh), else CREATE it;
   *   4. DELETE the open rows whose occurrence no longer fails, plus any stray duplicate open rows, so
   *      one occurrence key keeps exactly one open row.
   * Scoped to kind='consistency' + status='open' throughout, so §10 statistical rows and any
   * approved/disqualified decision are NEVER touched. A re-run with the SAME failing set yields the
   * SAME open rows with the SAME ids (stable, never doubled), so a resolve-by-id issued against a
   * previously-read id still lands. Returns the number of open occurrences.
   */
  async regenerateConsistency(
    scope: { orgId: string; dealId: string },
    rows: CreateDiscrepancyInput[],
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      // (1a) The deal's still-OPEN consistency rows, keyed per occurrence. The first row per key is
      //      retained; extra rows sharing a key are stray duplicates to prune (keeps the count stable
      //      and the id set unambiguous for resolve-by-id).
      const existingOpen = await tx.discrepancy.findMany({
        where: { orgId: scope.orgId, dealId: scope.dealId, kind: 'consistency', status: 'open' },
        select: { id: true, checkName: true, comparedStatement: true },
      });
      const openIdByKey = new Map<string, string>();
      const duplicateOpenIds: string[] = [];
      for (const r of existingOpen) {
        const key = consistencyOccurrenceKey(r);
        if (openIdByKey.has(key)) duplicateOpenIds.push(r.id);
        else openIdByKey.set(key, r.id);
      }

      // (1b) Occurrences a rep already resolved — never re-create/re-open these (preserve the
      //      decision). Keyed per (checkName + comparedStatement) so resolving ONE per-statement row
      //      of a multi-occurrence finding leaves its siblings free to regenerate.
      const resolved = await tx.discrepancy.findMany({
        where: {
          orgId: scope.orgId,
          dealId: scope.dealId,
          kind: 'consistency',
          status: { in: ['approved', 'disqualified'] },
        },
        select: { checkName: true, comparedStatement: true },
      });
      const resolvedKeys = new Set(resolved.map((r) => consistencyOccurrenceKey(r)));

      // (2) The desired failing set: dedupe duplicate occurrence keys, skip resolved keys.
      const desired = new Map<string, CreateDiscrepancyInput>();
      for (const input of rows) {
        const key = consistencyOccurrenceKey(input);
        if (resolvedKeys.has(key) || desired.has(key)) continue;
        desired.set(key, input);
      }

      // (3) UPDATE an existing open row in place (id PRESERVED) or CREATE a newly-failing one.
      let openCount = 0;
      for (const [key, input] of desired) {
        const existingId = openIdByKey.get(key);
        if (existingId) {
          await tx.discrepancy.update({
            where: { id: existingId },
            data: {
              severity: input.severity,
              detail: input.detail,
              comparedApplication: input.comparedApplication ?? null,
              similarity: input.similarity ?? null,
            },
          });
        } else {
          await tx.discrepancy.create({
            data: {
              orgId: input.orgId,
              dealId: input.dealId,
              kind: input.kind,
              checkName: input.checkName,
              severity: input.severity,
              detail: input.detail,
              comparedStatement: input.comparedStatement ?? null,
              comparedApplication: input.comparedApplication ?? null,
              similarity: input.similarity ?? null,
            },
          });
        }
        openCount += 1;
      }

      // (4) Delete open rows whose occurrence no longer fails, plus any stray duplicates. Scoped to
      //     kind='consistency' + status='open' so resolved decisions and §10 rows are never removed.
      const staleOpenIds = [...duplicateOpenIds];
      for (const [key, id] of openIdByKey) {
        if (!desired.has(key)) staleOpenIds.push(id);
      }
      if (staleOpenIds.length > 0) {
        await tx.discrepancy.deleteMany({
          where: {
            id: { in: staleOpenIds },
            orgId: scope.orgId,
            dealId: scope.dealId,
            kind: 'consistency',
            status: 'open',
          },
        });
      }

      return openCount;
    });
  }

  /**
   * List EVERY open discrepancy for a deal REGARDLESS of kind (KIND-AGNOSTIC — the filter is
   * org / deal / status only). The worker-written §10 rows appear automatically because they
   * live in the same table. ORG-SCOPED (D-19): orgId IS in the WHERE. Ordered newest-first.
   *
   * NOTE: the WHERE intentionally has NO `kind` filter — that is the contract (REQ-4).
   */
  async listForDeal(scope: { orgId: string; dealId: string; openOnly?: boolean }) {
    return this.prisma.discrepancy.findMany({
      where: {
        orgId: scope.orgId,
        dealId: scope.dealId,
        ...(scope.openOnly === false ? {} : { status: 'open' }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Count the OPEN discrepancies for a deal across ALL kinds (the send-gate's backing query;
   * KIND-AGNOSTIC — org / deal / status='open' only, no `kind` filter). An unacknowledged §10
   * statistical flag counts the same as a §9 consistency flag (D-06).
   */
  async countUnresolved(scope: { orgId: string; dealId: string }): Promise<number> {
    return this.prisma.discrepancy.count({
      where: { orgId: scope.orgId, dealId: scope.dealId, status: 'open' },
    });
  }

  /**
   * Resolve one open discrepancy — approve (one-click) or disqualify (reason required, enforced
   * by the DTO). ORG-SCOPED: updateMany with orgId IN the WHERE and status='open' so a cross-org
   * id (or an already-resolved row) updates nothing (count 0) -> 403 (no existence leak, T-105-09).
   * Every resolution writes ONE append-only audit row (T-105-11). Returns the resolved row.
   */
  async resolve(input: ResolveDiscrepancyInput) {
    const status = input.action === 'approve' ? 'approved' : 'disqualified';
    const res = await this.prisma.discrepancy.updateMany({
      where: { id: input.discrepancyId, orgId: input.orgId, dealId: input.dealId, status: 'open' },
      data: {
        status,
        resolutionReason: input.action === 'disqualify' ? (input.reason ?? null) : null,
        resolvedBy: input.actorId,
        resolvedAt: new Date(),
      },
    });
    if (res.count === 0) notFoundOrForbidden();

    // Append-only audit (T-105-11): one immutable row per resolution (actor / action / target / org).
    await this.audit.record({
      actorId: input.actorId,
      action: `discrepancy-${input.action}`,
      targetType: 'deal',
      targetId: input.dealId,
      orgId: input.orgId,
    });

    return this.prisma.discrepancy.findFirst({
      where: { id: input.discrepancyId, orgId: input.orgId },
    });
  }
}
