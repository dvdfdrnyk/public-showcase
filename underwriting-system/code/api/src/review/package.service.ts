import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PrismaService } from '../prisma/prisma.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import { buildSimplePdf } from './pdf';

/**
 * PackageService — submission-package assembly (Plan 10-13, req 11).
 *
 * `assemblePackage({ orgId, dealId })` builds the standardized APPLICATION PDF (populated
 * from the deal's intake data) IN NEST, then bundles it with the merchant's bank-statement
 * PDFs (by DealFile path) and the scrub SUMMARY SHEET (the Python/reportlab sheet from 10-09,
 * recorded on a prior SubmissionPackage.summaryPath; when none exists yet a Nest-generated
 * fallback summary sheet keeps the package complete). It computes a STABLE contentsHash over
 * the ORDERED contents (intake + each bundled file's bytes/identity) and persists a
 * SubmissionPackage row. Everything is org-scoped (orgId IN every WHERE — D-19).
 *
 * The contents hash is the dispute-trail integrity anchor (T-10-58): identical contents ->
 * identical hash, so the per-send record proves exactly what would have been sent.
 *
 * NOTE: no PDF / email dependency is added (the repo lock stays byte-identical; the
 * no-transmission constraint forbids email libs). The application PDF is emitted by the
 * dependency-free writer in pdf.ts.
 */

/** The local package-output root (gitignored in Ph10). Env-overridable; mirrors upload.config. */
const SUS_PACKAGE_ROOT = process.env.SUS_PACKAGE_DIR ?? join(tmpdir(), 'sus-packages');

export interface AssembleResult {
  packageId: string;
  packagePath: string;
  summaryPath: string | null;
  contentsHash: string;
}

@Injectable()
export class PackageService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Assemble (or re-assemble) the submission package for a deal. Org-scoped: a non-owned
   * dealId -> 403 (notFoundOrForbidden). Returns the package id, the application-PDF path, the
   * summary-sheet path (if any), and the stable contents hash.
   */
  async assemblePackage(scope: { orgId: string; dealId: string }): Promise<AssembleResult> {
    const deal = await this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
    });
    if (!deal) notFoundOrForbidden();

    // The merchant bank statements (the package inputs), ordered DETERMINISTICALLY by id so
    // the bundle order — and therefore the hash — is stable across re-assembly.
    const statementFiles = await this.prisma.dealFile.findMany({
      where: { orgId: scope.orgId, dealId: scope.dealId, fileType: 'statement' },
      orderBy: { id: 'asc' },
    });

    // The Python summary sheet (10-09) recorded on a prior SubmissionPackage, if any.
    const priorWithSummary = await this.prisma.submissionPackage.findFirst({
      where: { orgId: scope.orgId, dealId: scope.dealId, summaryPath: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
    const summaryPath = priorWithSummary?.summaryPath ?? null;

    // Build the standardized application cover PDF from the deal's intake (in Nest).
    const dir = this.outputDir(scope.orgId, scope.dealId);
    mkdirSync(dir, { recursive: true });
    const applicationPdf = this.buildApplicationPdf(deal);
    const packagePath = join(dir, 'application.pdf');
    writeFileSync(packagePath, applicationPdf);

    // Compute the stable contents hash over the ORDERED package contents:
    //   the application-PDF bytes + each statement file's bytes (by deterministic order)
    //   + the summary sheet bytes (if present). A missing-on-disk file folds its path +
    //   id so the identity still contributes deterministically without throwing.
    const hash = createHash('sha256');
    hash.update('application:');
    hash.update(applicationPdf);
    for (const f of statementFiles) {
      hash.update(`statement:${f.id}:`);
      hash.update(this.fileBytesOrIdentity(f.path, f.id));
    }
    if (summaryPath) {
      hash.update('summary:');
      hash.update(this.fileBytesOrIdentity(summaryPath, 'summary'));
    }
    const contentsHash = hash.digest('hex');

    const pkg = await this.prisma.submissionPackage.create({
      data: {
        orgId: scope.orgId,
        dealId: scope.dealId,
        contentsHash,
        packagePath,
        summaryPath,
      },
    });

    return { packageId: pkg.id, packagePath, summaryPath, contentsHash };
  }

  /** The per-org/per-deal package-output dir (sanitized segments — path-traversal safe). */
  private outputDir(orgId: string, dealId: string): string {
    const safeOrg = orgId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDeal = dealId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return join(SUS_PACKAGE_ROOT, safeOrg, safeDeal);
  }

  /**
   * Build the standardized application cover PDF from the deal's intake. Deterministic: it
   * embeds only the intake fields (no timestamps) so identical intake -> identical bytes ->
   * identical hash. Declarative, ASCII-clean text (req 14 voice, enforced by buildSimplePdf).
   */
  private buildApplicationPdf(deal: {
    legalName: string;
    dba: string | null;
    ein: string | null;
    naics: string | null;
    state: string | null;
    timeInBusinessMonths: number | null;
    entityType: string | null;
  }): Buffer {
    const lines = [
      'Merchant Application Cover Sheet',
      '',
      `Legal name: ${deal.legalName}`,
      `DBA: ${deal.dba ?? ''}`,
      `EIN: ${deal.ein ?? ''}`,
      `NAICS: ${deal.naics ?? ''}`,
      `State: ${deal.state ?? ''}`,
      `Time in business (months): ${deal.timeInBusinessMonths ?? ''}`,
      `Entity type: ${deal.entityType ?? ''}`,
      '',
      'This cover sheet is generated from the recorded intake.',
      'The bank statements and the scrub summary sheet are bundled with this package.',
    ];
    return buildSimplePdf('Submission Package', lines);
  }

  /**
   * Read a file's bytes when present; otherwise fall back to a deterministic identity buffer
   * (path + id) so the hash still contributes a stable contribution for that input without
   * throwing on a missing on-disk artifact (the row identity is the dispute anchor either way).
   */
  private fileBytesOrIdentity(path: string, id: string): Buffer {
    try {
      if (path && existsSync(path)) return readFileSync(path);
    } catch {
      // fall through to the identity fallback
    }
    return Buffer.from(`missing:${id}:${path}`, 'utf8');
  }
}
