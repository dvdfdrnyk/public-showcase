import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DealsRepository } from '../deals/deals.repository';
import { DealsService } from '../deals/deals.service';
import { ParseJobsService } from '../parse-jobs/parse-jobs.service';
import { LendersRepository } from '../lenders/lenders.repository';
import { LenderCriteriaService } from '../lenders/lender-criteria.service';
import { MatchingService } from '../matching/matching.service';
import { TrackingService } from '../tracking/tracking.service';
import { ReviewService } from '../review/review.service';
import { DiscrepanciesService } from '../discrepancies/discrepancies.service';
import { AuditService } from '../audit/audit.service';
import { SUS_UPLOAD_ROOT, removeStoredFile } from '../deals/upload.config';
import type { AuthPrincipal } from '../auth/current-user.decorator';
import type { LenderCriteria } from '../matching/types';
import {
  MAX_SIMULATED_OFFERS,
  SIMULATED_OFFER_FLOOR,
  simulatedOfferTerms,
} from './simulated-offers';

/**
 * DemoService — the re-runnable "rich book" populator (Workstream B).
 *
 * It builds a realistic MCA-broker underwriting book for the CALLER's org by driving
 * the REAL pipeline + the REAL services (no hand-crafted statement/recon/scrub rows —
 * the product's hard "no hardcoded data" requirement):
 *
 *   - statements are PARSED by the running Python worker (we copy a bundled born-digital
 *     PDF into the same per-org/per-deal storage convention DealsService.uploadFiles uses,
 *     create the deal_file with that path, then enqueue a parse_job — the row IS the queue);
 *   - matches/offers/sends go through MatchingService / TrackingService / ReviewService so
 *     the persisted rows are authentic.
 *
 * Direct Prisma writes are confined to CONFIG (lenders/criteria) and the FINAL deal.status,
 * plus the two seeded "open issue" discrepancies (NeedsReview / Flagged) — exactly the
 * carve-outs the workstream allows.
 *
 * DEMO TAGGING + IDEMPOTENCY: every demo deal carries `merchantInfo.demo === true`. clear()
 * deletes ONLY demo-tagged deals + their children (so the dev-seed deal `*_0001`, tagged
 * `synthetic`, survives) and ALL lenders/criteria in the caller's org (the seed creates none,
 * and lenders are org-config — reset returns the book to EMPTY). populate() clears first.
 */

/** A lender spec: a name + status + the structured criteria the questionnaire stores. */
interface LenderSpec {
  name: string;
  status: 'active' | 'paused';
  criteria: LenderCriteria;
}

/** A deal spec: intake + which bundled statements to attach + its target terminal status. */
export interface DealSpec {
  key: string;
  legalName: string;
  dba: string;
  ein: string;
  naics: string;
  state: string;
  timeInBusinessMonths: number;
  entityType: string;
  industry: string;
  assignedRep: string;
  statedMonthlyRevenue: number;
  ficoIfProvided: number;
  statements: string[];
  targetStatus:
    | 'Processing'
    | 'NeedsReview'
    | 'Matched'
    | 'Sent'
    | 'Funded'
    | 'Declined'
    | 'Flagged';
  /**
   * DEMO-ONLY §9 cross-reference tuning (the identity-mismatch hero deal). `application` supplies
   * the intake identity fields the §9 checks compare against (merged into merchantInfo).
   * `statementIdentity` is written onto the PARSED statement rows after parse (one entry per
   * statement, periodStart order) so the statement-identity checks fire PER STATEMENT with DISTINCT
   * values — showcasing the grouped Discrepancy Review (occurrence counts + Approve/Disqualify all
   * + the occurrences expander). Omitted for every deal but the hero.
   */
  crossReferenceDemo?: {
    application: {
      businessAddress?: string;
      bankAccount?: string;
      applicationDate?: string;
      requiredCoverageMonths?: number;
      freshnessWindowDays?: number;
    };
    statementIdentity: Array<{
      holderName?: string;
      holderAddress?: string;
      ein?: string;
      account?: string;
    }>;
  };
}

const STMT = (n: number) => `stmt_0${n}.borndigital.pdf`;

/**
 * The bundled born-digital statement assets (no PII). The worker reads the file at the
 * path we record on the deal_file, so we copy these into the upload root per deal.
 */
const ASSET_DIR = join(__dirname, '..', '..', 'demo-assets');

/**
 * The 7 lenders. Criteria are varied so the SAME deal qualifies for some + fails others.
 *
 * NOTE on the floors: the matching engine scores on the WORKER-PARSED scrub figures (true
 * monthly revenue + average daily balance from the MerchantProfile), NOT the stated intake
 * revenue. The bundled born-digital test statements parse to a true_revenue of roughly
 * $6k–$17k/mo and an ADB of roughly $29k–$75k, so the revenue/ADB floors below are calibrated
 * to THOSE real parsed values (a $50k floor would knock out every test deal). The categorical
 * rules (restricted states/industries, time-in-business, FICO floor) key off the deal INTAKE
 * fields and are the primary, deterministic drivers of the qualified/disqualified mix.
 */
const LENDERS: LenderSpec[] = [
  {
    // Lenient generalist — clears every parsed deal on the floors; the broad-appetite baseline.
    name: 'Fallowmere Capital Partners',
    status: 'active',
    criteria: {
      minMonthlyRevenue: 5_000,
      minTimeInBusinessMonths: 6,
      ficoFloor: 0,
      restrictedIndustries: [],
      restrictedStates: [],
      maxExistingPositions: 4,
      positionAppetite: 3,
      maxNegativeDays: 10,
      nsfTolerance: 6,
      advanceSizeMin: 10_000,
      advanceSizeMax: 250_000,
      minAverageDailyBalance: 10_000,
      advanceMultiple: 1.0,
      requiredPackageContents: [
        'Signed application',
        '3 months bank statements',
        'Government-issued photo ID',
        'Voided check',
      ],
    },
  },
  {
    // Mid-tier — a revenue + ADB + FICO + TIB floor that the thinner-file merchants miss.
    name: 'Basalt Cove Funding',
    status: 'active',
    criteria: {
      minMonthlyRevenue: 10_000,
      minTimeInBusinessMonths: 12,
      ficoFloor: 600,
      restrictedIndustries: [],
      restrictedStates: [],
      maxExistingPositions: 3,
      positionAppetite: 2,
      maxNegativeDays: 6,
      nsfTolerance: 3,
      advanceSizeMin: 25_000,
      advanceSizeMax: 300_000,
      minAverageDailyBalance: 20_000,
      advanceMultiple: 1.15,
      requiredPackageContents: [
        'Signed application',
        'Voided check or bank letter',
        'Proof of ownership',
      ],
    },
  },
  {
    // Premium / high-ADB — only the strongest balance sheets clear it.
    name: 'Beacon Mercantile Group',
    status: 'active',
    criteria: {
      minMonthlyRevenue: 15_000,
      minTimeInBusinessMonths: 24,
      ficoFloor: 650,
      restrictedIndustries: [],
      restrictedStates: [],
      maxExistingPositions: 2,
      positionAppetite: 1,
      maxNegativeDays: 3,
      nsfTolerance: 1,
      advanceSizeMin: 50_000,
      advanceSizeMax: 500_000,
      minAverageDailyBalance: 50_000,
      advanceMultiple: 1.25,
      requiredPackageContents: [
        'Signed funder agreement',
        '3 months bank statements',
        'Month-to-date transactions',
        'Recorded funding call',
      ],
    },
  },
  {
    // Industry + state restricted (food service / CA). Intentionally PAUSED to vary the
    // /lenders surface (a paused lender is skipped by matching but shows in the list).
    name: 'Hazelrow Working Capital',
    status: 'paused',
    criteria: {
      minMonthlyRevenue: 8_000,
      minTimeInBusinessMonths: 12,
      ficoFloor: 580,
      restrictedIndustries: ['722'],
      restrictedStates: ['CA'],
      maxExistingPositions: 3,
      positionAppetite: 2,
      maxNegativeDays: 5,
      nsfTolerance: 2,
      advanceSizeMin: 20_000,
      advanceSizeMax: 200_000,
      minAverageDailyBalance: 20_000,
      advanceMultiple: 1.1,
      requiredPackageContents: [
        'Signed application',
        'Voided check',
        'Driver license',
      ],
    },
  },
  {
    // State restricted (NY / NJ) — knocks out the NY merchants on the geography rule.
    name: 'Gannet Point Advance',
    status: 'active',
    criteria: {
      minMonthlyRevenue: 5_000,
      minTimeInBusinessMonths: 6,
      ficoFloor: 0,
      restrictedIndustries: [],
      restrictedStates: ['NY', 'NJ'],
      maxExistingPositions: 4,
      positionAppetite: 3,
      maxNegativeDays: 8,
      nsfTolerance: 5,
      advanceSizeMin: 10_000,
      advanceSizeMax: 180_000,
      minAverageDailyBalance: 10_000,
      advanceMultiple: 1.05,
      requiredPackageContents: [
        'Signed application',
        '3 months bank statements',
        'Bank login verification',
      ],
    },
  },
  {
    // FICO + position strict — knocks out thin-file / low-FICO merchants on the credit rule.
    name: 'Larkmoor Capital Funding',
    status: 'active',
    criteria: {
      minMonthlyRevenue: 6_000,
      minTimeInBusinessMonths: 18,
      ficoFloor: 700,
      restrictedIndustries: [],
      restrictedStates: [],
      maxExistingPositions: 1,
      positionAppetite: 1,
      maxNegativeDays: 4,
      nsfTolerance: 2,
      advanceSizeMin: 30_000,
      advanceSizeMax: 350_000,
      minAverageDailyBalance: 25_000,
      advanceMultiple: 1.2,
      requiredPackageContents: [
        'Signed application',
        'Government-issued photo ID',
        'Proof of ownership',
        'Voided check',
        'Most recent tax return',
      ],
    },
  },
  {
    // Industry restricted (food service / NAICS 722) with NO state limit + low revenue/ADB/FICO
    // floors, so it knocks the restaurant hero deal on INDUSTRY ALONE — a clean, single-axis
    // restricted-industry denial for the demo (nothing else masks the reason). Active (Hazelrow,
    // the other 722-restricted lender, stays PAUSED so the /lenders list still shows a paused example).
    name: 'Cedar Meadow Capital',
    status: 'active',
    criteria: {
      minMonthlyRevenue: 5_000,
      minTimeInBusinessMonths: 6,
      ficoFloor: 0,
      restrictedIndustries: ['722'],
      restrictedStates: [],
      maxExistingPositions: 4,
      positionAppetite: 3,
      maxNegativeDays: 10,
      nsfTolerance: 6,
      advanceSizeMin: 10_000,
      advanceSizeMax: 250_000,
      minAverageDailyBalance: 10_000,
      advanceMultiple: 1.0,
      requiredPackageContents: [
        'Signed application',
        '3 months bank statements',
        'Voided check',
      ],
    },
  },
];

/** The 7 deals — one per status, with intake chosen to interact with the criteria above. */
export const DEALS: DealSpec[] = [
  {
    // The §9 DISCREPANCY-REVIEW hero. Three statements whose account-holder names and bank-account
    // numbers each disagree with the application (and none matches the others), plus a stale
    // application date — so the Review & send Discrepancy review shows a MIX: two grouped findings
    // with three occurrences each ("bank account: 3 open of 3", "holder name: 3 open of 3", each
    // Approve/Disqualify-all + expandable to the distinct occurrences) alongside a single deal-level
    // finding ("application freshness: 1 open of 1"). The EIN + business address DO match across all
    // three statements (no row), keeping the review focused. See crossReferenceDemo below.
    key: 'matched',
    legalName: 'Northgate Provisions LLC',
    dba: 'Northgate Cafe',
    ein: '47-2210114',
    naics: '722511',
    state: 'NY',
    timeInBusinessMonths: 30,
    entityType: 'LLC',
    industry: 'Full-service restaurants',
    assignedRep: 'A. Mercer',
    statedMonthlyRevenue: 88_400,
    ficoIfProvided: 690,
    statements: [STMT(1), STMT(2), STMT(3)],
    targetStatus: 'Matched',
    crossReferenceDemo: {
      application: {
        businessAddress: '820 Northgate Blvd, Long Island City, NY 11101',
        bankAccount: '000047821133',
        // Dated well outside the 90-day freshness window (a deal-level, single-occurrence finding).
        applicationDate: '2025-01-15T00:00:00Z',
        // Coverage requirement the three statements meet, so period_coverage stays silent.
        requiredCoverageMonths: 1,
      },
      // Three DISTINCT holder names (all clearly unlike the application legal name) + three DISTINCT
      // account numbers (none the application voided-check account) -> two 3-of-3 grouped findings.
      // Address + EIN match the application on every statement -> those checks stay silent.
      statementIdentity: [
        {
          holderName: 'Northgate Trading Co',
          holderAddress: '820 Northgate Blvd, Long Island City, NY 11101',
          ein: '47-2210114',
          account: '000047821001',
        },
        {
          holderName: 'Provisions Depot LLC',
          holderAddress: '820 Northgate Blvd, Long Island City, NY 11101',
          ein: '47-2210114',
          account: '000047821002',
        },
        {
          holderName: 'Gate City Foods Inc',
          holderAddress: '820 Northgate Blvd, Long Island City, NY 11101',
          ein: '47-2210114',
          account: '000047821003',
        },
      ],
    },
  },
  {
    key: 'sent',
    legalName: 'Brightwater Logistics Inc',
    dba: 'Brightwater Freight',
    ein: '83-1559042',
    naics: '484121',
    state: 'TX',
    timeInBusinessMonths: 48,
    entityType: 'Corp',
    industry: 'Freight trucking',
    assignedRep: 'J. Calloway',
    statedMonthlyRevenue: 142_300,
    ficoIfProvided: 720,
    statements: [STMT(1), STMT(2), STMT(3)],
    targetStatus: 'Sent',
  },
  {
    key: 'funded',
    legalName: 'Summit Dental Partners PC',
    dba: 'Summit Dental',
    ein: '26-3398871',
    naics: '621210',
    state: 'FL',
    timeInBusinessMonths: 60,
    entityType: 'Corp',
    industry: 'Dental offices',
    assignedRep: 'A. Mercer',
    statedMonthlyRevenue: 211_400,
    ficoIfProvided: 740,
    statements: [STMT(2), STMT(4)],
    targetStatus: 'Funded',
  },
  {
    key: 'declined',
    legalName: 'Ironclad Auto Group LLC',
    dba: 'Ironclad Auto',
    ein: '91-2047733',
    naics: '811111',
    state: 'OH',
    timeInBusinessMonths: 18,
    entityType: 'LLC',
    industry: 'Automotive repair',
    assignedRep: 'J. Calloway',
    statedMonthlyRevenue: 54_200,
    ficoIfProvided: 640,
    statements: [STMT(3)],
    targetStatus: 'Declined',
  },
  {
    key: 'processing',
    legalName: 'Harborview Hardware LLC',
    dba: 'Harborview Hardware',
    ein: '88-1120945',
    naics: '444140',
    state: 'WA',
    timeInBusinessMonths: 14,
    entityType: 'LLC',
    industry: 'Hardware retail',
    assignedRep: 'A. Mercer',
    statedMonthlyRevenue: 69_500,
    ficoIfProvided: 0,
    statements: [STMT(5)],
    targetStatus: 'Processing',
  },
  {
    key: 'needsreview',
    legalName: 'Lakeside Wellness Spa LLC',
    dba: 'Lakeside Wellness',
    ein: '45-6628190',
    naics: '812199',
    state: 'CA',
    timeInBusinessMonths: 26,
    entityType: 'LLC',
    industry: 'Personal care services',
    assignedRep: 'J. Calloway',
    statedMonthlyRevenue: 76_800,
    ficoIfProvided: 660,
    statements: [STMT(1), STMT(4)],
    targetStatus: 'NeedsReview',
  },
  {
    key: 'flagged',
    legalName: 'Copperline Cafe LLC',
    dba: 'Copperline Coffee',
    ein: '32-7741588',
    naics: '722515',
    state: 'NY',
    timeInBusinessMonths: 22,
    entityType: 'LLC',
    industry: 'Coffee shops',
    assignedRep: 'A. Mercer',
    statedMonthlyRevenue: 47_300,
    ficoIfProvided: 610,
    statements: [STMT(2), STMT(5)],
    targetStatus: 'Flagged',
  },

  // The three sample merchants in backend/tools/demo-statements (Summit Ridge Cafe, Harbor Point
  // Auto Care, Crosstown Logistics) are deliberately NOT in the book: the demo creates them through
  // New deal with those files, and a populated deal for the same merchant would (rightly) trip the
  // duplicate guard and block every send. test/demo-book.spec.ts holds this.
];

/** The poll budget for the worker to reach a terminal parse status (robustness, req 3). */
const PARSE_POLL_TIMEOUT_MS = 90_000;
const PARSE_POLL_INTERVAL_MS = 1_500;
const TERMINAL_PARSE_STATES = new Set(['complete', 'needs_attention', 'failed']);

export interface DemoCounts {
  deals: number;
  lenders: number;
  criteriaVersions: number;
  statements: number;
  parseJobs: number;
  matchRuns: number;
  offers: number;
  sendRecords: number;
  discrepancies: number;
}

export interface PopulateSummary extends DemoCounts {
  status: 'populated';
  byStatus: Record<string, number>;
  parseWait: { jobs: number; terminal: number; timedOut: number; elapsedMs: number };
}

@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly deals: DealsRepository,
    private readonly dealsService: DealsService,
    private readonly parseJobs: ParseJobsService,
    private readonly lenders: LendersRepository,
    private readonly criteria: LenderCriteriaService,
    private readonly matching: MatchingService,
    private readonly tracking: TrackingService,
    private readonly review: ReviewService,
    private readonly discrepancies: DiscrepanciesService,
    private readonly audit: AuditService,
  ) {}

  // ── public surface ──────────────────────────────────────────────────────────

  /**
   * Build the rich book for the caller's org. Idempotent: clears the org's existing
   * DEMO data first, then rebuilds. Returns a summary of what was created (with the
   * parse-wait behavior surfaced so a slow worker is visible, never a hung request).
   */
  async populate(user: AuthPrincipal): Promise<PopulateSummary> {
    const t0 = Date.now();
    await this.clear(user);

    // 1) Lenders + a v1 criteria version each (config — direct services, not the worker).
    const lenderIdByName = new Map<string, string>();
    for (const spec of LENDERS) {
      const lender = (await this.lenders.createLender(
        { orgId: user.orgId },
        { name: spec.name, status: spec.status },
      )) as { id: string };
      lenderIdByName.set(spec.name, lender.id);
      await this.criteria.saveCriteria({
        orgId: user.orgId,
        lenderId: lender.id,
        criteria: spec.criteria as never,
      });
    }

    // 2) Deals — create, attach statements (REAL parse pipeline), collect parse jobs.
    const dealIdByKey = new Map<string, string>();
    const allJobIds: string[] = [];
    for (const spec of DEALS) {
      const dealId = await this.createDemoDeal(user, spec);
      dealIdByKey.set(spec.key, dealId);
      // A deal with no statements attaches nothing (and enqueues no parse jobs).
      if (spec.statements.length) {
        const jobIds = await this.attachStatements(user, dealId, spec.statements);
        allJobIds.push(...jobIds);
      }
    }

    // 3) Wait for the worker to parse everything (bounded — never hang).
    const parseWait = await this.waitForParseJobs(user, allJobIds);

    // 3.5) DEMO §9 tuning: overwrite the hero deal's parsed statement identity with DISTINCT
    //      values so the cross-reference (fired by the match run below) emits one discrepancy PER
    //      STATEMENT — the grouped Discrepancy Review showcase. Applied after parse (rows exist)
    //      and before driveDeal (the match run reads them).
    for (const spec of DEALS) {
      if (spec.crossReferenceDemo) {
        await this.applyStatementIdentity(
          user,
          dealIdByKey.get(spec.key)!,
          spec.crossReferenceDemo.statementIdentity,
        );
      }
    }

    // 4) Drive each deal as far as its target status (matches/offers/sends/issues).
    for (const spec of DEALS) {
      const dealId = dealIdByKey.get(spec.key)!;
      await this.driveDeal(user, dealId, spec, lenderIdByName);
    }

    await this.audit.record({
      actorId: user.userId,
      action: 'demo-populate',
      targetType: 'org',
      targetId: user.orgId,
      orgId: user.orgId,
    });

    const counts = await this.counts(user);
    const byStatus = await this.statusBreakdown(user);
    return {
      status: 'populated',
      ...counts,
      byStatus,
      parseWait: { ...parseWait, elapsedMs: Date.now() - t0 },
    };
  }

  /** Delete ALL of the caller-org's demo data, returning the org to the EMPTY state. */
  async reset(user: AuthPrincipal): Promise<{ status: 'empty'; cleared: DemoCounts }> {
    const before = await this.counts(user);
    await this.clear(user);
    await this.audit.record({
      actorId: user.userId,
      action: 'demo-reset',
      targetType: 'org',
      targetId: user.orgId,
      orgId: user.orgId,
    });
    return { status: 'empty', cleared: before };
  }

  /** Whether demo data exists for the caller's org + the current counts. */
  async status(user: AuthPrincipal): Promise<{ populated: boolean; counts: DemoCounts }> {
    const counts = await this.counts(user);
    return { populated: counts.deals > 0, counts };
  }

  // ── deal construction ─────────────────────────────────────────────────────────

  /**
   * Create a demo deal via the org-scoped DealsRepository so the full rich merchantInfo
   * blob (industry / assignedRep / statedMonthlyRevenue / demo tag) is persisted. The HTTP
   * CreateDealDto path would strip those non-DTO keys via the global whitelist ValidationPipe;
   * the repository is the authentic intake-write the service itself uses.
   */
  private async createDemoDeal(user: AuthPrincipal, spec: DealSpec): Promise<string> {
    const merchantInfo: Record<string, unknown> = {
      demo: true,
      merchantName: spec.dba,
      legalName: spec.legalName,
      dba: spec.dba,
      ein: spec.ein,
      naics: spec.naics,
      state: spec.state,
      timeInBusinessMonths: spec.timeInBusinessMonths,
      entityType: spec.entityType,
      industry: spec.industry,
      assignedRep: spec.assignedRep,
      statedMonthlyRevenue: spec.statedMonthlyRevenue,
    };
    if (spec.ficoIfProvided > 0) merchantInfo.ficoIfProvided = spec.ficoIfProvided;

    // DEMO §9 tuning: the intake identity fields the cross-reference compares the statements
    // against (top-level merchantInfo keys the runChecks read picks up: businessAddress /
    // bankAccount / applicationDate / requiredCoverageMonths / freshnessWindowDays).
    if (spec.crossReferenceDemo) {
      Object.assign(merchantInfo, spec.crossReferenceDemo.application);
    }

    const deal = (await this.deals.createDeal(
      { orgId: user.orgId },
      {
        legalName: spec.legalName,
        dba: spec.dba,
        ein: spec.ein,
        naics: spec.naics,
        state: spec.state,
        timeInBusinessMonths: spec.timeInBusinessMonths,
        entityType: spec.entityType,
        merchantInfo,
      },
    )) as { id: string };
    return deal.id;
  }

  /**
   * Attach the bundled statement PDFs to a deal through the REAL upload convention: copy each
   * asset into SUS_UPLOAD_ROOT/<safeOrg>/<safeDeal>/<uuid>.pdf (mirroring upload.config.ts), then
   * call DealsService.uploadFiles with the SERVER-ASSIGNED path so a deal_file is written + a
   * parse_job enqueued — exactly the path the controller's Multer interceptor produces. Returns
   * the enqueued job ids.
   */
  private async attachStatements(
    user: AuthPrincipal,
    dealId: string,
    statements: string[],
  ): Promise<string[]> {
    const safeOrg = user.orgId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDeal = dealId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = join(SUS_UPLOAD_ROOT, safeOrg, safeDeal);
    mkdirSync(dir, { recursive: true });

    const files = statements.map((asset) => {
      const dest = join(dir, `${randomUUID()}.pdf`);
      copyFileSync(join(ASSET_DIR, asset), dest);
      return { path: dest, originalName: asset };
    });

    const res = await this.dealsService.uploadFiles(user, dealId, 'statement', files);
    return res.parseJobs.map((j) => j.jobId);
  }

  /**
   * Upload a synthetic consent artifact (a bundled born-digital PDF reused as the signed
   * authorization) so the consent hard-gate passes for the Sent/Funded/Declined deals.
   */
  private async attachConsent(user: AuthPrincipal, dealId: string): Promise<void> {
    const safeOrg = user.orgId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDeal = dealId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = join(SUS_UPLOAD_ROOT, safeOrg, safeDeal);
    mkdirSync(dir, { recursive: true });
    const dest = join(dir, `${randomUUID()}.pdf`);
    copyFileSync(join(ASSET_DIR, STMT(1)), dest);
    await this.dealsService.uploadFiles(user, dealId, 'consent', [
      { path: dest, originalName: 'signed-consent.pdf' },
    ]);
  }

  /**
   * DEMO §9 tuning: overwrite a deal's PARSED statement rows with DISTINCT identity values so the
   * §9 cross-reference emits one discrepancy PER STATEMENT (a grouped finding with an occurrence
   * count) rather than one deal-level row. Identity fields ONLY (holderName / holderAddress / ein /
   * account) — never the parsed transaction/balance data, so the scrub/recon figures are untouched.
   * Statements are matched to the override list in periodStart order (the same order runChecks
   * reads them); any extra parsed statement keeps its own values. Org-scoped write.
   */
  private async applyStatementIdentity(
    user: AuthPrincipal,
    dealId: string,
    identities: Array<{
      holderName?: string;
      holderAddress?: string;
      ein?: string;
      account?: string;
    }>,
  ): Promise<void> {
    const statements = await this.prisma.statement.findMany({
      where: { orgId: user.orgId, dealId },
      orderBy: { periodStart: 'asc' },
      select: { id: true },
    });
    const n = Math.min(statements.length, identities.length);
    for (let i = 0; i < n; i++) {
      const id = identities[i];
      await this.prisma.statement.updateMany({
        where: { id: statements[i].id, orgId: user.orgId, dealId },
        data: {
          ...(id.holderName !== undefined ? { holderName: id.holderName } : {}),
          ...(id.holderAddress !== undefined ? { holderAddress: id.holderAddress } : {}),
          ...(id.ein !== undefined ? { ein: id.ein } : {}),
          ...(id.account !== undefined ? { account: id.account } : {}),
        },
      });
    }
  }

  // ── status drivers ──────────────────────────────────────────────────────────

  /** Drive a deal to its target terminal status using the real services. */
  private async driveDeal(
    user: AuthPrincipal,
    dealId: string,
    spec: DealSpec,
    lenderIdByName: Map<string, string>,
  ): Promise<void> {
    switch (spec.targetStatus) {
      case 'Processing':
        // Left as-is: created Processing, statements still settling — the live spinner state.
        return;

      case 'NeedsReview': {
        // An OPEN consistency discrepancy keeps the deal in review (a real send-gate blocker).
        await this.discrepancies.create({
          orgId: user.orgId,
          dealId,
          kind: 'consistency',
          checkName: 'holder_name',
          severity: 'warning',
          detail:
            'Statement account holder "Lakeside Wellness Spa" differs from application legal name. Confirm before sending.',
          comparedStatement: 'Lakeside Wellness Spa',
          comparedApplication: spec.legalName,
          similarity: 88,
        });
        await this.setStatus(user, dealId, 'NeedsReview');
        return;
      }

      case 'Flagged': {
        // A statistical fraud flag present (the worker may also raise its own; this guarantees one).
        await this.discrepancies.create({
          orgId: user.orgId,
          dealId,
          kind: 'statistical',
          checkName: 'benford_deviation',
          severity: 'error',
          detail:
            'First-digit distribution of deposit amounts deviates materially from Benford expectation (chi-square p < 0.01). Possible fabricated deposits.',
        });
        await this.setStatus(user, dealId, 'Flagged');
        return;
      }

      case 'Matched': {
        await this.matching.run({ orgId: user.orgId, dealId });
        await this.setStatus(user, dealId, 'Matched');
        return;
      }

      case 'Sent': {
        // Capture the qualified set from the SINGLE match run (avoids a second cross-reference
        // pass that would re-emit advisory discrepancies — latest() also runs the §9 checks).
        const qualified = await this.runMatchAndGetQualified(user, dealId);
        await this.attachConsent(user, dealId);
        await this.clearOpenDiscrepancies(user, dealId);
        await this.sendTo(user, dealId, qualified.slice(0, 3));
        // review.send already set status to 'Sent'; keep it explicit/idempotent.
        await this.setStatus(user, dealId, 'Sent');
        return;
      }

      case 'Funded': {
        const qualified = await this.runMatchAndGetQualified(user, dealId);
        await this.attachConsent(user, dealId);
        await this.clearOpenDiscrepancies(user, dealId);
        const sentLenderIds = await this.sendTo(user, dealId, qualified.slice(0, 3));
        // Log real offers from the lenders we sent to; the winner is an accepted offer.
        await this.logFundedOffers(user, dealId, sentLenderIds);
        await this.setStatus(user, dealId, 'Funded');
        return;
      }

      case 'Declined': {
        const qualified = await this.runMatchAndGetQualified(user, dealId);
        // Every lender that saw it declined (real declined responses with reasons).
        const targets = qualified.length > 0 ? qualified : await this.anyLenderIds(user);
        let i = 0;
        const reasons = [
          'Existing position stack exceeds our appetite after re-underwrite.',
          'Average daily balance trend insufficient for requested advance.',
          'Industry concentration risk — passing at this time.',
        ];
        for (const lenderId of targets.slice(0, 3)) {
          await this.tracking.logResponse(
            { orgId: user.orgId, dealId, actorId: user.userId },
            {
              lenderId,
              responseType: 'declined',
              declineReason: reasons[i % reasons.length],
            },
          );
          i += 1;
        }
        await this.setStatus(user, dealId, 'Declined');
        return;
      }
    }
  }

  /**
   * Run the match ONCE and return the qualified (and not dup-locked) lender ids straight from
   * the run's result — so the §9 cross-reference fires a single time (calling latest() again
   * would re-run it and re-emit advisory discrepancies). Best-fit first (run() ranks them).
   */
  private async runMatchAndGetQualified(
    user: AuthPrincipal,
    dealId: string,
  ): Promise<string[]> {
    const run = await this.matching.run({ orgId: user.orgId, dealId });
    return run.results.filter((r) => r.qualified && !r.locked).map((r) => r.lenderId);
  }

  /** Send the submission package to the given lenders via the real ReviewService.send. */
  private async sendTo(
    user: AuthPrincipal,
    dealId: string,
    lenderIds: string[],
  ): Promise<string[]> {
    if (lenderIds.length === 0) return [];
    const res = await this.review.send({
      orgId: user.orgId,
      dealId,
      lenderIds,
      actorId: user.userId,
    });
    // send returns SendRecordView[] when lenders were supplied.
    if (Array.isArray(res)) return lenderIds;
    return [];
  }

  /** Log a spread of real offers; the best (lowest factor) reads as the accepted/funded deal. */
  private async logFundedOffers(
    user: AuthPrincipal,
    dealId: string,
    lenderIds: string[],
  ): Promise<void> {
    const targets =
      lenderIds.length > 0 ? lenderIds : (await this.anyLenderIds(user)).slice(0, 3);
    const offers = [
      { amount: 75_000, factorRate: 1.28, termMonths: 10, paymentCadence: 'weekly' as const },
      { amount: 60_000, factorRate: 1.32, termMonths: 8, paymentCadence: 'daily' as const },
      { amount: 50_000, factorRate: 1.35, termMonths: 6, paymentCadence: 'daily' as const },
    ];
    let i = 0;
    for (const lenderId of targets.slice(0, 3)) {
      const o = offers[i % offers.length];
      await this.tracking.logResponse(
        { orgId: user.orgId, dealId, actorId: user.userId },
        { lenderId, responseType: 'offer', ...o },
      );
      i += 1;
    }
  }

  /**
   * DEMO-ONLY: simulate the lender responses to a sent deal so the demo flows end to end on a
   * SINGLE deal (Submissions + Closing populate). No real funder replies to a send, so without this
   * the demo user has to switch deals to show downstream stages. This records the send (if not
   * already sent) and logs a spread of REAL Offer rows for the responding lenders through the same
   * TrackingService.logResponse path the seed uses.
   *
   * IDEMPOTENT: if the deal already has offers this is a no-op (a re-send never double-books). It
   * honors a prior send (responds as the already-sent lenders, avoiding a dup-guard re-send); with
   * no prior send it runs matching and sends to the qualified, non-locked lenders first. Amounts are
   * anchored to the deal's own supportable advance (revenue-derived) so the quotes read as based on
   * this submission. Org-scoped throughout (every read/write carries the caller's orgId).
   */
  async simulateOffers(
    user: AuthPrincipal,
    dealId: string,
  ): Promise<{ created: number; alreadyPresent: number }> {
    // Prove ownership + idempotency in one read: an offer count is org+deal scoped.
    const existing = await this.prisma.offer.count({
      where: { orgId: user.orgId, dealId },
    });
    if (existing > 0) return { created: 0, alreadyPresent: existing };

    // Respond as the lenders already sent to (honor the real send + avoid a dup-guard re-send);
    // with no prior send, run matching and send to the qualified, non-locked lenders.
    let lenderIds = await this.sentLenderIds(user, dealId);
    if (lenderIds.length === 0) {
      const qualified = await this.runMatchAndGetQualified(user, dealId);
      lenderIds = await this.sendTo(user, dealId, qualified.slice(0, MAX_SIMULATED_OFFERS));
    }
    lenderIds = lenderIds.slice(0, MAX_SIMULATED_OFFERS);
    if (lenderIds.length === 0) return { created: 0, alreadyPresent: 0 };

    const base = await this.simulatedOfferBase(user, dealId, lenderIds);
    const terms = simulatedOfferTerms(base, lenderIds.length);

    let created = 0;
    for (let i = 0; i < lenderIds.length; i += 1) {
      await this.tracking.logResponse(
        { orgId: user.orgId, dealId, actorId: user.userId },
        { lenderId: lenderIds[i], responseType: 'offer', ...terms[i] },
      );
      created += 1;
    }
    return { created, alreadyPresent: 0 };
  }

  /** The distinct lender ids this deal was already sent to (SendRecord), in send order. */
  private async sentLenderIds(user: AuthPrincipal, dealId: string): Promise<string[]> {
    const rows = await this.prisma.sendRecord.findMany({
      where: { orgId: user.orgId, dealId },
      orderBy: { sentAt: 'asc' },
      select: { lenderId: true },
    });
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const r of rows) {
      if (!seen.has(r.lenderId)) {
        seen.add(r.lenderId);
        ids.push(r.lenderId);
      }
    }
    return ids;
  }

  /**
   * The base advance the simulated offers are anchored to: the largest per-lender supportable
   * advance among the responders (the matching engine's revenue-derived §12 capacity), floored so a
   * thin file still yields believable quotes. Falls back to the floor when no match run / capacity.
   */
  private async simulatedOfferBase(
    user: AuthPrincipal,
    dealId: string,
    lenderIds: string[],
  ): Promise<number> {
    const run = await this.matching.latest({ orgId: user.orgId, dealId });
    const capacity = new Map<string, number>();
    for (const r of run?.results ?? []) {
      if (r.perLenderCapacity) {
        capacity.set(r.lenderId, r.perLenderCapacity.supportableAdvance);
      }
    }
    const supportable = lenderIds.map((id) => capacity.get(id) ?? 0);
    const maxSupportable = supportable.length ? Math.max(...supportable) : 0;
    return Math.max(maxSupportable, SIMULATED_OFFER_FLOOR);
  }

  /** Fallback: any active lender ids in the org (used when no lender qualified). */
  private async anyLenderIds(user: AuthPrincipal): Promise<string[]> {
    const rows = await this.prisma.lender.findMany({
      where: { orgId: user.orgId, status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Approve every OPEN discrepancy on a deal so the send-gate passes (matching's §9
   * cross-reference may have raised advisory consistency rows). Uses the real resolve path.
   */
  private async clearOpenDiscrepancies(user: AuthPrincipal, dealId: string): Promise<void> {
    const open = await this.discrepancies.listForDeal({ orgId: user.orgId, dealId });
    for (const d of open as Array<{ id: string }>) {
      await this.discrepancies.resolve({
        orgId: user.orgId,
        dealId,
        discrepancyId: d.id,
        actorId: user.userId,
        action: 'approve',
      });
    }
  }

  // ── parse-wait ────────────────────────────────────────────────────────────────

  /**
   * Poll the enqueued parse jobs until all reach a terminal state or the budget elapses. The
   * worker is running, but we NEVER hang: on timeout we return what we have so populate still
   * produces a useful book + summary (req 3, robustness).
   */
  private async waitForParseJobs(
    user: AuthPrincipal,
    jobIds: string[],
  ): Promise<{ jobs: number; terminal: number; timedOut: number }> {
    if (jobIds.length === 0) return { jobs: 0, terminal: 0, timedOut: 0 };
    const deadline = Date.now() + PARSE_POLL_TIMEOUT_MS;
    const pending = new Set(jobIds);

    while (pending.size > 0 && Date.now() < deadline) {
      for (const id of [...pending]) {
        const job = await this.parseJobs.getOwnedJob({ id, orgId: user.orgId });
        if (job && TERMINAL_PARSE_STATES.has(job.status)) pending.delete(id);
      }
      if (pending.size === 0) break;
      await this.sleep(PARSE_POLL_INTERVAL_MS);
    }

    return {
      jobs: jobIds.length,
      terminal: jobIds.length - pending.size,
      timedOut: pending.size,
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ── clearing + counts ──────────────────────────────────────────────────────────

  /** The caller-org's DEMO deal ids (merchantInfo.demo === true). */
  private async demoDealIds(orgId: string): Promise<string[]> {
    const rows = await this.prisma.deal.findMany({
      where: { orgId, merchantInfo: { path: ['demo'], equals: true } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Delete the caller-org's data in FK-safe order (children before parents): every child row of
   * EVERY deal in the org, then the deals, then ALL lenders + criteria. "Reset to empty" is a
   * gated demo control whose contract is a TRULY empty org (the product's "empty by default"
   * requirement), so it clears the dev-seed deal too — leaving only the org + its login users.
   * (The dev/e2e suites re-seed via /dev/seed-two-orgs, which never calls this.)
   */
  private async clear(user: AuthPrincipal): Promise<void> {
    const orgId = user.orgId;
    const dealRows = await this.prisma.deal.findMany({ where: { orgId }, select: { id: true } });
    const dealIds = dealRows.map((r) => r.id);

    if (dealIds.length > 0) {
      const where = { orgId, dealId: { in: dealIds } };
      // statement_txn references statement (by statement_id), not deal_id — delete first.
      const stmts = await this.prisma.statement.findMany({
        where,
        select: { id: true },
      });
      const statementIds = stmts.map((s) => s.id);
      if (statementIds.length > 0) {
        await this.prisma.transaction.deleteMany({
          where: { orgId, statementId: { in: statementIds } },
        });
      }
      // match_result references match_run (by match_run_id) — delete via the run set.
      const runs = await this.prisma.matchRun.findMany({ where, select: { id: true } });
      const runIds = runs.map((r) => r.id);
      if (runIds.length > 0) {
        await this.prisma.matchResult.deleteMany({
          where: { orgId, matchRunId: { in: runIds } },
        });
      }

      await this.prisma.sendRecord.deleteMany({ where });
      await this.prisma.submissionPackage.deleteMany({ where });
      await this.prisma.offer.deleteMany({ where });
      await this.prisma.discrepancy.deleteMany({ where });
      await this.prisma.detectedPosition.deleteMany({ where });
      await this.prisma.scrubMetric.deleteMany({ where });
      await this.prisma.reconResult.deleteMany({ where });
      await this.prisma.statement.deleteMany({ where });
      await this.prisma.matchRun.deleteMany({ where });
      await this.prisma.parseJob.deleteMany({ where });
      // The stored PDFs go with their rows, so a reset leaves no statement behind on disk.
      const files = await this.prisma.dealFile.findMany({ where, select: { path: true } });
      await this.prisma.dealFile.deleteMany({ where });
      await Promise.all(files.map((f) => removeStoredFile(f.path)));
      await this.prisma.deal.deleteMany({ where: { orgId, id: { in: dealIds } } });
    }

    // Lenders + criteria are org-config (the seed creates none) — clear the org's set entirely.
    await this.prisma.lenderCriteriaVersion.deleteMany({ where: { orgId } });
    await this.prisma.lender.deleteMany({ where: { orgId } });
  }

  /** Count the caller-org's demo rows (deals scoped to demo; lenders/criteria org-wide). */
  private async counts(user: AuthPrincipal): Promise<DemoCounts> {
    const orgId = user.orgId;
    const dealIds = await this.demoDealIds(orgId);
    const dealScope = { orgId, dealId: { in: dealIds } };
    const [
      lenders,
      criteriaVersions,
      statements,
      parseJobs,
      matchRuns,
      offers,
      sendRecords,
      discrepancies,
    ] = await Promise.all([
      this.prisma.lender.count({ where: { orgId } }),
      this.prisma.lenderCriteriaVersion.count({ where: { orgId } }),
      dealIds.length ? this.prisma.statement.count({ where: dealScope }) : Promise.resolve(0),
      dealIds.length ? this.prisma.parseJob.count({ where: dealScope }) : Promise.resolve(0),
      dealIds.length ? this.prisma.matchRun.count({ where: dealScope }) : Promise.resolve(0),
      dealIds.length ? this.prisma.offer.count({ where: dealScope }) : Promise.resolve(0),
      dealIds.length ? this.prisma.sendRecord.count({ where: dealScope }) : Promise.resolve(0),
      dealIds.length
        ? this.prisma.discrepancy.count({ where: dealScope })
        : Promise.resolve(0),
    ]);
    return {
      deals: dealIds.length,
      lenders,
      criteriaVersions,
      statements,
      parseJobs,
      matchRuns,
      offers,
      sendRecords,
      discrepancies,
    };
  }

  /** The demo deals grouped by their current status (for the populate summary). */
  private async statusBreakdown(user: AuthPrincipal): Promise<Record<string, number>> {
    const dealIds = await this.demoDealIds(user.orgId);
    if (dealIds.length === 0) return {};
    const rows = await this.prisma.deal.groupBy({
      by: ['status'],
      where: { orgId: user.orgId, id: { in: dealIds } },
      _count: { _all: true },
    });
    const out: Record<string, number> = {};
    for (const r of rows) out[r.status] = r._count._all;
    return out;
  }

  /** Set a deal's final status (org-scoped). Direct write is the allowed final-status carve-out. */
  private async setStatus(user: AuthPrincipal, dealId: string, status: string): Promise<void> {
    await this.prisma.deal.updateMany({
      where: { id: dealId, orgId: user.orgId },
      data: { status },
    });
  }
}
