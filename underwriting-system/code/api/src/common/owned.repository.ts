import { ForbiddenException } from '@nestjs/common';

/**
 * OwnedRepository — the org-scoped tenancy base (Plan 10-04, req 1, D-19, T-10-13).
 * Reimplemented standalone from the b2b-api reports.repository.ts BOLA pattern
 * (D-04 — no import).
 *
 * THE D-19 INVARIANT: every owned read/write puts the tenant scope (orgId, and
 * dealId where relevant) IN the Prisma WHERE clause via findFirst / findMany /
 * updateMany / deleteMany. It is NEVER a fetch-by-id-then-compare
 * (findUnique({where:{id}}) then `if (row.orgId !== orgId)`) — that pattern leaks
 * existence and is one forgotten guard away from a cross-tenant read.
 *
 * A scoped fetch returns the row only when it belongs to the caller's org;
 * otherwise null. The controller maps null -> 403 for BOTH not-found and
 * not-yours (notFoundOrForbidden), so an opaque non-enumerable UUID leaks no
 * existence information.
 *
 * Downstream repositories (deals, lenders, statements, offers, …) compose these
 * helpers against their own Prisma delegate to inherit the invariant. App-layer
 * scoping is the Phase-10 isolation mechanism; Postgres RLS is the Phase-11
 * belt-and-suspenders (D-19) — do NOT pull it forward here.
 */

/** The minimum tenant scope on every owned query. */
export interface OrgScope {
  orgId: string;
}

/** A single-row owned fetch scope: an opaque id within an org. */
export interface OwnedScope extends OrgScope {
  id: string;
}

/**
 * The shape of a Prisma model delegate this base needs. Each method takes a
 * Prisma args object and returns a promise; typed loosely so any generated
 * delegate (deal, lender, …) satisfies it without a per-model generic.
 */
export interface PrismaDelegate {
  findFirst(args: { where: Record<string, unknown> }): Promise<unknown>;
  findMany(args: {
    where: Record<string, unknown>;
    orderBy?: unknown;
    take?: number;
  }): Promise<unknown[]>;
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
  updateMany(args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }): Promise<{ count: number }>;
  deleteMany(args: {
    where: Record<string, unknown>;
  }): Promise<{ count: number }>;
}

/**
 * The org-scoped base. Construct with a Prisma model delegate (e.g.
 * `prisma.deal`); every method scopes by orgId IN THE WHERE.
 */
export class OwnedRepository<TDelegate extends PrismaDelegate = PrismaDelegate> {
  constructor(protected readonly delegate: TDelegate) {}

  /**
   * Fetch one owned row by id within an org. Ownership (orgId) is IN the WHERE —
   * NEVER fetch-by-id-then-compare. Returns the row or null; the caller maps null
   * -> 403 via notFoundOrForbidden().
   */
  async findOwned(scope: OwnedScope): Promise<unknown | null> {
    const row = await this.delegate.findFirst({
      where: { id: scope.id, orgId: scope.orgId },
    });
    return row ?? null;
  }

  /** List every row owned by the caller's org (orgId in the WHERE). */
  async listForOrg(
    scope: OrgScope,
    opts: { orderBy?: unknown; take?: number } = {},
  ): Promise<unknown[]> {
    return this.delegate.findMany({
      where: { orgId: scope.orgId },
      ...(opts.orderBy ? { orderBy: opts.orderBy } : {}),
      ...(opts.take ? { take: opts.take } : {}),
    });
  }

  /** Create a row, stamping the owning orgId into the data (never client-trusted). */
  async create(scope: OrgScope, data: Record<string, unknown>): Promise<unknown> {
    return this.delegate.create({ data: { ...data, orgId: scope.orgId } });
  }

  /**
   * Update one owned row — orgId IN the WHERE so a cross-tenant id updates
   * nothing (count 0). Returns the affected count; the caller maps 0 -> 403.
   */
  async updateOwned(
    scope: OwnedScope,
    data: Record<string, unknown>,
  ): Promise<number> {
    const res = await this.delegate.updateMany({
      where: { id: scope.id, orgId: scope.orgId },
      data,
    });
    return res.count;
  }

  /**
   * Delete one owned row — orgId IN the WHERE so a cross-tenant id deletes
   * nothing (count 0, no existence leak). Returns the affected count.
   */
  async deleteOwned(scope: OwnedScope): Promise<number> {
    const res = await this.delegate.deleteMany({
      where: { id: scope.id, orgId: scope.orgId },
    });
    return res.count;
  }
}

/**
 * The single null -> 403 mapping helper. A controller calls this when an owned
 * fetch returns null so not-found and not-yours are INDISTINGUISHABLE to the
 * caller (an opaque id leaks no existence). Always throws — never returns.
 */
export function notFoundOrForbidden(): never {
  throw new ForbiddenException('You do not have access to this resource.');
}
