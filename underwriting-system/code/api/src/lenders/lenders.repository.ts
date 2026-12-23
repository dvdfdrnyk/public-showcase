import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OwnedRepository } from '../common/owned.repository';
import type { LenderAffinity, LenderStatus } from './dto/create-lender.dto';

/**
 * LendersRepository — the org-scoped lender data layer (Plan 10-10, req 9, D-19,
 * T-10-47). Extends the 10-04 OwnedRepository so every read/write carries orgId IN
 * the Prisma WHERE clause (never fetch-by-id-then-compare). Constructed with the
 * prisma.lender delegate.
 *
 * THE INVARIANT: a cross-tenant lender id resolves to null / count-0; the service
 * maps null -> 403 (notFoundOrForbidden) so an opaque id leaks no existence
 * (proven by the lenders + criteria-versioning e2e suites).
 */
@Injectable()
export class LendersRepository extends OwnedRepository {
  constructor(private readonly prisma: PrismaService) {
    super(prisma.lender as never);
  }

  /**
   * Persist a new lender. status defaults to 'active' and affinity to 'none' (the model
   * @defaults) when not supplied. orgId is stamped from the verified token — never
   * client-trusted.
   */
  async createLender(
    scope: { orgId: string },
    data: { name: string; status?: LenderStatus; affinity?: LenderAffinity },
  ) {
    return this.prisma.lender.create({
      data: {
        orgId: scope.orgId,
        name: data.name,
        ...(data.status ? { status: data.status } : {}),
        ...(data.affinity ? { affinity: data.affinity } : {}),
      },
    });
  }

  /** Org-scoped lender list (orgId ALWAYS in the WHERE), newest-first. */
  async listForOrgLenders(scope: { orgId: string }) {
    return this.prisma.lender.findMany({
      where: { orgId: scope.orgId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Org-scoped single-lender fetch (D-19). orgId IN the WHERE; returns the row or
   * null (the service maps null -> 403). Reused by the criteria routes to prove
   * lender ownership before reading/writing criteria.
   */
  async findOwnedLender(scope: { id: string; orgId: string }) {
    return this.prisma.lender.findFirst({
      where: { id: scope.id, orgId: scope.orgId },
    });
  }

  /**
   * Update a lender's mutable fields — `status` (pause / reactivate) and/or `affinity`
   * (the broker<->lender relationship tier, D-13/D-14). orgId IS in the WHERE (updateMany)
   * so a cross-tenant id updates nothing (count 0). Only the supplied fields are written
   * (an empty patch is a no-op that still re-reads the row). Returns the updated row when it
   * belonged to the caller's org, else null (the service maps null -> 403). updatedAt is
   * bumped by the model @updatedAt.
   */
  async updateLender(
    scope: { id: string; orgId: string },
    fields: { status?: LenderStatus; affinity?: LenderAffinity },
  ): Promise<unknown | null> {
    const data: { status?: LenderStatus; affinity?: LenderAffinity } = {};
    if (fields.status !== undefined) data.status = fields.status;
    if (fields.affinity !== undefined) data.affinity = fields.affinity;

    if (Object.keys(data).length > 0) {
      const res = await this.prisma.lender.updateMany({
        where: { id: scope.id, orgId: scope.orgId },
        data,
      });
      if (res.count === 0) return null;
    }
    // Re-read the (possibly unchanged) row — still org-scoped; null when not owned.
    return this.prisma.lender.findFirst({
      where: { id: scope.id, orgId: scope.orgId },
    });
  }
}
