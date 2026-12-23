import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UnprocessableEntityException,
  UploadedFiles,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { DealsService } from './deals.service';
import { CreateDealDto } from './dto/create-deal.dto';
import { UpdateDealDto } from './dto/update-deal.dto';
import { UploadFilesDto } from './dto/upload-files.dto';
import { buildUploadOptions, currentMaxFiles, hasPdfHeader } from './upload.config';
import { MulterExceptionFilter } from './multer-exception.filter';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';

/**
 * DealsController (Plan 10-06, req 4). The deal-intake surface — NOT @Public(), so
 * the global JwtAuthGuard requires a verified JWT and attaches req.user; orgId
 * comes from the verified token, NEVER the URL/body (D-19 tenancy).
 *
 *   - POST /deals             create a deal (full merchant/business intake) -> 201
 *   - GET  /deals             org-scoped list, ?status= + ?search= filters
 *   - GET  /deals/:id          org-scoped single deal (null -> 403, D-19)
 *   - POST /deals/:id/files    multi-file upload, per-file fileType tagging,
 *                              parse_job enqueue per statement (Task 2)
 *   - POST /deals/:id/send     consent HARD-GATE: 403 without a consent artifact,
 *                              200 with one (the real send is 10-13) (Task 2)
 */
@Controller('deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @Post()
  async create(@CurrentUser() user: AuthPrincipal, @Body() dto: CreateDealDto) {
    return this.deals.create(user, dto);
  }

  @Get()
  async list(
    @CurrentUser() user: AuthPrincipal,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.deals.list(user, { status, search });
  }

  /**
   * GET /deals/check-duplicate?ein=&name= — the intake-banner duplicate probe
   * (design-prompt screen 3). Returns org-scoped EIN-exact + fuzzy business-name
   * matches against the caller's PRIOR deals (T-10-70) BEFORE a deal is created.
   * Declared ABOVE the `:id` param route so the literal path is not captured by it.
   */
  @Get('check-duplicate')
  async checkDuplicate(
    @CurrentUser() user: AuthPrincipal,
    @Query('ein') ein?: string,
    @Query('name') name?: string,
  ) {
    return this.deals.checkDuplicate(user, { ein, name });
  }

  /**
   * GET /deals/:id — the single-deal PROCESSING snapshot (FE DealProcessing: files +
   * per-month recon + fraud flag), assembled from the deal's live rows. Records a
   * 'view' audit row; a cross-tenant id -> 403. Declared BELOW the literal
   * `check-duplicate` route so that path is not captured by the `:id` param.
   */
  @Get(':id')
  async get(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.deals.get(user, id);
  }

  /**
   * GET /deals/:id/record — the full EDITABLE merchant record (the Merchant Profile screen): the
   * business identity (scalar columns + extras) + the owners array. Org-scoped (a cross-tenant id
   * -> 403). The sensitive owner fields (ssn / dob / home address) are present in the shape but
   * returned EMPTY — never read from the DB (Phase 11 PII; the application-parser fills them later).
   */
  @Get(':id/record')
  async getRecord(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.deals.getRecord(user, id);
  }

  /**
   * PATCH /deals/:id — partial update of the editable merchant record (Merchant Profile editing).
   * Org-scoped (a cross-tenant id -> 403). The global ValidationPipe (422 on a malformed value)
   * whitelists the body, so an owner's ssn / dob / home address are stripped and never persisted.
   * Returns the fresh DealRecordView.
   */
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateDealDto,
  ) {
    return this.deals.updateRecord(user, id, dto);
  }

  /**
   * GET /deals/:id/send-gates — the three pre-send gate states (consent +
   * duplicate-guard + discrepancy-resolution) read together for Review and send.
   * Org-scoped (a cross-tenant id -> 403). The FE disable is advisory; the
   * authoritative gate is re-checked server-side on the real send.
   */
  @Get(':id/send-gates')
  async sendGates(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.deals.sendGates(user, id);
  }

  /**
   * Multi-file upload. The FilesInterceptor (Multer) enforces the env file-count
   * cap, per-file size cap, application/pdf-only filter, and SERVER-ASSIGNED
   * storage path (upload.config); the handler then sniffs each stored file for a
   * real PDF header. The route-scoped MulterExceptionFilter deletes the stored
   * files on ANY failure, maps a limit breach / non-PDF rejection to a 422 (never
   * a 500), and hands a cross-tenant 403 to the global filter unchanged. The
   * `fileType` form field tags every file; each statement enqueues a parse_job
   * (the row IS the queue, D-07).
   */
  @Post(':id/files')
  @UseFilters(MulterExceptionFilter)
  @UseInterceptors(FilesInterceptor('files', undefined, buildUploadOptions()))
  async uploadFiles(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @UploadedFiles() files: Array<{ path: string; originalname: string }> | undefined,
    @Body() dto: UploadFilesDto,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('at least one file is required');
    }
    // Authoritative env-driven file-count cap (T-10-28 DoS guard), read at REQUEST
    // time. The Multer `limits.files` is the streaming-level guard but its option
    // is fixed at decorator-eval; this request-time check is the source of truth
    // regardless of load order and never depends on it.
    const maxFiles = currentMaxFiles();
    if (files.length > maxFiles) {
      throw new UnprocessableEntityException(
        `upload exceeds the ${maxFiles}-file per-request cap`,
      );
    }
    // Content sniffing: the declared Content-Type is client-controlled, so every stored file must
    // also START like a PDF. A mismatch rejects the whole request (the route filter removes the
    // stored files and answers 422) before anything is recorded or queued for parsing.
    for (const f of files) {
      if (!(await hasPdfHeader(f.path))) {
        throw new BadRequestException('only PDF files are accepted');
      }
    }
    return this.deals.uploadFiles(
      user,
      id,
      dto.fileType,
      files.map((f) => ({ path: f.path, originalName: f.originalname })),
    );
  }

  /**
   * File removal (the per-document Remove control). Soft-exclude first (reversible), then from the
   * excluded state the FE offers Recover or a permanent Delete. All three are org-scoped (a cross-
   * tenant deal/file id -> 403) and append-only audited.
   *
   *   - POST   /deals/:id/files/:fileId/exclude  -> hide + stop counting (excludedAt = now)
   *   - POST   /deals/:id/files/:fileId/recover  -> bring it back (excludedAt = null)
   *   - DELETE /deals/:id/files/:fileId          -> permanently delete the file + its parsed data
   */
  @Post(':id/files/:fileId/exclude')
  async excludeFile(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
  ) {
    return this.deals.excludeFile(user, id, fileId);
  }

  @Post(':id/files/:fileId/recover')
  async recoverFile(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
  ) {
    return this.deals.recoverFile(user, id, fileId);
  }

  @Delete(':id/files/:fileId')
  async deleteFile(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
  ) {
    return this.deals.deleteFile(user, id, fileId);
  }

  // POST /deals/:id/send now lives on the ReviewController (Plan 10-13): the full
  // package + addressed-unsent email body + per-send record, with the consent gate
  // (DealsService.assertConsent) + the dup-guard re-checked at send time. The 10-06
  // consent-only scaffold route was retired here once the real send landed.
}
