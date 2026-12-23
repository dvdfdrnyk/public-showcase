/**
 * Customizable FE seed file (D-01). SYNTHETIC, test-only data (D-23).
 *
 * The data-bearing parts of all 10 SUS screens read these typed seed objects FIRST, then
 * swap to the live API in a later plan (10-15). The seed shapes MIRROR the real API
 * response shapes so the swap to live is a SOURCE change, not a SHAPE change.
 *
 * All merchant, funder, and lender names are FICTIONAL (design-prompt sample-data rule:
 * no real MCA funder/lender brand names). Money is stored as numbers; dates are m/d strings
 * (the display convention from the design prompt). The May reconciliation variance is
 * -1250.00 (design-prompt screen 4 + SPEC selling-state (a)); the qualified fit scores are
 * 92 / 87 / 81 / 74 / 66 (screen 6); the offers are 45k/50k/40k (screen 9).
 *
 * Tokens, layout, and copy follow the 23 STREET institutional register: declarative,
 * sentence-case body, uppercase tracked labels, no exclamation marks, no em dashes, no emoji.
 */

// ---------------------------------------------------------------------------
// Shared types (mirror the canonical API response shapes)
// ---------------------------------------------------------------------------

/** The seven deal status chips from the design prompt (screen 2 / status breakdown). */
export type DealStatus =
  | "Processing"
  | "NeedsReview"
  | "Matched"
  | "Sent"
  | "Funded"
  | "Declined"
  | "Flagged";

export const DEAL_STATUSES: DealStatus[] = [
  "Processing",
  "NeedsReview",
  "Matched",
  "Sent",
  "Funded",
  "Declined",
  "Flagged",
];

export interface DashboardSummary {
  activeDeals: number;
  needsReview: number;
  sentThisWeek: number;
  placementRate: number; // 0..1
  statusBreakdown: { status: DealStatus; count: number }[];
  activityFeed: { id: string; kind: string; text: string; at: string }[];
}

export interface DealRow {
  id: string;
  legalName: string;
  industry: string;
  monthlyRevenue: number;
  status: DealStatus;
  submittedDate: string; // m/d
  assignedRep: string;
}

export interface MonthRecon {
  month: string;
  // Live-mode fields (the same-month consolidation feature): monthKey (YYYY-MM) groups statements
  // by calendar month; sourceFile is the originating PDF filename, used to title each statement when
  // a month carries more than one. Optional so the seed fixtures stay valid without them.
  monthKey?: string;
  sourceFile?: string | null;
  opening: number;
  credits: number;
  debits: number;
  computedClosing: number;
  statedClosing: number;
  variance: number;
  passed: boolean;
}

export interface DealProcessing {
  dealId: string;
  // id + excluded are live-mode fields (the file-removal feature): id targets a file for removal,
  // excluded flags a soft-excluded file. Optional so the seed fixtures stay valid without them.
  files: { id?: string; name: string; type: string; status: string; excluded?: boolean }[];
  recon: MonthRecon[];
  fraudFlag: { name: string; severity: "warning" | "error"; reason: string } | null;
}

/**
 * One business owner on the EDITABLE merchant record (the Merchant Profile editing feature). A
 * company can have multiple owners. firstName/lastName/email/phone/ownershipPct are PERSISTED; the
 * sensitive identity fields (ssn / dateOfBirth / homeAddress) are part of the contract but always
 * EMPTY from the DB — the application-parser is the only source that fills them at retrieval, and
 * they are NEVER stored at rest (Phase 11 PII gate).
 */
export interface OwnerRecord {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  ownershipPct: number | null;
  ssn: string;
  dateOfBirth: string;
  homeAddress: string;
}

/** The editable business-record fields (scalar Deal columns + record_details.business extras). */
export interface BusinessRecord {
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

/** The full editable merchant record (GET /deals/:id/record). Mirrors the api DealRecordView. */
export interface DealRecord {
  dealId: string;
  business: BusinessRecord;
  owners: OwnerRecord[];
}

/**
 * A single advisory discrepancy from the kind-agnostic register (plan 10.5-05). One table, two
 * producers: the api-side §9 consistency checks emit kind 'consistency', the worker-side §10
 * statistical signals emit kind 'statistical'. The Discrepancy Review reads them TOGETHER (it
 * filters on org/deal/status, never on kind), so both surface in one list. Each row carries the
 * two compared values and, for a fuzzy §9 check, the similarity percent so a human judges trust.
 */
export interface Discrepancy {
  id: string;
  /** 'consistency' = §9 identity/coverage check; 'statistical' = §10 fraud signal. */
  kind: "consistency" | "statistical";
  /** The specific check or signal name (e.g. holder_name, benford_deviation). */
  check: string;
  /** Human-readable description of what differs (declarative copy). */
  detail: string;
  /** 'open' until a rep resolves it; the third send-gate counts the open rows. */
  status: "open" | "approved" | "disqualified";
  severity: "info" | "warning" | "error";
  /** The two values under comparison (present for §9 identity checks; null for a §10 signal). */
  compared: { statement: string; application: string } | null;
  /** The fuzzy-match similarity percent for a §9 name/address check (null when not applicable). */
  similarityPercent: number | null;
}

/**
 * The three pre-send gate states (plan 10.5-05), read together for the Review and send screen.
 * The FE disable is advisory only; the authoritative gate is re-checked SERVER-SIDE (T-105-18).
 * Send is allowed in the UI only when all three pass.
 */
export interface SendGates {
  dealId: string;
  consent: { passed: boolean; label: string };
  duplicateGuard: { passed: boolean; label: string };
  discrepancyResolution: { passed: boolean; label: string; openCount: number };
}

/**
 * The provenance taxonomy carried on every consolidated-profile numeric field (plan 10.5-07):
 *   computed     = derived from a MetricRecord (revenue, ADB, DSCR, capacity)
 *   stated       = taken from intake, not transaction-verified (FICO, time in business)
 *   unavailable  = not computable from the data (holdback when card volume is not isolable, D-08)
 * A stated figure must never masquerade as computed (T-105-16), so the tag travels with the value.
 */
export type Provenance = "computed" | "stated" | "unavailable";

export interface ExplainedMetric<T> {
  value: T;
  howCalculated: { label: string; inputs: string[] };
  /** The provenance tag (consolidated-profile fields carry it; older callers may omit it). */
  provenance?: Provenance;
}

export interface DetectedPosition {
  funderGuess: string;
  cadence: "daily" | "weekly";
  estimatedPayment: number;
}

/** A §8 obligation/DSCR figure or a §12 capacity figure, carrying its provenance + inputs. */
export interface ProfileMetric {
  label: string;
  /** Pre-formatted display value (or the declarative "Unavailable" when provenance is that). */
  display: string;
  provenance: Provenance;
  inputs: string[];
}

export interface MerchantProfile {
  dealId: string;
  trueMonthlyRevenueAvg: ExplainedMetric<number>;
  averageDailyBalance: ExplainedMetric<number>;
  negativeDays: ExplainedMetric<number>;
  nsfCount: ExplainedMetric<number>;
  depositsPerMonth: ExplainedMetric<number>;
  monthlyRevenueBars: { month: string; revenue: number }[];
  detectedPositions: DetectedPosition[];
  riskNote: string;
  /** §8 fixed obligations + DSCR proxy (plan 10.5-03/07), each with provenance + inputs. */
  obligations?: ProfileMetric[];
  /** §12 generic capacity (supportable advance band, residual capacity, holdback). */
  capacity?: ProfileMetric[];
}

/** A §12 per-lender capacity / headroom figure surfaced on a scored match (plan 10.5-06/07). */
export interface PerLenderCapacity {
  /** The per-lender supportable advance (revenue x the lender advance multiple). */
  supportableAdvance: number;
  /** Whether the merchant clears every per-lender floor (revenue, ADB). */
  clearsFloors: boolean;
  /** The plain-English headroom summary for this lender's capacity. */
  headroom: string;
}

/**
 * One criterion's evaluation on a match row (lender-qualification-demo legibility). Shows the
 * lender's REQUIRED value beside the merchant's ACTUAL value and whether it PASSED, so
 * "qualifies for A/B, not C" is legible per-axis on Review & send. `required`/`actual` are
 * pre-formatted display strings (e.g. "$10,000 min" / "$14,200"; "700 min" / "690";
 * "NY, NJ excluded" / "NY"). Backend mirror: api/src/matching/matches-view.ts.
 */
export interface CriterionDetail {
  criterion: string;
  required: string;
  actual: string;
  pass: boolean;
  /** @deprecated legacy one-line headroom string; superseded by required/actual/pass. */
  headroom?: string;
}

export interface QualifiedMatch {
  lenderName: string;
  fitScore: number;
  headroomSummary: string;
  perCriterion: CriterionDetail[];
  locked?: { reason: string; unlockDate: string };
  /** The per-lender capacity/headroom (REQ-7); present on a scored row, null when unscored. */
  perLenderCapacity?: PerLenderCapacity | null;
}

export interface DisqualifiedMatch {
  lenderName: string;
  reason: string;
  /**
   * The full per-criterion breakdown for a disqualified lender (failing axes have pass:false), so
   * the UI can show WHY it failed with actual-vs-required. Populated by the live engine; optional
   * for backward compatibility with older data / seed mode.
   */
  perCriterion?: CriterionDetail[];
}

export interface MatchesView {
  dealId: string;
  qualified: QualifiedMatch[];
  disqualified: DisqualifiedMatch[];
}

export interface Offer {
  /** Stable offer id (mirrors the live OfferRow.id) — the bestOfferId references this. */
  id: string;
  /** The lender this offer is from (mirrors the live OfferRow.lenderId). */
  lenderId: string;
  lenderName: string;
  amount: number;
  factorRate: number;
  termMonths: number;
  cadence: "daily" | "weekly";
  /**
   * The stipulations (required package contents) this offer's LENDER asks for, denormalized onto
   * the offer so the Submissions screen can show them per selected lender and Closing can collect
   * them. Per-lender, so switching the selected offer swaps the list.
   */
  stipulations: string[];
}

export interface OffersView {
  dealId: string;
  offers: Offer[];
  timeline: { event: string; at: string }[];
  /**
   * The deterministic best-offer, read FROM the API response (10-14, owner-confirmed v1).
   * The FE NEVER computes the ranking client-side: a Phase 11 customizable-weighting change
   * flows through this field + bestOfferCriterion unchanged. null only when there are no offers.
   */
  bestOfferId: string | null;
  /**
   * The machine-readable rule that picked the best offer (e.g. "lowest_factor_rate"). Drives
   * the screen-9 highlight caption so the broker sees WHY a row won.
   */
  bestOfferCriterion: string | null;
}

export interface LenderRow {
  id: string;
  name: string;
  status: "active" | "paused";
  criteriaVersion: number;
  lastUpdated: string; // m/d
}

export interface LenderCriteria {
  lenderId: string;
  minMonthlyRevenue: number;
  minTimeInBusinessMonths: number;
  ficoFloor: number;
  restrictedIndustries: string[];
  restrictedStates: string[];
  maxExistingPositions: number;
  positionAppetite: string;
  maxNegativeDays: number;
  nsfTolerance: number;
  advanceRange: [number, number];
  minAverageDailyBalance: number;
}

export interface LendersView {
  lenders: LenderRow[];
  criteria: LenderCriteria;
}

export interface SettingsView {
  team: { name: string; role: "Rep" | "Admin"; email: string }[];
  sendingIdentity: { displayName: string; replyTo: string };
  plan: { tier: string; dealsUsed: number; dealsLimit: number };
  autoSend: { gatedTier: string; enabled: boolean };
}

// ---------------------------------------------------------------------------
// 1. Dashboard
// ---------------------------------------------------------------------------

export const dashboardSummary: DashboardSummary = {
  activeDeals: 24,
  needsReview: 6,
  sentThisWeek: 31,
  placementRate: 0.38,
  statusBreakdown: [
    { status: "Processing", count: 5 },
    { status: "NeedsReview", count: 6 },
    { status: "Matched", count: 4 },
    { status: "Sent", count: 5 },
    { status: "Funded", count: 2 },
    { status: "Declined", count: 1 },
    { status: "Flagged", count: 1 },
  ],
  activityFeed: [
    { id: "a1", kind: "parse", text: "Statements parsed for Northgate Provisions LLC", at: "6/02" },
    { id: "a2", kind: "response", text: "Offer received from Basalt Cove Funding", at: "6/04" },
    { id: "a3", kind: "sent", text: "Deal sent to 3 lenders for Westbrook Auto Works Inc", at: "6/02" },
    { id: "a4", kind: "parse", text: "Reconciliation failed for Northgate Provisions LLC, May", at: "6/02" },
    { id: "a5", kind: "flag", text: "Fraud flag raised on Northgate Provisions LLC", at: "6/02" },
    { id: "a6", kind: "response", text: "Lender declined for Cobblestone Bakery LLC", at: "6/03" },
    { id: "a7", kind: "funded", text: "Deal funded for Riverside Hardware Inc", at: "6/01" },
    { id: "a8", kind: "match", text: "5 qualified lenders matched for Northgate Provisions LLC", at: "6/02" },
  ],
};

// ---------------------------------------------------------------------------
// 2. Deal list (12 rows, every status chip represented)
// ---------------------------------------------------------------------------

export const deals: DealRow[] = [
  { id: "d01", legalName: "Northgate Provisions LLC", industry: "Full-service restaurants", monthlyRevenue: 61200, status: "NeedsReview", submittedDate: "6/01", assignedRep: "A. Mercer" },
  { id: "d02", legalName: "Westbrook Auto Works Inc", industry: "Automotive repair", monthlyRevenue: 88400, status: "Matched", submittedDate: "5/28", assignedRep: "A. Mercer" },
  { id: "d03", legalName: "Riverside Hardware Inc", industry: "Hardware retail", monthlyRevenue: 104500, status: "Funded", submittedDate: "5/20", assignedRep: "J. Calloway" },
  { id: "d04", legalName: "Cobblestone Bakery LLC", industry: "Bakeries", monthlyRevenue: 47300, status: "Declined", submittedDate: "5/22", assignedRep: "J. Calloway" },
  { id: "d05", legalName: "Maple Grove Dental PC", industry: "Dental offices", monthlyRevenue: 132000, status: "Sent", submittedDate: "5/30", assignedRep: "A. Mercer" },
  { id: "d06", legalName: "Quill & Press Printing Co", industry: "Commercial printing", monthlyRevenue: 76800, status: "Processing", submittedDate: "6/03", assignedRep: "J. Calloway" },
  { id: "d07", legalName: "Harborline Logistics LLC", industry: "Freight trucking", monthlyRevenue: 158900, status: "Flagged", submittedDate: "6/02", assignedRep: "A. Mercer" },
  { id: "d08", legalName: "Sundial Wellness Spa LLC", industry: "Personal care services", monthlyRevenue: 54200, status: "Processing", submittedDate: "6/04", assignedRep: "J. Calloway" },
  { id: "d09", legalName: "Ironwood Construction Inc", industry: "Residential construction", monthlyRevenue: 211400, status: "Matched", submittedDate: "5/27", assignedRep: "A. Mercer" },
  { id: "d10", legalName: "Tideline Seafood Market", industry: "Seafood retail", monthlyRevenue: 69500, status: "Sent", submittedDate: "5/31", assignedRep: "J. Calloway" },
  { id: "d11", legalName: "Brightway Pharmacy LLC", industry: "Pharmacies", monthlyRevenue: 142300, status: "NeedsReview", submittedDate: "6/01", assignedRep: "A. Mercer" },
  { id: "d12", legalName: "Cedar Hollow Landscaping", industry: "Landscaping services", monthlyRevenue: 81700, status: "Funded", submittedDate: "5/18", assignedRep: "J. Calloway" },
];

// The editable merchant record for the seed deal d01 (the Merchant Profile screen, seed mode). The
// sensitive owner fields are intentionally empty — they are never stored, only ever filled by the
// application-parser at retrieval (Phase 11 PII gate).
export const dealRecord: DealRecord = {
  dealId: "d01",
  business: {
    legalName: "Northgate Provisions LLC",
    dba: "Northgate Kitchen",
    ein: "47-2918363",
    naics: "722511",
    industryName: "Full-service restaurants",
    entityType: "LLC",
    state: "NY",
    timeInBusinessMonths: 52,
    businessStartDate: "02/14/2021",
    businessAddress: "418 Northgate Avenue",
    secondaryAddress: "Suite 200",
    city: "Brooklyn",
    zip: "11215",
    requestedAmount: "$120,000.00",
    useOfFunds: "Kitchen build-out and additional inventory",
  },
  owners: [
    { firstName: "Alvaro", lastName: "Mendez", email: "alvaro@northgate.test", phone: "(718) 555-0142", ownershipPct: 70, ssn: "", dateOfBirth: "", homeAddress: "" },
    { firstName: "Renee", lastName: "Okafor", email: "renee@northgate.test", phone: "(718) 555-0188", ownershipPct: 30, ssn: "", dateOfBirth: "", homeAddress: "" },
  ],
};

// ---------------------------------------------------------------------------
// 4. Deal detail: processing (per-month recon math; March/April pass, May FAIL -1250.00)
// ---------------------------------------------------------------------------

export const dealProcessing: DealProcessing = {
  dealId: "d01",
  files: [
    { name: "statement_march.pdf", type: "bank_statement", status: "complete" },
    { name: "statement_april.pdf", type: "bank_statement", status: "complete" },
    { name: "statement_may.pdf", type: "bank_statement", status: "validating" },
  ],
  recon: [
    {
      month: "March",
      opening: 38412.2,
      credits: 61204.55,
      debits: 58990.13,
      computedClosing: 40626.62,
      statedClosing: 40626.62,
      variance: 0,
      passed: true,
    },
    {
      month: "April",
      opening: 40626.62,
      credits: 59800.0,
      debits: 57436.44,
      computedClosing: 42990.18,
      statedClosing: 42990.18,
      variance: 0,
      passed: true,
    },
    {
      month: "May",
      opening: 42990.18,
      credits: 57500.0,
      debits: 60622.11,
      computedClosing: 39868.07,
      statedClosing: 41118.07,
      variance: -1250.0,
      passed: false,
    },
  ],
  fraudFlag: {
    name: "pdf_metadata_modified",
    severity: "warning",
    reason:
      "PDF metadata: file modified after statement date, producer 'PDF Editor 6.1'. Manual review recommended.",
  },
};

// ---------------------------------------------------------------------------
// 4b. Discrepancy Review: kind-agnostic register (§9 consistency + §10 statistical)
// ---------------------------------------------------------------------------

// Both producers surface together (plan 10.5-05): two §9 consistency rows (one with a similarity
// percent) and two §10 statistical rows. One is left open so the third send-gate blocks the send.
export const discrepancies: Discrepancy[] = [
  {
    id: "disc1",
    kind: "consistency",
    check: "holder_name",
    detail: "The statement account holder name differs from the application legal name.",
    status: "open",
    severity: "warning",
    compared: {
      statement: "Northgate Provisions",
      application: "Northgate Provisions LLC",
    },
    similarityPercent: 88,
  },
  {
    id: "disc2",
    kind: "consistency",
    check: "ein",
    detail: "The statement employer identification number does not match the application.",
    status: "open",
    severity: "warning",
    compared: { statement: "47-1180022", application: "47-1180029" },
    similarityPercent: null,
  },
  {
    id: "disc3",
    kind: "statistical",
    check: "benford_deviation",
    detail:
      "The leading-digit distribution over the deposit amounts deviates from the expected Benford pattern. Manual review recommended.",
    status: "open",
    severity: "warning",
    compared: null,
    similarityPercent: null,
  },
  {
    id: "disc4",
    kind: "statistical",
    check: "template_reuse",
    detail:
      "Three statements share an identical producer and font fingerprint, which is improbable for independently produced months. Manual review recommended.",
    status: "open",
    severity: "info",
    compared: null,
    similarityPercent: null,
  },
];

// ---------------------------------------------------------------------------
// 7b. Send-gate states: consent + duplicate-guard + discrepancy-resolution (plan 10.5-05)
// ---------------------------------------------------------------------------

// The three pre-send gates read together for Review and send. The discrepancy gate is open here
// (two of the seed discrepancies are unresolved), so the send is blocked until they are resolved.
export const sendGates: SendGates = {
  dealId: "d01",
  consent: { passed: true, label: "Signed merchant authorization received." },
  duplicateGuard: {
    passed: true,
    label: "No duplicate submission within any lender resubmission window.",
  },
  discrepancyResolution: {
    passed: false,
    label: "Resolve every open discrepancy before sending.",
    openCount: 4,
  },
};

// ---------------------------------------------------------------------------
// 5. Deal detail: merchant profile (scrub metrics with how-calculated inputs)
// ---------------------------------------------------------------------------

export const merchantProfile: MerchantProfile = {
  dealId: "d01",
  trueMonthlyRevenueAvg: {
    value: 61200,
    howCalculated: {
      label: "Average of qualifying credits across 3 months",
      inputs: [
        "March qualifying credits 60,950.00",
        "April qualifying credits 61,400.00",
        "May qualifying credits 61,250.00",
        "Excludes transfers, MCA proceeds, and reversals",
      ],
    },
  },
  averageDailyBalance: {
    value: 38400,
    howCalculated: {
      label: "Sum of end-of-day balances divided by days in period",
      inputs: ["Carries prior day balance forward on no-activity days", "92 calendar days across 3 months"],
    },
  },
  negativeDays: {
    value: 2,
    howCalculated: {
      label: "Count of calendar days with a negative end-of-day balance",
      inputs: ["May 14 balance -84.20", "May 15 balance -12.05"],
    },
  },
  nsfCount: {
    value: 1,
    howCalculated: {
      label: "Count of NSF, returned-item, and overdraft fee events",
      inputs: ["May 18 NSF FEE 35.00"],
    },
  },
  depositsPerMonth: {
    value: 47,
    howCalculated: {
      label: "Average count of qualifying credit transactions per month",
      inputs: ["March 46 deposits", "April 48 deposits", "May 47 deposits"],
    },
  },
  monthlyRevenueBars: [
    { month: "March", revenue: 60950 },
    { month: "April", revenue: 61400 },
    { month: "May", revenue: 61250 },
  ],
  detectedPositions: [
    { funderGuess: "Larkmoor Capital Funding", cadence: "daily", estimatedPayment: 412.5 },
    { funderGuess: "Gannet Point Advance", cadence: "weekly", estimatedPayment: 1875.0 },
  ],
  riskNote: "Revenue volatility: 71st percentile for full-service restaurants.",
  // §8 fixed obligations + DSCR proxy (plan 10.5-03/07). Each figure is computed, carrying inputs.
  obligations: [
    {
      label: "Fixed obligations total",
      display: "$20,000.00",
      provenance: "computed",
      inputs: [
        "Payroll 8,200.00",
        "Lease 4,500.00",
        "Tax 3,100.00",
        "Insurance 1,250.00",
        "Software 640.00",
        "Term loan 2,310.00",
      ],
    },
    {
      label: "DSCR proxy",
      display: "0.3268",
      provenance: "computed",
      inputs: ["Fixed obligations 20,000.00", "True monthly revenue 61,200.00"],
    },
  ],
  // §12 generic capacity (plan 10.5-03/06/07): supportable-advance band, residual, holdback.
  capacity: [
    {
      label: "Supportable advance band",
      display: "$48,000.00 to $90,000.00",
      provenance: "computed",
      inputs: [
        "True monthly revenue 60,000.00",
        "House band low multiple 0.8",
        "House band high multiple 1.5",
      ],
    },
    {
      label: "Residual payment capacity",
      display: "$76,800.00",
      provenance: "computed",
      inputs: ["Estimated capacity 90,000.00", "Existing MCA burden 13,200.00"],
    },
    {
      label: "Holdback capacity",
      display: "Unavailable",
      provenance: "unavailable",
      inputs: ["Card-settlement volume not isolable from the deposit stream"],
    },
  ],
};

// ---------------------------------------------------------------------------
// 6. Deal detail: matches (5 qualified fit 92/87/81/74/66, 3 disqualified, 1 locked dup-guard)
// ---------------------------------------------------------------------------

export const matches: MatchesView = {
  dealId: "d01",
  qualified: [
    {
      lenderName: "Fallowmere Capital Partners",
      fitScore: 92,
      headroomSummary: "Clears all criteria with strong revenue and balance headroom",
      perCriterion: [
        { criterion: "Min monthly revenue", required: "$5,000 min", actual: "$16,200", pass: true, headroom: "Clears by 11,200" },
        { criterion: "Max existing positions", required: "3 max", actual: "1", pass: true, headroom: "1 of 3 used" },
        { criterion: "Min ADB", required: "$10,000 min", actual: "$23,400", pass: true, headroom: "Clears by 13,400" },
      ],
      perLenderCapacity: {
        supportableAdvance: 72000,
        clearsFloors: true,
        headroom: "Supports up to 72,000 at this lender advance multiple.",
      },
    },
    {
      lenderName: "Basalt Cove Funding",
      fitScore: 87,
      headroomSummary: "Clears all criteria, tighter on negative-day tolerance",
      perCriterion: [
        { criterion: "Min monthly revenue", required: "$10,000 min", actual: "$16,200", pass: true, headroom: "Clears by 6,200" },
        { criterion: "Max negative days", required: "4 max", actual: "2", pass: true, headroom: "2 of 4 allowed" },
        { criterion: "FICO floor", required: "600 min", actual: "690", pass: true, headroom: "Clears by 90" },
      ],
      locked: { reason: "Received this file 5/22, resubmission window opens 6/21.", unlockDate: "6/21" },
      perLenderCapacity: {
        supportableAdvance: 66000,
        clearsFloors: true,
        headroom: "Supports up to 66,000 at this lender advance multiple.",
      },
    },
    {
      lenderName: "Beacon Mercantile Group",
      fitScore: 81,
      headroomSummary: "Clears all criteria, mid-range fit",
      perCriterion: [
        { criterion: "Min time in business", required: "24 months min", actual: "30 months", pass: true, headroom: "Clears by 6 months" },
        { criterion: "FICO floor", required: "650 min", actual: "690", pass: true, headroom: "Clears by 40" },
        { criterion: "NSF tolerance", required: "1 max", actual: "1", pass: true, headroom: "1 of 1 allowed" },
      ],
    },
  ],
  disqualified: [
    {
      lenderName: "Gannet Point Advance",
      reason: "Restricted state: NY",
      perCriterion: [
        { criterion: "Restricted state", required: "NY, NJ excluded", actual: "NY", pass: false },
        { criterion: "Min monthly revenue", required: "$5,000 min", actual: "$16,200", pass: true },
        { criterion: "FICO floor", required: "No requirement", actual: "690", pass: true },
      ],
    },
    {
      lenderName: "Larkmoor Capital Funding",
      reason: "FICO below 700 floor",
      perCriterion: [
        { criterion: "FICO floor", required: "700 min", actual: "690", pass: false },
        { criterion: "Max existing positions", required: "1 max", actual: "1", pass: true },
        { criterion: "Min monthly revenue", required: "$6,000 min", actual: "$16,200", pass: true },
      ],
    },
    {
      lenderName: "Cedar Meadow Capital",
      reason: "Restricted industry: Full-service restaurants",
      perCriterion: [
        { criterion: "Restricted industry", required: "Restaurants (722) excluded", actual: "Full-service restaurants (722511)", pass: false },
        { criterion: "Min monthly revenue", required: "$8,000 min", actual: "$16,200", pass: true },
        { criterion: "FICO floor", required: "580 min", actual: "690", pass: true },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// 9. Submission tracking: offers (45k/1.32/8mo/daily, 50k/1.28/10mo/weekly, 40k/1.35/6mo/daily)
// ---------------------------------------------------------------------------

export const offers: OffersView = {
  dealId: "d01",
  offers: [
    { id: "o1", lenderId: "l1", lenderName: "Fallowmere Capital Partners", amount: 45000, factorRate: 1.32, termMonths: 8, cadence: "daily", stipulations: ["Signed application", "3 months bank statements", "Government-issued photo ID", "Voided check"] },
    { id: "o2", lenderId: "l2", lenderName: "Basalt Cove Funding", amount: 50000, factorRate: 1.28, termMonths: 10, cadence: "weekly", stipulations: ["Signed application", "Voided check or bank letter", "Proof of ownership"] },
    { id: "o3", lenderId: "l3", lenderName: "Beacon Mercantile Group", amount: 40000, factorRate: 1.35, termMonths: 6, cadence: "daily", stipulations: ["Signed funder agreement", "3 months bank statements", "Month-to-date transactions", "Recorded funding call"] },
  ],
  timeline: [
    { event: "Sent to 3 lenders", at: "6/02" },
    { event: "Opened by Basalt Cove Funding", at: "6/02" },
    { event: "Offer received from Basalt Cove Funding", at: "6/04" },
  ],
  // The best offer is read FROM this field (10-14 owner v1 = lowest factor rate). The lowest
  // factor 1.28 (Basalt Cove, o2) wins; the criterion drives the screen-9 highlight caption.
  bestOfferId: "o2",
  bestOfferCriterion: "lowest_factor_rate",
};

// ---------------------------------------------------------------------------
// 8. Lender management (8 fictional lenders + one structured criteria set)
// ---------------------------------------------------------------------------

export const lenders: LendersView = {
  lenders: [
    { id: "l1", name: "Fallowmere Capital Partners", status: "active", criteriaVersion: 3, lastUpdated: "5/29" },
    { id: "l2", name: "Basalt Cove Funding", status: "active", criteriaVersion: 2, lastUpdated: "5/30" },
    { id: "l3", name: "Beacon Mercantile Group", status: "active", criteriaVersion: 1, lastUpdated: "5/12" },
    { id: "l4", name: "Lantern Bridge Funding", status: "active", criteriaVersion: 4, lastUpdated: "6/01" },
    { id: "l5", name: "Hazelrow Working Capital", status: "paused", criteriaVersion: 2, lastUpdated: "4/22" },
    { id: "l6", name: "Pinnacle Trade Advance", status: "active", criteriaVersion: 1, lastUpdated: "5/05" },
    { id: "l7", name: "Ploverdale Capital", status: "active", criteriaVersion: 5, lastUpdated: "6/02" },
    { id: "l8", name: "Hollow Creek Funding", status: "paused", criteriaVersion: 1, lastUpdated: "3/30" },
  ],
  criteria: {
    lenderId: "l1",
    minMonthlyRevenue: 50000,
    minTimeInBusinessMonths: 12,
    ficoFloor: 600,
    restrictedIndustries: ["Cannabis", "Adult entertainment"],
    restrictedStates: ["CA", "VT"],
    maxExistingPositions: 3,
    positionAppetite: "1st to 2nd",
    maxNegativeDays: 4,
    nsfTolerance: 2,
    advanceRange: [25000, 250000],
    minAverageDailyBalance: 25000,
  },
};

// ---------------------------------------------------------------------------
// 10. Settings and auto-send (team, identity, plan/usage 142 of 200, DESK-TIER gated)
// ---------------------------------------------------------------------------

export const settings: SettingsView = {
  team: [
    { name: "A. Mercer", role: "Admin", email: "a.mercer@example.test" },
    { name: "J. Calloway", role: "Rep", email: "j.calloway@example.test" },
    { name: "R. Okafor", role: "Rep", email: "r.okafor@example.test" },
  ],
  sendingIdentity: { displayName: "Northgate Brokerage", replyTo: "submissions@example.test" },
  plan: { tier: "Core", dealsUsed: 142, dealsLimit: 200 },
  autoSend: { gatedTier: "Desk", enabled: false },
};
