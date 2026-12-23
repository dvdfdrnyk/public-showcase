import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * AuditService — the append-only access/action log (Plan 10-04, req 3, T-10-16).
 * Reimplemented standalone from the b2b-api analog (D-04 — no import).
 *
 * APPEND-ONLY (by design): this service exposes ONLY `record` (create) and
 * `queryByOrg` (tenant-scoped read). There is deliberately NO update / delete /
 * remove method — audit rows are immutable once written. The audit_event table
 * carries actorId as a PLAIN string (no FK to app_user) so deleting a user never
 * cascades the log.
 *
 * Every tracked action (login, view, edit, send, criteria-change) writes EXACTLY
 * ONE row carrying actor + action + target + org + timestamp (timestamp is
 * schema-defaulted). The `AuditEntry` type excludes any secret/raw-payload field
 * so a caller cannot smuggle one into the log.
 */

/** The append-only audit entry. No secret, no raw payload — by type. */
export interface AuditEntry {
  /** The acting user id (a plain string — NEVER a FK; survives a user delete). */
  actorId: string;
  /** The tracked action (e.g. 'login', 'view', 'edit', 'send', 'criteria-change'). */
  action: string;
  /** The kind of target acted on (e.g. 'deal', 'user', 'lender'). */
  targetType: string;
  /** The opaque id of the target row. */
  targetId: string;
  /** The owning org — every audit read is scoped to this (tenant isolation). */
  orgId: string;
}

/** Filter for the tenant-scoped audit read (org-scoped, never cross-tenant). */
export interface AuditQuery {
  orgId: string;
  dealId?: string;
  limit?: number;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Append ONE immutable audit row. Maps the five caller-supplied fields to the
   * audit_event columns; the timestamp defaults in the schema.
   */
  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        orgId: entry.orgId,
      },
    });
  }

  /**
   * Tenant-scoped read — orgId is IN the WHERE clause so a caller only ever sees
   * its OWN org's audit rows (no cross-tenant leak). An optional dealId narrows
   * to one target. Read-only; ordered newest-first.
   */
  async queryByOrg(filter: AuditQuery) {
    return this.prisma.auditEvent.findMany({
      where: {
        orgId: filter.orgId,
        ...(filter.dealId ? { targetId: filter.dealId } : {}),
      },
      orderBy: { timestamp: 'desc' },
      take: filter.limit ?? 100,
    });
  }
}
