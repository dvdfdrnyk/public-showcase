import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ReviewService } from './review.service';
import { PackageService } from './package.service';
import { EmailBodyService } from './email-body.service';
import { LendersRepository } from '../lenders/lenders.repository';
import { AuditService } from '../audit/audit.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { AssignDto, EmailBodyDto, SendDto } from './dto/review.dto';

/**
 * ReviewController (Plan 10-13, req 11). The review + simulated-send surface. NOT @Public(),
 * so the global JwtAuthGuard requires a verified JWT and attaches req.user; orgId comes from
 * the verified token, NEVER the URL/body (D-19). Every route is org-scoped in the service /
 * repository (a non-owned deal/lender -> 403, no existence leak).
 *
 *   - GET   /review                    org-scoped review queue (oldest-first, with assignment)
 *   - PATCH /review/:dealId/assign     set the assignee on a deal
 *   - POST  /deals/:id/package         assemble the submission package (app PDF + statements +
 *                                      summary sheet); returns the stable contentsHash
 *   - POST  /deals/:id/email-body      build the addressed (UNSENT) email body for a lender
 *
 * The POST /deals/:id/send route (per-send record + the no-transmission guarantee) is added in
 * Task 2.
 */
@Controller()
export class ReviewController {
  constructor(
    private readonly review: ReviewService,
    private readonly packages: PackageService,
    private readonly emailBody: EmailBodyService,
    private readonly lenders: LendersRepository,
    private readonly audit: AuditService,
  ) {}

  /** The org-scoped review queue (deals awaiting action, oldest-first, with assignment). */
  @Get('review')
  async queue(@CurrentUser() user: AuthPrincipal) {
    return this.review.queue({ orgId: user.orgId });
  }

  /** Assign a deal to a rep (org-scoped; cross-tenant -> 403). Audited. */
  @Patch('review/:dealId/assign')
  @HttpCode(HttpStatus.OK)
  async assign(
    @CurrentUser() user: AuthPrincipal,
    @Param('dealId') dealId: string,
    @Body() dto: AssignDto,
  ) {
    const updated = await this.review.assign(
      { orgId: user.orgId, dealId },
      dto.assignedRepId,
    );
    await this.audit.record({
      actorId: user.userId,
      action: 'assign',
      targetType: 'deal',
      targetId: dealId,
      orgId: user.orgId,
    });
    return updated;
  }

  /**
   * Assemble the submission package for a deal (org-scoped). Returns the package id, the STABLE
   * contentsHash and whether a summary sheet is bundled. The server-side file paths stay on the
   * SubmissionPackage row: a client never learns where files live on disk.
   */
  @Post('deals/:id/package')
  async assemble(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const result = await this.packages.assemblePackage({ orgId: user.orgId, dealId: id });
    await this.audit.record({
      actorId: user.userId,
      action: 'package',
      targetType: 'deal',
      targetId: id,
      orgId: user.orgId,
    });
    return {
      packageId: result.packageId,
      contentsHash: result.contentsHash,
      hasSummary: result.summaryPath !== null,
    };
  }

  /**
   * Build the addressed (but UNSENT) email body for a deal -> lender. The lender must belong
   * to the caller's org (D-19) — a cross-tenant lender id 403s. THIS DOES NOT SEND — it only
   * returns the artifact (recipients + subject + body).
   */
  @Post('deals/:id/email-body')
  async buildEmailBody(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: EmailBodyDto,
  ) {
    const deal = await this.review.dealAddressing({ orgId: user.orgId, dealId: id });
    if (!deal) notFoundOrForbidden();
    const lender = (await this.lenders.findOwnedLender({
      id: dto.lenderId,
      orgId: user.orgId,
    })) as { name: string } | null;
    if (!lender) notFoundOrForbidden();
    return this.emailBody.buildEmailBody({
      deal: { legalName: deal.legalName, dba: deal.dba },
      lender: { name: lender.name },
    });
  }

  /**
   * The simulated SEND (record only — req 11). With no lenderIds this is the CONSENT-only
   * check (the retained 10-06 contract: 403 without consent, 200 + {consentOk} with it). With
   * lenderIds it runs the full send for each lender: consent + dup-guard re-check, package
   * assembly, addressed-but-UNSENT email body, a per-send SendRecord, status -> Sent, audit.
   *
   * NOTHING is transmitted (req 11; T-10-59) — the SendRecord IS the artifact. Explicit 200:
   * a send returns the record(s), not a new top-level addressable resource path.
   */
  @Post('deals/:id/send')
  @HttpCode(HttpStatus.OK)
  async send(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: SendDto,
  ) {
    const lenderIds = dto.lenderIds ?? [];
    return this.review.send({
      orgId: user.orgId,
      dealId: id,
      lenderIds,
      actorId: user.userId,
    });
  }
}
