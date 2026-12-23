import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { LendersRepository } from './lenders.repository';
import { LenderCriteriaService } from './lender-criteria.service';
import { AuditService } from '../audit/audit.service';
import { CreateLenderDto, UpdateLenderStatusDto } from './dto/create-lender.dto';
import { SaveCriteriaDto } from './dto/lender-criteria.dto';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { notFoundOrForbidden } from '../common/owned.repository';
import {
  defaultCriteriaView,
  toCriteriaView,
  toLenderRow,
  type LenderCriteriaView,
  type LendersView,
  type RawLender,
} from './lenders-view';

/**
 * LendersController (Plan 10-10, req 9). The lender-management + criteria surface.
 * NOT @Public(), so the global JwtAuthGuard requires a verified JWT and attaches
 * req.user; orgId comes from the verified token, NEVER the URL/body (D-19).
 *
 * ADMIN-ONLY MUTATIONS (T-10-45): every lender/criteria WRITE carries
 * @Roles('admin') so a rep hitting it gets 403 (the RolesGuard runs after the
 * JwtAuthGuard). READS (list / get / criteria / history) are open to any
 * authenticated principal in the org — a rep needs to see lenders + their criteria
 * to work a deal, but cannot change them.
 *
 *   - GET   /lenders                    org-scoped list (any role)
 *   - GET   /lenders/:id                org-scoped single lender (null -> 403)
 *   - POST  /lenders                    create (@Roles('admin')) -> 201
 *   - PATCH /lenders/:id                pause / reactivate (@Roles('admin'))
 *   - PUT   /lenders/:id/criteria       save a NEW criteria version (@Roles('admin'))
 *   - GET   /lenders/:id/criteria        the ACTIVE criteria version (any role)
 *   - GET   /lenders/:id/criteria/history the full retained version history (any role)
 *
 * Every mutation writes ONE append-only audit row (req 3): create / status-change
 * / criteria-change are all recorded with actor + action + target + org.
 */
@Controller('lenders')
export class LendersController {
  constructor(
    private readonly lenders: LendersRepository,
    private readonly criteria: LenderCriteriaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The org-scoped lender table + active criteria set, assembled into the FE LendersView shape
   * (frontend/src/seed/seedData.ts): { lenders: LenderRow[], criteria: LenderCriteria }. Each
   * LenderRow carries its latest criteria-version number + that version's date (M/D); `criteria`
   * is the active criteria of the FIRST lender (a zeroed default when the org has no lenders or
   * the first lender has no criteria version yet) — so a fresh org returns { lenders:[],
   * criteria:<default> }, never a crash. Reads stay org-scoped (orgId IN every WHERE, D-19).
   */
  @Get()
  async list(@CurrentUser() user: AuthPrincipal): Promise<LendersView> {
    const rows = (await this.lenders.listForOrgLenders({
      orgId: user.orgId,
    })) as RawLender[];

    const lenderRows = await Promise.all(
      rows.map(async (lender) => {
        const latest = await this.criteria.getLatestVersion(user.orgId, lender.id);
        return toLenderRow(lender, latest);
      }),
    );

    // `criteria` = the ACTIVE criteria of the FIRST lender (latest by effectiveAt). Default when
    // there are no lenders or the first lender has no criteria version yet.
    const first = rows[0];
    let criteria = defaultCriteriaView();
    if (first) {
      const active = await this.criteria.getActiveCriteria(user.orgId, first.id);
      if (active) criteria = toCriteriaView(first.id, active.criteria);
    }

    return { lenders: lenderRows, criteria };
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const lender = await this.lenders.findOwnedLender({ id, orgId: user.orgId });
    if (!lender) notFoundOrForbidden();
    return lender;
  }

  @Post()
  @Roles('admin')
  async create(@CurrentUser() user: AuthPrincipal, @Body() dto: CreateLenderDto) {
    const lender = (await this.lenders.createLender(
      { orgId: user.orgId },
      { name: dto.name, status: dto.status, affinity: dto.affinity },
    )) as { id: string };
    await this.audit.record({
      actorId: user.userId,
      action: 'create',
      targetType: 'lender',
      targetId: lender.id,
      orgId: user.orgId,
    });
    return lender;
  }

  @Patch(':id')
  @Roles('admin')
  async setStatus(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateLenderStatusDto,
  ) {
    const updated = await this.lenders.updateLender(
      { id, orgId: user.orgId },
      { status: dto.status, affinity: dto.affinity },
    );
    if (!updated) notFoundOrForbidden();
    // Record the most specific action: a status change names the new status; an
    // affinity-only change names the affinity (req 3 audit of every lender mutation).
    const action = dto.status
      ? `status-${dto.status}`
      : dto.affinity
        ? `affinity-${dto.affinity}`
        : 'update';
    await this.audit.record({
      actorId: user.userId,
      action,
      targetType: 'lender',
      targetId: id,
      orgId: user.orgId,
    });
    return updated;
  }

  /**
   * Save a NEW criteria version (new-row-per-edit, req 9). The lender must belong
   * to the caller's org (D-19) — a cross-tenant lender id 403s BEFORE any criteria
   * row is written. Returns the freshly-written version row (version, effectiveAt,
   * criteria, weights). Explicit 200 (a save returns the new version, not a new
   * top-level addressable resource path).
   */
  @Put(':id/criteria')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async saveCriteria(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: SaveCriteriaDto,
  ) {
    // Ownership check FIRST (orgId in the WHERE, D-19) — cross-tenant -> 403 before
    // any criteria version is created.
    const lender = await this.lenders.findOwnedLender({ id, orgId: user.orgId });
    if (!lender) notFoundOrForbidden();

    const version = await this.criteria.saveCriteria({
      orgId: user.orgId,
      lenderId: id,
      criteria: dto.criteria,
      weights: dto.weights,
    });
    await this.audit.record({
      actorId: user.userId,
      action: 'criteria-change',
      targetType: 'lender',
      targetId: id,
      orgId: user.orgId,
    });
    return version;
  }

  /**
   * The ACTIVE criteria for a lender (latest by effectiveAt), mapped to the FE LenderCriteria view
   * (frontend fetchLenderCriteria consumes this flat shape: advanceRange tuple, positionAppetite as
   * a readable string, lenderId) via the SAME toCriteriaView the GET /lenders list uses — one
   * mapping source. Returns null when the lender has no criteria version yet (a fresh lender renders
   * the blank schema). A cross-tenant / unknown lender still 403s (null lender -> notFoundOrForbidden).
   */
  @Get(':id/criteria')
  async getActiveCriteria(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
  ): Promise<LenderCriteriaView | null> {
    const lender = await this.lenders.findOwnedLender({ id, orgId: user.orgId });
    if (!lender) notFoundOrForbidden();
    const active = await this.criteria.getActiveCriteria(user.orgId, id);
    return active ? toCriteriaView(id, active.criteria) : null;
  }

  /** The full retained criteria version history for a lender (oldest-first). */
  @Get(':id/criteria/history')
  async getCriteriaHistory(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
  ) {
    const lender = await this.lenders.findOwnedLender({ id, orgId: user.orgId });
    if (!lender) notFoundOrForbidden();
    return this.criteria.getCriteriaHistory(user.orgId, id);
  }
}
