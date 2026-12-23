import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import { DealsService } from '../deals/deals.service';
import { DupGuardService } from '../matching/dup-guard.service';
import { AuditService } from '../audit/audit.service';
import { DiscrepanciesService } from '../discrepancies/discrepancies.service';
import { PackageService } from './package.service';
import { EmailBodyService } from './email-body.service';

/**
 * ReviewService — the review queue + assignment + the simulated SEND (Plan 10-13, req 11).
 *
 * The review queue lists the org's deals AWAITING ACTION (status NeedsReview | Matched),
 * OLDEST-FIRST (createdAt ascending — the oldest deal is the highest review priority), with
 * its assignment (assignedRepId). `assign` sets the assignee on a deal.
 *
 * `send` is the spine's output stage MINUS transmission. For each selected lender it:
 *   1. re-checks the CONSENT hard-gate (DealsService.assertConsent) -> 403 without consent
 *      (the 10-06 gate enforced at the real send action, T-10-56),
 *   2. re-checks the DUP-GUARD (DupGuardService.isLocked) -> a locked lender is REJECTED with
 *      its unlock date (T-10-57), never silently re-sent,
 *   3. assembles the submission package (PackageService) + builds the addressed-but-UNSENT
 *      email body (EmailBodyService),
 *   4. writes a per-send SendRecord { contentsHash, recipients, emailBody, sentAt } — the
 *      immutable dispute trail (T-10-58),
 *   5. advances the deal status to Sent,
 *   6. records ONE append-only audit row (req 3).
 *
 * HARD CONSTRAINT (req 11; T-10-59): the send path TRANSMITS NOTHING. There is no SMTP /
 * email-API call anywhere — the SendRecord IS the artifact. Real email send is Phase 11.
 *
 * Everything is org-scoped (orgId IN every WHERE — D-19); a non-owned deal/lender -> 403.
 */

/** The deal statuses that are AWAITING ACTION (the review queue surface). */
export const ACTIONABLE_STATUSES = ['NeedsReview', 'Matched'] as const;

/** The serialized per-send record returned to the caller (the SendRecord projection). */
export interface SendRecordView {
  id: string;
  lenderId: string;
  packageId: string;
  recipients: string[];
  contentsHash: string;
  sentAt: string;
}

@Injectable()
export class ReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly packages: PackageService,
    private readonly emailBody: EmailBodyService,
    private readonly deals: DealsService,
    private readonly dupGuard: DupGuardService,
    private readonly audit: AuditService,
    private readonly discrepancies: DiscrepanciesService,
  ) {}

  /**
   * The org's review queue: deals in an actionable status, oldest-first, with assignment.
   * orgId is IN the WHERE (D-19) so a caller only ever sees its own org's deals.
   */
  async queue(scope: { orgId: string }) {
    return this.prisma.deal.findMany({
      where: { orgId: scope.orgId, status: { in: [...ACTIONABLE_STATUSES] } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        legalName: true,
        dba: true,
        status: true,
        assignedRepId: true,
        createdAt: true,
      },
    });
  }

  /**
   * Org-scoped fetch of a deal's ADDRESSING fields (legalName + dba) for the email body.
   * orgId IS in the WHERE (D-19); returns null for a non-owned deal (the controller maps
   * null -> 403, no existence leak).
   */
  async dealAddressing(scope: { orgId: string; dealId: string }) {
    return this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
      select: { id: true, legalName: true, dba: true },
    });
  }

  /**
   * Assign a deal to a rep. orgId IS in the WHERE (updateMany) so a cross-tenant deal id
   * updates nothing (count 0 -> 403). The assignee must be an ACTIVE user of the same org: a
   * deal can never point at another org's user (or a deactivated one) -> 422. Returns the
   * updated deal.
   */
  async assign(scope: { orgId: string; dealId: string }, assignedRepId: string) {
    const assignee = await this.prisma.user.findFirst({
      where: { id: assignedRepId, orgId: scope.orgId, deactivatedAt: null },
      select: { id: true },
    });
    if (!assignee) {
      throw new UnprocessableEntityException('assignedRepId must be an active member of this org');
    }
    const res = await this.prisma.deal.updateMany({
      where: { id: scope.dealId, orgId: scope.orgId },
      data: { assignedRepId },
    });
    if (res.count === 0) notFoundOrForbidden();
    return this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
      select: { id: true, assignedRepId: true, status: true },
    });
  }

  /**
   * The simulated SEND (record only — req 11). For each selected lender: re-check consent +
   * dup-guard, assemble the package, build the addressed (UNSENT) email body, write a
   * SendRecord, advance the deal to Sent, audit. NOTHING is transmitted.
   *
   * With NO lenderIds this is the consent-only pre-check (the retained 10-06 contract): 403
   * without consent, else `{ consentOk: true }` with the deal status untouched (a rep can
   * verify a deal is sendable before selecting lenders). With lenderIds it returns the per-send
   * records written. A consent-less deal -> 403 (no record written); a dup-locked lender -> 409
   * with its unlock date (no record written for that lender).
   */
  async send(scope: {
    orgId: string;
    dealId: string;
    lenderIds: string[];
    actorId: string;
  }): Promise<SendRecordView[] | { dealId: string; consentOk: true }> {
    const deal = (await this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
    })) as { id: string; legalName: string; dba: string | null; consentArtifactId: string | null } | null;
    if (!deal) notFoundOrForbidden();

    // (1) Consent hard-gate re-checked at the real send action (T-10-56). A blocked attempt is
    // audited before the 403 is thrown (Repudiation mitigation), and NO record is written.
    try {
      DealsService.assertConsent(deal);
    } catch (err) {
      await this.audit.record({
        actorId: scope.actorId,
        action: 'send-blocked-no-consent',
        targetType: 'deal',
        targetId: scope.dealId,
        orgId: scope.orgId,
      });
      throw err;
    }

    // No lenders selected -> the consent-only pre-check (no package, no record, no status
    // change). The consent gate has passed.
    if (scope.lenderIds.length === 0) {
      return { dealId: scope.dealId, consentOk: true };
    }

    // (3) Discrepancy-resolution gate (10.5-05, REQ-4/D-05/D-06) — the THIRD independent pre-send
    // gate, re-checked SERVER-SIDE (a UI-only block is bypassable, T-105-10). countUnresolved is
    // KIND-AGNOSTIC, so an unacknowledged §10 statistical flag (worker-written, plan 04) blocks
    // the send exactly as a §9 consistency flag does (D-06). The blocked attempt is audited
    // (Repudiation mitigation, T-105-11) before the 409 is thrown, and NO record is written.
    const open = await this.discrepancies.countUnresolved({
      orgId: scope.orgId,
      dealId: scope.dealId,
    });
    if (open > 0) {
      await this.audit.record({
        actorId: scope.actorId,
        action: 'send-blocked-open-discrepancies',
        targetType: 'deal',
        targetId: scope.dealId,
        orgId: scope.orgId,
      });
      throw new ConflictException(
        `This deal has ${open} unresolved discrepancies. Resolve every item before sending.`,
      );
    }

    const records: SendRecordView[] = [];
    for (const lenderId of scope.lenderIds) {
      // The lender must belong to the caller's org (D-19) — a cross-tenant lender id 403s.
      const lender = (await this.prisma.lender.findFirst({
        where: { id: lenderId, orgId: scope.orgId },
      })) as { id: string; name: string } | null;
      if (!lender) notFoundOrForbidden();

      // (2) Dup-guard re-checked at send time (T-10-57): a locked lender is REJECTED with its
      // unlock date so the rep knows when they can resubmit. No record is written for it.
      const lock = await this.dupGuard.isLocked({
        orgId: scope.orgId,
        dealId: scope.dealId,
        lenderId,
      });
      if (lock.locked) {
        await this.audit.record({
          actorId: scope.actorId,
          action: 'send-blocked-dup-locked',
          targetType: 'deal',
          targetId: scope.dealId,
          orgId: scope.orgId,
        });
        throw new ConflictException(
          `This lender was sent this merchant within the resubmission window. It is locked until ${
            lock.unlockDate ? lock.unlockDate.toISOString() : 'the window elapses'
          }.`,
        );
      }

      // (3) Assemble the package + build the addressed (UNSENT) email body.
      const pkg = await this.packages.assemblePackage({
        orgId: scope.orgId,
        dealId: scope.dealId,
      });
      const email = this.emailBody.buildEmailBody({
        deal: { legalName: deal.legalName, dba: deal.dba },
        lender: { name: lender.name },
      });

      // (4) Write the per-send record. THIS IS THE ARTIFACT — nothing is transmitted (req 11).
      const row = await this.prisma.sendRecord.create({
        data: {
          orgId: scope.orgId,
          dealId: scope.dealId,
          packageId: pkg.packageId,
          lenderId,
          recipients: email.recipients as never,
          contentsHash: pkg.contentsHash,
          emailBody: `${email.subject}\n\n${email.body}`,
        },
      });

      records.push({
        id: row.id,
        lenderId,
        packageId: pkg.packageId,
        recipients: email.recipients,
        contentsHash: pkg.contentsHash,
        sentAt: row.sentAt.toISOString(),
      });
    }

    // (5) Advance the deal status to Sent (org-scoped).
    await this.prisma.deal.updateMany({
      where: { id: scope.dealId, orgId: scope.orgId },
      data: { status: 'Sent' },
    });

    // (6) Audit the send action (req 3).
    await this.audit.record({
      actorId: scope.actorId,
      action: 'send',
      targetType: 'deal',
      targetId: scope.dealId,
      orgId: scope.orgId,
    });

    return records;
  }
}
