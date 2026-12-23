import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * AuditService — the append-only access log (Req 9 / D-09).
 *
 * Every underwrite and every report fetch writes EXACTLY ONE audit row with the
 * six logical fields {apiKeyId, endpoint, subjectRef, outcome, sourceIP, timestamp}
 * (timestamp is schema-defaulted). The row stores the apiKeyId — NEVER the raw key
 * value — and an opaque subject_ref — NEVER consumer PII — and NO raw input
 * portfolio. The `record` argument TYPE deliberately excludes any secret/raw-input
 * field so a caller cannot smuggle one in (T-09-19).
 *
 * APPEND-ONLY (D-09): this service exposes ONLY create + query. There is NO
 * update/delete/remove method — audit rows are immutable once written.
 *
 * Mirrors the apps/api PII-redaction discipline (eligibility.service.ts:217-220:
 * counts/masked-ids only, never raw holdings/secrets) and the token-registry rule
 * (token-registry.ts:14-15: store the apiKeyId, never the key value).
 */

/** The six-field audit entry. Note: NO key value, NO raw portfolio — by type. */
export interface AuditEntry {
  /** The api_key id — the identifier, NEVER the raw secret. */
  apiKeyId: string;
  /** The route served (e.g. 'GET /v1/reports/:id', 'POST /v1/underwrite'). */
  endpoint: string;
  /** Opaque pseudonymous subject reference — NEVER PII. */
  subjectRef: string;
  /** Request outcome (e.g. 'fetched', 'underwritten', 'denied'). */
  outcome: string;
  /** Source IP of the caller. */
  sourceIP: string;
}

/** Filter for the dashboard audit browser (Plan 13). */
export interface AuditQuery {
  accountId: string;
  apiKeyId?: string;
  limit?: number;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Append ONE immutable audit row. Maps the five caller-supplied fields to the
   * snake_case columns; the timestamp defaults in the schema. Returns nothing
   * sensitive.
   */
  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.audit.create({
      data: {
        apiKeyId: entry.apiKeyId,
        endpoint: entry.endpoint,
        subjectRef: entry.subjectRef,
        outcome: entry.outcome,
        sourceIp: entry.sourceIP,
      },
    });
  }

  /**
   * Read-only audit browse for the dashboard (Plan 13). Tenant-scoped: resolves
   * the account's OWN api-key ids first, then filters audit rows to that set so
   * an account only ever sees its own keys' audit rows (no cross-tenant leak).
   * The audit table is intentionally decoupled (no FK relation) to keep the
   * append-only log immutable and independent of key-row lifecycle. No mutation.
   */
  async queryByAccount(filter: AuditQuery) {
    const keys = await this.prisma.apiKey.findMany({
      where: { accountId: filter.accountId },
      select: { id: true },
    });
    const ownKeyIds = keys.map((k) => k.id);
    // BOLA (WR-02, 09-REVIEW): a supplied apiKeyId filter must be INTERSECTED with
    // the account's own key ids, never trusted alone — otherwise passing another
    // tenant's apiKeyId would read that tenant's audit rows. Constrain to the
    // owned set (∩ requested), so a cross-tenant id resolves to an empty filter.
    const apiKeyIdFilter = filter.apiKeyId
      ? { in: ownKeyIds.filter((id) => id === filter.apiKeyId) }
      : { in: ownKeyIds };
    return this.prisma.audit.findMany({
      where: { apiKeyId: apiKeyIdFilter },
      orderBy: { timestamp: 'desc' },
      take: filter.limit ?? 100,
    });
  }
}
