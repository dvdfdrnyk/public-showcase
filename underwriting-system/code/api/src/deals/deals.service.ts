import { ForbiddenException, Injectable } from '@nestjs/common';
import { DealsRepository, type ListDealsScope } from './deals.repository';
import { AuditService } from '../audit/audit.service';
import { ParseJobsService } from '../parse-jobs/parse-jobs.service';
import {
  DuplicateDetectionService,
  type DuplicateMatch,
} from './duplicate-detection.service';
import { CreateDealDto } from './dto/create-deal.dto';
import { UpdateDealDto } from './dto/update-deal.dto';
import type { DealFileType } from './dto/upload-files.dto';
import {
  ApplicationParseService,
  type ParsedAutofill,
  type ParsedRecordDetails,
  type ParsedSensitiveOwner,
} from './application-parse.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import type { AuthPrincipal } from '../auth/current-user.decorator';
import { removeStoredFile } from './upload.config';

/** The shape of an uploaded file as the controller passes it to the service. */
export interface UploadedDealFile {
  /** The SERVER-ASSIGNED storage path (T-10-29 — never the client filename). */
  path: string;
  /** The client filename, preserved for display only. */
  originalName: string;
}

/** The FE deal-list row (seedData.ts DealRow). */
export interface DealRowView {
  id: string;
  legalName: string;
  industry: string;
  monthlyRevenue: number;
  status: string;
  submittedDate: string;
  assignedRep: string;
}

/** The FE per-month reconciliation row (seedData.ts MonthRecon). */
export interface MonthReconView {
  month: string;
  // monthKey (YYYY-MM) groups same-calendar-month statements on the FE; sourceFile is the
  // originating PDF filename, used to title each statement when a month carries more than one.
  monthKey: string;
  sourceFile: string | null;
  opening: number;
  credits: number;
  debits: number;
  computedClosing: number;
  statedClosing: number;
  variance: number;
  passed: boolean;
}

/** The FE single-deal processing snapshot (seedData.ts DealProcessing). */
export interface DealProcessingView {
  dealId: string;
  // `id` lets the FE target a file for removal; `excluded` flags a soft-excluded file (kept in the
  // list so it can be recovered or permanently deleted, but not counted toward the deal's values).
  files: { id: string; name: string; type: string; status: string; excluded: boolean }[];
  recon: MonthReconView[];
  fraudFlag: { name: string; severity: 'warning' | 'error'; reason: string } | null;
}

/** The FE three-gate pre-send state (seedData.ts SendGates). */
export interface SendGatesView {
  dealId: string;
  consent: { passed: boolean; label: string };
  duplicateGuard: { passed: boolean; label: string };
  discrepancyResolution: { passed: boolean; label: string; openCount: number };
}

/** One PERSISTED business owner on the editable record (the non-sensitive contact + ownership). */
export interface OwnerRecordView {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  ownershipPct: number | null;
  // SENSITIVE identity fields — part of the contract, NEVER stored at rest. Always EMPTY from the
  // DB here; the future application-parser is the only source that populates them at retrieval
  // (Phase 11 PII gate). The keys are always present so the contract is stable for that merge.
  ssn: string;
  dateOfBirth: string;
  homeAddress: string;
}

/** The editable business-record fields (scalar Deal columns + the record_details.business extras). */
export interface BusinessRecordView {
  legalName: string;
  dba: string;
  ein: string;
  naics: string;
  industryName: string;
  entityType: string;
  state: string;
  timeInBusinessMonths: number | null;
  businessStartDate: string;
  businessAddress: string;
  secondaryAddress: string;
  city: string;
  zip: string;
  requestedAmount: string;
  useOfFunds: string;
}

/** The full editable merchant record (GET /deals/:id/record + the PATCH response). */
export interface DealRecordView {
  dealId: string;
  business: BusinessRecordView;
  owners: OwnerRecordView[];
  // Session-bound PII (product decision 2026-06-27): an owner's ssn / date of birth / home address
  // populate ONLY in the session where the application is uploaded (the parse-at-upload response),
  // are NEVER stored at rest, and are NEVER re-parsed on a later read. A record READ from the DB
  // therefore always has them empty — this flag marks them unavailable so the FE shows the
  // "re-upload the application to view" note rather than a silent blank.
  sensitiveOwnerData: { available: boolean; note: string };
}

/**
 * One application's parse outcome, returned by uploadFiles for the FE's in-session use. On success
 * `sensitiveOwners` carries ssn/dob/home positionally aligned with the parsed owners — TRANSIENT,
 * never stored. On failure `needsAttention` is set and `error` explains why (the file is still stored).
 */
export interface ApplicationUploadResult {
  fileId: string;
  ok: boolean;
  variantId?: string;
  sensitiveOwners?: ParsedSensitiveOwner[];
  /** The full FE-shaped parsed record for in-session form auto-fill (incl. sensitive). Transient. */
  autofill?: ParsedAutofill;
  needsAttention?: boolean;
  error?: { message: string; detail?: string };
}

/** The note shown when the session-bound sensitive owner fields are not available from a DB read. */
const SENSITIVE_UNAVAILABLE_NOTE =
  'SSN, date of birth, and home address are shown only when the signed application is uploaded, ' +
  'and are never stored. Re-upload the application to view them.';

/** The internal record_details JSON shape persisted on the deal (owners array + business extras). */
interface RecordDetails {
  owners?: Array<{
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    ownershipPct?: number | null;
  }>;
  business?: {
    industryName?: string;
    businessStartDate?: string;
    businessAddress?: string;
    secondaryAddress?: string;
    city?: string;
    zip?: string;
    requestedAmount?: string;
    useOfFunds?: string;
  };
}

/** The minimal Deal row shape the record mapper reads (the columns + the recordDetails JSON). */
interface DealRecordRow {
  id: string;
  legalName: string;
  dba: string | null;
  ein: string | null;
  naics: string | null;
  state: string | null;
  timeInBusinessMonths: number | null;
  entityType: string | null;
  recordDetails: unknown;
  // The intake payload blob (merchantName + ownershipPct, …) — read ONLY to back-fill the primary
  // owner when record_details has no owners saved yet (a deal that predates the editable record).
  merchantInfo: unknown;
}

/** Drop undefined-valued keys so a partial save never overwrites an untouched field with undefined. */
function definedOnly<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

/**
 * Back-fill the primary owner from the intake merchantInfo (merchantName + ownershipPct) for a deal
 * that has NO owners saved in record_details yet — so a deal that predates the editable record (or
 * was never saved on the Merchant Profile) surfaces the owner captured at New Deal intake instead of
 * a blank card. merchantName is split on the first space into first/last; the sensitive fields stay
 * empty (never stored — Phase 11 PII). Returns [] when no merchant name was captured.
 */
function ownerFromMerchantInfo(merchantInfo: unknown): OwnerRecordView[] {
  const mi = (merchantInfo ?? {}) as { merchantName?: unknown; ownershipPct?: unknown };
  const name = typeof mi.merchantName === 'string' ? mi.merchantName.trim() : '';
  if (!name) return [];
  const space = name.indexOf(' ');
  return [
    {
      firstName: space === -1 ? name : name.slice(0, space),
      lastName: space === -1 ? '' : name.slice(space + 1).trim(),
      email: '',
      phone: '',
      ownershipPct: typeof mi.ownershipPct === 'number' ? mi.ownershipPct : null,
      ssn: '',
      dateOfBirth: '',
      homeAddress: '',
    },
  ];
}

/** The 12 full month names indexed 0..11 (the recon period_start -> "March" mapping). */
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Parse-job status -> FE file-status vocab (queued/in_progress -> validating, …). */
function parseStatusToFe(status: string | undefined): string {
  switch (status) {
    case 'queued':
    case 'in_progress':
      return 'validating';
    case 'complete':
      return 'complete';
    case 'needs_attention':
    case 'failed':
      return 'failed';
    default:
      // A statement with no parse_job yet reads as still validating (work pending).
      return 'validating';
  }
}

/**
 * Application parse_job status -> FE file-status. An application is parsed SYNCHRONOUSLY at upload
 * and its outcome is recorded as a TERMINAL parse_job (DealsService.uploadFiles ->
 * ParseJobsService.recordApplicationOutcome), so — unlike a statement — there is no pending/validating
 * state. A failed parse (`needs_attention`) surfaces as the recoverable "needs_review" chip
 * (re-upload / manual entry); a clean parse is `complete`. An application with NO recorded job
 * (uploaded before parse-outcome tracking existed) falls back to `complete` — it is stored, not
 * pending — so the change never retroactively flags historical uploads.
 */
function applicationStatusToFe(status: string | undefined): string {
  switch (status) {
    case 'needs_attention':
    case 'failed':
      return 'needs_review';
    case 'complete':
      return 'complete';
    default:
      return 'complete';
  }
}

/** Coerce a Prisma Decimal-like / string / number to a finite JS number (0 on failure). */
function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value as never);
  return Number.isFinite(n) ? n : 0;
}

/** Format a Date as "M/D" (the FE display convention; UTC-based, no leading zeros). */
function formatMonthDay(date: Date): string {
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

/**
 * DealsService — deal intake + org-scoped reads (Plan 10-06, req 4, req 3).
 *
 * Every mutating / reading action writes ONE append-only audit row (actor +
 * action + target + org) so a deal create/view is always recorded (req 3,
 * T-10-16). Ownership scoping lives in the repository WHERE (D-19); the service
 * maps a null fetch to 403 via notFoundOrForbidden so a cross-tenant id leaks no
 * existence.
 *
 * The consent hard-gate (assertConsent) is added in Task 2 and wired into the
 * send path; it is a STRUCTURAL server-side control (a UI-only block is
 * bypassable — T-10-27).
 */
@Injectable()
export class DealsService {
  constructor(
    private readonly deals: DealsRepository,
    private readonly audit: AuditService,
    private readonly parseJobs: ParseJobsService,
    private readonly duplicates: DuplicateDetectionService,
    private readonly applicationParser: ApplicationParseService,
  ) {}

  /**
   * Create a deal (status Processing), org-scoped, then record the audit row. The
   * response carries a `duplicates` array (EIN-exact + fuzzy business-name matches
   * against the org's PRIOR deals, excluding the just-created one) so the FE renders
   * the duplicate-warning banner (design-prompt screen 3). Detection is a WARNING,
   * NOT a hard block — the broker decides (req 4/8 refinement wave, T-10-70).
   */
  async create(user: AuthPrincipal, dto: CreateDealDto) {
    // Persist the owners captured at intake into record_details.owners (the editable record's source
    // of truth), keeping ONLY the five non-sensitive fields (ssn/dob/home address are never stored —
    // Phase 11 PII). Written only when at least one owner was supplied; otherwise record_details
    // stays null and the read-time back-fill synthesizes the primary owner from merchantInfo.
    const owners = (dto.owners ?? []).map((o) => ({
      firstName: o.firstName ?? '',
      lastName: o.lastName ?? '',
      email: o.email ?? '',
      phone: o.phone ?? '',
      ownershipPct: typeof o.ownershipPct === 'number' ? o.ownershipPct : null,
    }));
    const recordDetails = owners.length > 0 ? { owners } : null;

    const deal = (await this.deals.createDeal(
      { orgId: user.orgId },
      {
        legalName: dto.legalName,
        dba: dto.dba ?? null,
        ein: dto.ein,
        naics: dto.naics,
        state: dto.state,
        timeInBusinessMonths: dto.timeInBusinessMonths,
        entityType: dto.entityType,
        // The full validated intake payload is preserved as the merchantInfo blob
        // (merchant personal info + business identity) so nothing is dropped.
        merchantInfo: { ...dto },
        recordDetails,
      },
    )) as { id: string };
    await this.audit.record({
      actorId: user.userId,
      action: 'create',
      targetType: 'deal',
      targetId: deal.id,
      orgId: user.orgId,
    });
    // Org-scoped duplicate scan against the org's prior deals (excludes self).
    const duplicates = await this.duplicates.findDuplicates({
      orgId: user.orgId,
      ein: dto.ein,
      legalName: dto.legalName,
      dba: dto.dba ?? null,
      excludeDealId: deal.id,
    });
    return { ...deal, duplicates };
  }

  /**
   * Org-scoped duplicate check for the intake banner BEFORE a deal is created
   * (GET /deals/check-duplicate?ein=&name=). Returns the same EIN-exact + fuzzy
   * business-name matches against the caller org's prior deals (T-10-70). A
   * warning, not a block.
   */
  async checkDuplicate(
    user: AuthPrincipal,
    query: { ein?: string; name?: string },
  ): Promise<{ duplicates: DuplicateMatch[] }> {
    const duplicates = await this.duplicates.findDuplicates({
      orgId: user.orgId,
      ein: query.ein ?? null,
      legalName: query.name ?? null,
    });
    return { duplicates };
  }

  /**
   * Org-scoped, filterable/searchable deal list mapped to the FE DealRow shape
   * (orgId in the WHERE — D-19). Each row:
   *   - industry      = merchantInfo.industry ?? naics ?? "—"
   *   - monthlyRevenue = computed avg monthly true-revenue from the deal's scrub
   *                      metrics if present, else Number(merchantInfo.statedMonthlyRevenue) ?? 0
   *   - submittedDate = createdAt formatted "M/D"
   *   - assignedRep   = merchantInfo.assignedRep ?? "Unassigned"
   * The ?status / ?search filters + org-scoping are preserved.
   */
  async list(user: AuthPrincipal, filter: Omit<ListDealsScope, 'orgId'>): Promise<DealRowView[]> {
    const deals = (await this.deals.listForOrgFiltered({
      orgId: user.orgId,
      ...filter,
    })) as Array<{
      id: string;
      legalName: string;
      naics: string | null;
      status: string;
      merchantInfo: unknown;
      createdAt: Date;
    }>;
    if (deals.length === 0) return [];

    // Pull the per-deal avg-monthly-revenue from scrub metrics in one org-scoped read.
    const dealIds = deals.map((d) => d.id);
    const revenueByDeal = await this.deals.avgMonthlyRevenueByDeal({
      orgId: user.orgId,
      dealIds,
    });

    return deals.map((d) => {
      const merchant = (d.merchantInfo ?? {}) as Record<string, unknown>;
      const computed = revenueByDeal.get(d.id);
      const monthlyRevenue =
        computed !== undefined
          ? computed
          : toNumber(merchant.statedMonthlyRevenue);
      return {
        id: d.id,
        legalName: d.legalName,
        industry:
          (typeof merchant.industry === 'string' && merchant.industry) ||
          d.naics ||
          '—',
        monthlyRevenue,
        status: d.status,
        submittedDate: formatMonthDay(d.createdAt),
        assignedRep:
          (typeof merchant.assignedRep === 'string' && merchant.assignedRep) ||
          'Unassigned',
      };
    });
  }

  /**
   * Org-scoped single-deal PROCESSING snapshot (FE DealProcessing shape); null -> 403
   * (D-19). Records a 'view' audit row on a successful read (req 3: every view is
   * logged). Assembled from deal_file (+ the latest parse_job per statement file),
   * recon_result (joined to its statement for the month), and the highest open
   * statistical discrepancy at warning/error severity (the fraud flag). With no parse
   * data the deal still resolves to a valid empty shape (empty files/recon, null
   * fraudFlag) — never a 500.
   */
  async get(user: AuthPrincipal, id: string): Promise<DealProcessingView> {
    const deal = await this.deals.findOwnedDeal({ id, orgId: user.orgId });
    if (!deal) notFoundOrForbidden();
    await this.audit.record({
      actorId: user.userId,
      action: 'view',
      targetType: 'deal',
      targetId: id,
      orgId: user.orgId,
    });

    const scope = { dealId: id, orgId: user.orgId };
    const [files, parseJobs, recons, flags] = await Promise.all([
      this.deals.listFiles(scope),
      this.deals.listParseJobs(scope),
      this.deals.listReconWithStatements(scope),
      this.deals.listOpenStatisticalFlags(scope),
    ]);

    // The latest parse_job per deal_file_id (the list is newest-first, so the first seen id wins) —
    // drives a statement file's status AND an application's recorded parse outcome. A statement's job
    // is written by the worker; an application's is the terminal row recordApplicationOutcome writes
    // at upload. Other non-statement files (consent / voided_check) have no job and read 'complete'.
    const latestJobByFile = new Map<string, string>();
    for (const j of parseJobs) {
      if (!latestJobByFile.has(j.dealFileId)) latestJobByFile.set(j.dealFileId, j.status);
    }

    const filesView = files.map((f) => {
      const jobStatus = latestJobByFile.get(f.id);
      const status =
        f.fileType === 'statement'
          ? parseStatusToFe(jobStatus)
          : f.fileType === 'application'
            ? applicationStatusToFe(jobStatus)
            : 'complete';
      return {
        id: f.id,
        name: f.originalName,
        type: f.fileType,
        status,
        excluded: f.excludedAt != null,
      };
    });

    const reconView: MonthReconView[] = recons.map((r) => {
      const inputs = (r.inputs ?? {}) as Record<string, unknown>;
      const computedClosing = toNumber(r.computedClosing);
      const statedClosing = toNumber(r.statedClosing);
      const month = r.periodStart
        ? MONTH_NAMES[r.periodStart.getUTCMonth()]
        : '';
      // YYYY-MM key so the FE groups statements by calendar month (same month+year -> one group).
      // Empty period -> fall back to the statementId so undated rows never collapse into one group.
      const monthKey = r.periodStart
        ? `${r.periodStart.getUTCFullYear()}-${String(r.periodStart.getUTCMonth() + 1).padStart(2, '0')}`
        : `unknown-${r.statementId}`;
      return {
        month,
        monthKey,
        sourceFile: r.sourceFile ?? null,
        opening: toNumber(inputs.opening),
        credits: toNumber(inputs.credits),
        debits: toNumber(inputs.debits),
        computedClosing,
        statedClosing,
        variance: computedClosing - statedClosing,
        passed: Boolean(r.passed),
      };
    });

    // The single fraud flag = the highest-severity open statistical warning/error
    // (error outranks warning). The list is newest-first; prefer an error if present.
    const errorFlag = flags.find((f) => f.severity === 'error');
    const chosen = errorFlag ?? flags[0] ?? null;
    const fraudFlag = chosen
      ? {
          name: chosen.checkName,
          severity: chosen.severity as 'warning' | 'error',
          reason: chosen.detail,
        }
      : null;

    return { dealId: id, files: filesView, recon: reconView, fraudFlag };
  }

  /**
   * Org-scoped read of the full EDITABLE merchant record (the Merchant Profile editing feature);
   * null deal -> 403 (D-19). Records a 'view' audit row. Assembles the scalar Deal columns + the
   * record_details JSON (owners + business extras) into the DealRecordView. The sensitive owner
   * fields (ssn / dob / home address) are surfaced as EMPTY — never read from the DB (Phase 11).
   */
  async getRecord(user: AuthPrincipal, id: string): Promise<DealRecordView> {
    const deal = (await this.deals.findOwnedDeal({ id, orgId: user.orgId })) as DealRecordRow | null;
    if (!deal) notFoundOrForbidden();
    await this.audit.record({
      actorId: user.userId,
      action: 'view',
      targetType: 'deal',
      targetId: id,
      orgId: user.orgId,
    });
    return this.toRecordView(deal!);
  }

  /**
   * Org-scoped PARTIAL update of the editable merchant record (PATCH /deals/:id); null deal -> 403
   * (D-19). Updates only the caller-provided scalar columns, and MERGES the provided business
   * extras / owners into record_details (a partial save never wipes untouched keys; `owners`, when
   * provided, is a full replace-set). Records an 'update' audit row, then returns the fresh record.
   *
   * SENSITIVE-PII INVARIANT: an owner's ssn / dob / home address are stripped by the DTO whitelist
   * AND re-stripped here (only the five persisted owner fields are written), so a sensitive value
   * can never reach record_details regardless of what the client sends.
   */
  async updateRecord(user: AuthPrincipal, id: string, dto: UpdateDealDto): Promise<DealRecordView> {
    const deal = (await this.deals.findOwnedDeal({ id, orgId: user.orgId })) as DealRecordRow | null;
    if (!deal) notFoundOrForbidden();

    // Scalar column updates — only the keys the caller actually sent.
    const columns = definedOnly({
      legalName: dto.legalName,
      dba: dto.dba,
      ein: dto.ein,
      naics: dto.naics,
      state: dto.state,
      timeInBusinessMonths: dto.timeInBusinessMonths,
      entityType: dto.entityType,
    });

    // Merge record_details: business extras merge key-by-key; owners (when provided) fully replace.
    const existing = (deal!.recordDetails ?? {}) as RecordDetails;
    const recordDetails: RecordDetails = { ...existing };
    if (dto.business) {
      recordDetails.business = { ...(existing.business ?? {}), ...definedOnly(dto.business) };
    }
    if (dto.owners !== undefined) {
      // Re-strip to ONLY the five persisted owner fields (defense-in-depth over the DTO whitelist).
      recordDetails.owners = dto.owners.map((o) => ({
        firstName: o.firstName ?? '',
        lastName: o.lastName ?? '',
        email: o.email ?? '',
        phone: o.phone ?? '',
        ownershipPct: typeof o.ownershipPct === 'number' ? o.ownershipPct : null,
      }));
    }

    const data: Record<string, unknown> = { ...columns };
    // Only write the JSON column when the record portion actually changed.
    if (dto.business || dto.owners !== undefined) data.recordDetails = recordDetails;

    await this.deals.updateDeal({ id, orgId: user.orgId }, data);
    await this.audit.record({
      actorId: user.userId,
      action: 'update',
      targetType: 'deal',
      targetId: id,
      orgId: user.orgId,
    });

    // Re-read the fresh row for the response (no extra 'view' audit row — this was an update).
    const fresh = (await this.deals.findOwnedDeal({ id, orgId: user.orgId })) as DealRecordRow;
    return this.toRecordView(fresh);
  }

  /** Pure mapper: a Deal row (+ its record_details JSON) -> the DealRecordView. */
  private toRecordView(deal: DealRecordRow): DealRecordView {
    const rd = (deal.recordDetails ?? {}) as RecordDetails;
    const biz = rd.business ?? {};
    // Owners: a SAVED value always wins (including an explicit empty array — owners removed + saved).
    // Only when record_details has NO owners key yet (a deal that predates this feature, or one never
    // saved here) do we back-fill the primary owner captured at intake, so the card is not blank.
    const owners: OwnerRecordView[] =
      rd.owners === undefined
        ? ownerFromMerchantInfo(deal.merchantInfo)
        : rd.owners.map((o) => ({
            firstName: o.firstName ?? '',
            lastName: o.lastName ?? '',
            email: o.email ?? '',
            phone: o.phone ?? '',
            ownershipPct: typeof o.ownershipPct === 'number' ? o.ownershipPct : null,
            // Sensitive — always empty from the DB; the application-parser fills these at retrieval.
            ssn: '',
            dateOfBirth: '',
            homeAddress: '',
          }));
    return {
      dealId: deal.id,
      business: {
        legalName: deal.legalName,
        dba: deal.dba ?? '',
        ein: deal.ein ?? '',
        naics: deal.naics ?? '',
        industryName: biz.industryName ?? '',
        entityType: deal.entityType ?? '',
        state: deal.state ?? '',
        timeInBusinessMonths: deal.timeInBusinessMonths ?? null,
        businessStartDate: biz.businessStartDate ?? '',
        businessAddress: biz.businessAddress ?? '',
        secondaryAddress: biz.secondaryAddress ?? '',
        city: biz.city ?? '',
        zip: biz.zip ?? '',
        requestedAmount: biz.requestedAmount ?? '',
        useOfFunds: biz.useOfFunds ?? '',
      },
      owners,
      // Read from the DB -> the sensitive three are always empty (never stored). Mark them unavailable
      // so the FE renders the re-upload note. They are populated only in the parse-at-upload response.
      sensitiveOwnerData: { available: false, note: SENSITIVE_UNAVAILABLE_NOTE },
    };
  }

  /**
   * Org-scoped three-gate pre-send state (FE SendGates shape); null deal -> 403
   * (D-19). The three independent gates:
   *   - consent: a signed merchant-authorization artifact is recorded on the deal.
   *   - duplicateGuard: no PRIOR org deal duplicates this deal's EIN/name (reuse the
   *     duplicate-detection service; no duplicate -> passed).
   *   - discrepancyResolution: every discrepancy (any kind) is resolved (openCount 0).
   * The FE disable is advisory; the authoritative gate is re-checked server-side at
   * send time (ReviewService.send). With no data this returns a valid passing shape.
   */
  async sendGates(user: AuthPrincipal, id: string): Promise<SendGatesView> {
    const deal = (await this.deals.findOwnedDeal({ id, orgId: user.orgId })) as
      | {
          id: string;
          legalName: string;
          dba: string | null;
          ein: string | null;
          consentArtifactId: string | null;
        }
      | null;
    if (!deal) notFoundOrForbidden();

    const consentPassed = deal.consentArtifactId != null;

    // Duplicate guard: any PRIOR org deal that duplicates this deal's EIN/name
    // (excludes the deal itself). A hit means the merchant may already be in flight.
    const duplicates = await this.duplicates.findDuplicates({
      orgId: user.orgId,
      ein: deal.ein,
      legalName: deal.legalName,
      dba: deal.dba,
      excludeDealId: deal.id,
    });
    const duplicatePassed = duplicates.length === 0;

    const openCount = await this.deals.countOpenDiscrepancies({
      dealId: id,
      orgId: user.orgId,
    });

    return {
      dealId: id,
      consent: {
        passed: consentPassed,
        label: consentPassed
          ? 'Signed merchant authorization received.'
          : 'A signed merchant authorization is required before sending.',
      },
      duplicateGuard: {
        passed: duplicatePassed,
        label: duplicatePassed
          ? 'No duplicate submission within any lender resubmission window.'
          : 'A possible duplicate of a prior submission was detected. Review before sending.',
      },
      discrepancyResolution: {
        passed: openCount === 0,
        label:
          openCount === 0
            ? 'Every discrepancy has been resolved.'
            : 'Resolve every open discrepancy before sending.',
        openCount,
      },
    };
  }

  /**
   * Store the uploaded files for a deal, tag each by fileType, and enqueue a
   * parse_job per STATEMENT (the row IS the queue — D-07). When fileType is
   * 'consent', the most-recently-stored consent file is recorded on the deal as
   * its consentArtifactId — the precondition the consent hard-gate checks
   * (T-10-27). The deal must belong to the caller's org (D-19) — a cross-tenant
   * dealId resolves to null -> 403 before any file is recorded.
   */
  async uploadFiles(
    user: AuthPrincipal,
    dealId: string,
    fileType: DealFileType,
    files: UploadedDealFile[],
  ) {
    // Ownership check FIRST (orgId in the WHERE, D-19) — a cross-tenant deal id
    // 403s before any DealFile row is written.
    const deal = await this.deals.findOwnedDeal({ id: dealId, orgId: user.orgId });
    if (!deal) notFoundOrForbidden();

    const storedFiles: Array<{ id: string; fileType: string; originalName: string }> = [];
    const parseJobs: Array<{ jobId: string; status: string }> = [];
    // Application parse results, surfaced to the FE for in-session use (the sensitive three are
    // returned TRANSIENTLY here and never persisted — session-bound PII, product decision 2026-06-27).
    const applications: ApplicationUploadResult[] = [];
    // record_details + scalar columns merged across any application parse(s) in this batch. The
    // parsed application OVERRIDES existing values (the signed application is authoritative); only
    // the sensitive three are withheld (returned transiently, never persisted — session-bound PII).
    let mergedRecord = (deal!.recordDetails ?? {}) as RecordDetails;
    let scalarUpdates: Record<string, unknown> = {};
    let recordChanged = false;

    for (const f of files) {
      const row = (await this.deals.createFile({
        orgId: user.orgId,
        dealId,
        fileType,
        path: f.path,
        originalName: f.originalName,
      })) as { id: string; fileType: string; originalName: string };
      storedFiles.push({
        id: row.id,
        fileType: row.fileType,
        originalName: row.originalName,
      });

      // A statement enqueues exactly one parse_job (status queued, no broker).
      if (fileType === 'statement') {
        const job = await this.parseJobs.enqueue({
          orgId: user.orgId,
          dealId,
          dealFileId: row.id,
          filePath: f.path,
        });
        parseJobs.push(job);
      }

      // A consent artifact is recorded on the deal — the consent-gate precondition.
      if (fileType === 'consent') {
        await this.deals.setConsentArtifact({ id: dealId, orgId: user.orgId }, row.id);
      }

      // An application is parsed SYNCHRONOUSLY (not queued): the non-sensitive fields are persisted
      // (OVERRIDING existing — the signed application is authoritative) into the scalar columns +
      // record_details, and the sensitive three are returned transiently for the upload session. A
      // parse failure does NOT fail the upload — it surfaces as needsAttention.
      if (fileType === 'application') {
        const parsed = await this.applicationParser.parse(f.path);
        const ok = parsed.ok && Boolean(parsed.recordDetails);
        if (ok) {
          mergedRecord = this.mergeApplicationRecordDetails(mergedRecord, parsed.recordDetails!);
          if (parsed.scalars) scalarUpdates = { ...scalarUpdates, ...definedOnly(parsed.scalars) };
          recordChanged = true;
          applications.push({
            fileId: row.id,
            ok: true,
            variantId: parsed.variantId,
            sensitiveOwners: parsed.sensitiveOwners ?? [],
            autofill: parsed.autofill,
          });
        } else {
          applications.push({
            fileId: row.id,
            ok: false,
            needsAttention: true,
            error: parsed.error,
          });
        }
        // Persist the parse OUTCOME as a terminal parse_job (never 'queued' — the worker never claims
        // it) so a later deal snapshot reflects a FAILED application parse as a "needs review" file
        // status instead of "complete". The file itself is always stored regardless of parse outcome.
        await this.parseJobs.recordApplicationOutcome({
          orgId: user.orgId,
          dealId,
          dealFileId: row.id,
          ok,
          variantId: parsed.variantId,
        });
      }
    }

    // Persist the parsed application data once (scalar identity columns + record_details), overriding
    // existing values. Only when an application actually parsed; the sensitive three are never here.
    if (recordChanged) {
      await this.deals.updateDeal(
        { id: dealId, orgId: user.orgId },
        { ...scalarUpdates, recordDetails: mergedRecord },
      );
    }

    await this.audit.record({
      actorId: user.userId,
      action: 'upload',
      targetType: 'deal',
      targetId: dealId,
      orgId: user.orgId,
    });

    return { dealId, fileType, files: storedFiles, parseJobs, applications };
  }

  /**
   * Merge an application parse's NON-sensitive record_details into the deal's existing record_details,
   * with the PARSED application OVERRIDING existing values (the signed application is authoritative).
   *   - business extras: the PARSED value wins over an existing key (a field the application does not
   *     provide is absent from parsed.business, so it leaves the existing value untouched — override,
   *     not wipe).
   *   - owners: REPLACED by the application's owners (the signed application is the owner-of-record).
   * The three sensitive owner fields are NOT part of ParsedRecordDetails, so none can reach the DB.
   */
  private mergeApplicationRecordDetails(
    existing: RecordDetails,
    parsed: ParsedRecordDetails,
  ): RecordDetails {
    const merged: RecordDetails = { ...existing };
    if (parsed.business) {
      merged.business = {
        ...(existing.business ?? {}),
        ...(parsed.business as RecordDetails['business']),
      };
    }
    merged.owners = parsed.owners.map((o) => ({
      firstName: o.firstName,
      lastName: o.lastName,
      email: o.email,
      phone: o.phone,
      ownershipPct: typeof o.ownershipPct === 'number' ? o.ownershipPct : null,
    }));
    return merged;
  }

  /**
   * Soft-EXCLUDE a deal file (the file-removal feature). Sets excludedAt so the file is hidden from
   * the active document list and its parsed output stops counting toward every deal aggregate (the
   * scrub metrics + the per-month recon). REVERSIBLE — the row + its parsed data stay in the DB. A
   * cross-tenant deal/file id -> 403 (notFoundOrForbidden); the action is append-only audited.
   */
  async excludeFile(user: AuthPrincipal, dealId: string, fileId: string) {
    const deal = await this.deals.findOwnedDeal({ id: dealId, orgId: user.orgId });
    if (!deal) notFoundOrForbidden();
    const file = await this.deals.findOwnedFile({ fileId, dealId, orgId: user.orgId });
    if (!file) notFoundOrForbidden();
    await this.deals.setFileExcluded({ fileId, dealId, orgId: user.orgId }, new Date());
    await this.audit.record({
      actorId: user.userId,
      action: 'exclude_file',
      targetType: 'deal_file',
      targetId: fileId,
      orgId: user.orgId,
    });
    return { id: fileId, excluded: true };
  }

  /** RECOVER a soft-excluded deal file (clears excludedAt). Org-scoped + audited (file-removal). */
  async recoverFile(user: AuthPrincipal, dealId: string, fileId: string) {
    const deal = await this.deals.findOwnedDeal({ id: dealId, orgId: user.orgId });
    if (!deal) notFoundOrForbidden();
    const file = await this.deals.findOwnedFile({ fileId, dealId, orgId: user.orgId });
    if (!file) notFoundOrForbidden();
    await this.deals.setFileExcluded({ fileId, dealId, orgId: user.orgId }, null);
    await this.audit.record({
      actorId: user.userId,
      action: 'recover_file',
      targetType: 'deal_file',
      targetId: fileId,
      orgId: user.orgId,
    });
    return { id: fileId, excluded: false };
  }

  /**
   * HARD-DELETE a deal file and ALL its parsed data (the file-removal feature's permanent path).
   * NOT reversible. Clears the deal's consent artifact first if this file was it, then cascades the
   * file's statements/transactions/recon/scrub/parse-jobs (deleteFileCascade), then removes the
   * stored PDF from disk. Org-scoped + audited.
   */
  async deleteFile(user: AuthPrincipal, dealId: string, fileId: string) {
    const deal = await this.deals.findOwnedDeal({ id: dealId, orgId: user.orgId });
    if (!deal) notFoundOrForbidden();
    const file = await this.deals.findOwnedFile({ fileId, dealId, orgId: user.orgId });
    if (!file) notFoundOrForbidden();
    await this.deals.clearConsentArtifactIfMatches({ dealId, orgId: user.orgId, fileId });
    await this.deals.deleteFileCascade({ fileId, dealId, orgId: user.orgId });
    // The stored PDF goes too: a permanent delete must not leave the statement (and the PII in
    // it) on disk. Only a path inside the uploads root is ever removed.
    await removeStoredFile(file!.path);
    await this.audit.record({
      actorId: user.userId,
      action: 'delete_file',
      targetType: 'deal_file',
      targetId: fileId,
      orgId: user.orgId,
    });
    return { id: fileId, deleted: true };
  }

  /**
   * The CONSENT HARD-GATE (T-10-27, req 4). Throws ForbiddenException (403) when a
   * deal has NO signed merchant-authorization artifact (consentArtifactId is
   * null). This is a STRUCTURAL server-side control — a UI-only block is
   * bypassable, so every send action calls this at the API.
   *
   * PUBLIC + REUSABLE (10-13): the 10-13 send path (ReviewService.send) re-checks
   * this same gate server-side before it assembles a package or writes a SendRecord,
   * so the consent control is enforced at the actual send action (T-10-56), not just
   * the 10-06 scaffold. A static signature lets it be called over a plain deal row
   * without re-fetching.
   */
  static assertConsent(deal: { consentArtifactId: string | null }): void {
    if (!deal.consentArtifactId) {
      throw new ForbiddenException(
        'This deal has no signed merchant-authorization artifact. Sending is blocked until consent is recorded.',
      );
    }
  }
}
