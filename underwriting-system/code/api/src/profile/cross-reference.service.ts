import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import {
  diceCoefficient,
  normalizeEin,
  normalizeName,
} from '../deals/duplicate-detection.service';
import {
  DiscrepanciesService,
  consistencyOccurrenceKey,
  type CreateDiscrepancyInput,
} from '../discrepancies/discrepancies.service';

/**
 * CrossReferenceService — the §9 identity & consistency checks (Plan 10.5-05, REQ-3,
 * D-01/D-02/D-03). The NestJS api owns §9 (D-03): it holds the intake/application data
 * and reads the worker-persisted §1 statement fields (holderName / holderAddress / ein,
 * plan 10.5-02), then compares the two sides and emits ADVISORY discrepancies.
 *
 * Six checks (D-01 mixed method):
 *   (a) holder_name        — fuzzy (Sorensen-Dice over normalizeName), 3-state + similarity %
 *   (b) holder_address     — fuzzy (Sorensen-Dice over a normalized address), 3-state + similarity %
 *   (c) ein                — exact after normalizeEin (digit-normalized)
 *   (d) bank_account       — exact after digit-normalization (statement vs application/voided-check)
 *   (e) period_coverage    — date arithmetic: statement-period span vs the required months
 *   (f) application_freshness — date arithmetic: as-of date minus the application date vs the window
 *
 * INVARIANTS:
 *   - REUSE the 10-17 matcher VERBATIM (diceCoefficient / normalizeName / normalizeEin); D-01
 *     mandates reuse — no hand-rolled string distance here.
 *   - ALWAYS surface the similarity % alongside the bucket (D-02) so a human judges 85% vs 95%.
 *   - NEVER auto-disqualify (REQ-3 acceptance): the service only emits advisory `kind='consistency'`
 *     discrepancies; the deal status is never changed by §9.
 *   - NO wall-clock (RESEARCH Pitfall 4): the as-of / coverage-requirement is an INPUT, never
 *     Date.now() in the compute path — so the same inputs yield the same outcome (D-15 determinism).
 *   - ORG-SCOPED (D-19): the statement + deal reads carry orgId IN the WHERE; a cross-org deal id
 *     resolves to nothing and maps to 403 (notFoundOrForbidden) with no existence leak.
 *
 * §9 fuzzy thresholds are PROVISIONAL + implementer's discretion (CONTEXT A6): MATCH at 0.92,
 * BORDERLINE at 0.80. A name/address at/above MATCH is silent (match); between BORDERLINE and
 * MATCH raises a review-bucket discrepancy; below BORDERLINE raises a mismatch discrepancy. Both
 * fuzzy buckets below MATCH emit a row carrying the %, so the broker judges trust within a bucket.
 */

/** PROVISIONAL fuzzy thresholds (D-02; implementer's discretion per CONTEXT A6). */
export const NAME_MATCH_THRESHOLD = 0.92;
export const NAME_BORDERLINE_THRESHOLD = 0.8;

/** One §9 check outcome — carries the bucket, the similarity %, and BOTH compared values (D-02). */
export interface CheckResult {
  /** The specific check name (the Discrepancy.checkName). */
  check:
    | 'holder_name'
    | 'holder_address'
    | 'ein'
    | 'bank_account'
    | 'period_coverage'
    | 'application_freshness';
  /** match (silent) | borderline (review) | mismatch (discrepancy). */
  bucket: 'match' | 'borderline' | 'mismatch';
  /** The similarity percentage [0,100] (always surfaced, D-02). */
  similarity: number;
  /** The two compared values (the statement side vs the application side). */
  compared: { statement: string | null; application: string | null };
  /** A human-readable detail line (declarative voice — no exclamation / em dash / emoji). */
  detail: string;
}

/** The §9 inputs. The as-of date + coverage requirement are INPUTS (no wall-clock, Pitfall 4). */
export interface CrossReferenceInput {
  orgId: string;
  dealId: string;
  /**
   * The evaluation/as-of date for freshness + coverage (an INPUT — never Date.now()). When
   * absent the deal's createdAt is used (still an input, never the wall clock; Pitfall 4).
   */
  asOf?: Date;
  /** The required statement-period coverage in months (the lender requirement). */
  requiredCoverageMonths?: number;
  /** The application-freshness window in days (how old an application may be). */
  freshnessWindowDays?: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Normalize a postal address for fuzzy comparison (lowercase, strip punctuation, collapse ws). */
export function normalizeAddress(addr: string | null | undefined): string {
  if (!addr) return '';
  return addr
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalize a bank-account number to its digits (strip masking / non-digit noise). */
export function normalizeAccount(acct: string | null | undefined): string | null {
  if (!acct) return null;
  const digits = acct.replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

/** Bucket a Dice similarity into the 3-state outcome (D-02). */
function bucketFor(sim: number): 'match' | 'borderline' | 'mismatch' {
  return sim >= NAME_MATCH_THRESHOLD
    ? 'match'
    : sim >= NAME_BORDERLINE_THRESHOLD
      ? 'borderline'
      : 'mismatch';
}

/** (a) holder-name vs application business name — fuzzy, 3-state + %. */
export function nameCheck(statementName: string | null, applicationName: string | null): CheckResult {
  const sim = diceCoefficient(normalizeName(statementName), normalizeName(applicationName));
  const bucket = bucketFor(sim);
  const similarity = Math.round(sim * 100);
  return {
    check: 'holder_name',
    bucket,
    similarity,
    compared: { statement: statementName ?? null, application: applicationName ?? null },
    detail: `The statement account-holder name is ${similarity}% similar to the application business name.`,
  };
}

/** (b) business-address consistency — fuzzy, 3-state + %. */
export function addressCheck(statementAddress: string | null, applicationAddress: string | null): CheckResult {
  const sim = diceCoefficient(normalizeAddress(statementAddress), normalizeAddress(applicationAddress));
  const bucket = bucketFor(sim);
  const similarity = Math.round(sim * 100);
  return {
    check: 'holder_address',
    bucket,
    similarity,
    compared: { statement: statementAddress ?? null, application: applicationAddress ?? null },
    detail: `The statement business address is ${similarity}% similar to the application address.`,
  };
}

/** (c) EIN consistency — exact after digit-normalization. */
export function einCheck(statementEin: string | null, applicationEin: string | null): CheckResult {
  const a = normalizeEin(statementEin);
  const b = normalizeEin(applicationEin);
  const match = Boolean(a && b && a === b);
  return {
    check: 'ein',
    bucket: match ? 'match' : 'mismatch',
    similarity: match ? 100 : 0,
    compared: { statement: statementEin ?? null, application: applicationEin ?? null },
    detail: match
      ? 'The statement EIN matches the application EIN.'
      : 'The statement EIN does not match the application EIN.',
  };
}

/** (d) bank-account match — exact after digit-normalization. */
export function bankAccountCheck(statementAccount: string | null, applicationAccount: string | null): CheckResult {
  const a = normalizeAccount(statementAccount);
  const b = normalizeAccount(applicationAccount);
  // A masked statement account (e.g. last-4) matches when it is a suffix of the application account.
  const match = Boolean(
    a && b && (a === b || (a.length >= 4 && b.endsWith(a)) || (b.length >= 4 && a.endsWith(b))),
  );
  return {
    check: 'bank_account',
    bucket: match ? 'match' : 'mismatch',
    similarity: match ? 100 : 0,
    compared: { statement: statementAccount ?? null, application: applicationAccount ?? null },
    detail: match
      ? 'The statement bank account matches the application bank account.'
      : 'The statement bank account does not match the application bank account.',
  };
}

/**
 * (e) statement-period coverage vs the lender requirement — date arithmetic, no wall-clock.
 * The covered span is (periodEnd - periodStart) inclusive; it must cover requiredCoverageMonths.
 */
export function coverageCheck(
  periodStart: Date | null,
  periodEnd: Date | null,
  requiredCoverageMonths: number,
): CheckResult {
  let coveredMonths = 0;
  if (periodStart && periodEnd) {
    // Calendar-month span (UTC, deterministic): the count of distinct statement months the
    // window touches. A Feb-1 to Apr-30 set spans 3 months (Feb, Mar, Apr) — the underwriting
    // intent of "three months of statements" — not 88/30 days. Inclusive of both endpoints.
    const months =
      (periodEnd.getUTCFullYear() - periodStart.getUTCFullYear()) * 12 +
      (periodEnd.getUTCMonth() - periodStart.getUTCMonth()) +
      1;
    coveredMonths = Math.max(0, months);
  }
  // A short window is a mismatch; meeting/exceeding the requirement is a match.
  const match = coveredMonths >= requiredCoverageMonths;
  const similarity = match
    ? 100
    : requiredCoverageMonths > 0
      ? Math.max(0, Math.round((coveredMonths / requiredCoverageMonths) * 100))
      : 100;
  const coveredStr = `${coveredMonths} months`;
  return {
    check: 'period_coverage',
    bucket: match ? 'match' : 'mismatch',
    similarity,
    compared: { statement: coveredStr, application: `${requiredCoverageMonths} months required` },
    detail: match
      ? `The statement period covers ${coveredStr}, meeting the ${requiredCoverageMonths}-month requirement.`
      : `The statement period covers only ${coveredStr}, short of the ${requiredCoverageMonths}-month requirement.`,
  };
}

/**
 * (f) application-date freshness window — date arithmetic, no wall-clock. The reference/as-of
 * date is an INPUT; an application older than freshnessWindowDays from the as-of date is stale.
 * With no application date (absent, or not a readable date) the age is unknown, so the check
 * says the date is missing rather than reporting an age: still a finding for the broker to
 * resolve, never a made-up "0 days old".
 */
export function freshnessCheck(
  applicationDate: Date | null,
  asOf: Date,
  freshnessWindowDays: number,
): CheckResult {
  const window = `${freshnessWindowDays}-day window`;
  if (!applicationDate || Number.isNaN(applicationDate.getTime())) {
    return {
      check: 'application_freshness',
      bucket: 'mismatch',
      similarity: 0,
      compared: { statement: null, application: window },
      detail: `The application date is missing, so the ${freshnessWindowDays}-day freshness window cannot be checked.`,
    };
  }
  const ageDays = (asOf.getTime() - applicationDate.getTime()) / MS_PER_DAY;
  const withinWindow = ageDays <= freshnessWindowDays + 1e-9 && ageDays >= -1e-9;
  return {
    check: 'application_freshness',
    bucket: withinWindow ? 'match' : 'mismatch',
    similarity: withinWindow ? 100 : 0,
    compared: { statement: `${ageDays.toFixed(0)} days old`, application: window },
    detail: withinWindow
      ? `The application is ${ageDays.toFixed(0)} days old, within the ${freshnessWindowDays}-day freshness window.`
      : `The application is ${ageDays.toFixed(0)} days old, outside the ${freshnessWindowDays}-day freshness window.`,
  };
}

@Injectable()
export class CrossReferenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discrepancies: DiscrepanciesService,
  ) {}

  /**
   * Run the six §9 checks for a deal and emit advisory `kind='consistency'` discrepancies for the
   * failing ones (mismatch OR borderline). ORG-SCOPED — a cross-org deal id 403s
   * (notFoundOrForbidden). NEVER auto-disqualifies (REQ-3): the deal status is untouched.
   *
   * TWO layers, deliberately decoupled:
   *   - the RETURN `checks` array is the aggregated SIX-check summary (one entry per check, using
   *     the first statement that prints each §1 field) — the shape the MerchantProfile assembly +
   *     the profile view read, unchanged;
   *   - the DISCREPANCY generation is PER STATEMENT for the four statement-identity checks
   *     (holder_name / holder_address / ein / bank_account): a deal with N statements that each
   *     disagree with the application yields N distinguishable occurrences of that finding (each
   *     row carries THAT statement's own comparedStatement), so the Discrepancy Review groups them
   *     into one finding with an occurrence count (e.g. "3 open of 3"), bulk-resolvable, expandable
   *     to the distinct occurrences. The two genuinely DEAL-LEVEL checks (period_coverage over the
   *     full window, application_freshness of the single application) stay a SINGLE occurrence.
   */
  async runChecks(input: CrossReferenceInput): Promise<{ checks: CheckResult[]; raised: number }> {
    // Org-scoped deal read — orgId IS in the WHERE (D-19); a cross-org id resolves to null -> 403.
    const deal = (await this.prisma.deal.findFirst({
      where: { id: input.dealId, orgId: input.orgId },
    })) as
      | {
          id: string;
          legalName: string;
          dba: string | null;
          ein: string | null;
          merchantInfo: unknown;
          createdAt: Date;
        }
      | null;
    if (!deal) notFoundOrForbidden();

    // The as-of date is an INPUT (never the wall clock, Pitfall 4): the caller-supplied date or,
    // absent that, the deal's createdAt — both are stable inputs (D-15 determinism).
    const asOf = input.asOf ?? deal.createdAt;

    // Org-scoped statement read (the worker-persisted §1 fields, plan 10.5-02). Earliest period
    // first so coverage spans the full window; org/deal scoped (D-19).
    const statements = (await this.prisma.statement.findMany({
      where: { orgId: input.orgId, dealId: input.dealId },
      orderBy: { periodStart: 'asc' },
    })) as Array<{
      id: string;
      holderName: string | null;
      holderAddress: string | null;
      ein: string | null;
      account: string;
      periodStart: Date;
      periodEnd: Date;
    }>;

    // The application side: the deal columns + the merchantInfo intake blob (D-03).
    const merchant = (deal.merchantInfo ?? {}) as Record<string, unknown>;
    const appName = deal.legalName ?? (merchant.legalName as string) ?? null;
    const appAddress = (merchant.businessAddress as string) ?? (merchant.address as string) ?? null;
    const appEin = deal.ein ?? (merchant.ein as string) ?? null;
    const appAccount = (merchant.bankAccount as string) ?? (merchant.accountNumber as string) ?? null;
    const appDateRaw = (merchant.applicationDate as string) ?? null;
    const applicationDate = appDateRaw ? new Date(appDateRaw) : null;

    const requiredCoverageMonths =
      input.requiredCoverageMonths ??
      (typeof merchant.requiredCoverageMonths === 'number'
        ? (merchant.requiredCoverageMonths as number)
        : 3);
    const freshnessWindowDays =
      input.freshnessWindowDays ??
      (typeof merchant.freshnessWindowDays === 'number'
        ? (merchant.freshnessWindowDays as number)
        : 90);

    // The aggregated SUMMARY side: take the first statement carrying each §1 field (worker writes
    // null when the statement does not print it). Coverage spans the earliest start to the latest
    // end. This drives the RETURN `checks` array only (six entries) — the profile-view shape.
    const stmtName = statements.find((s) => s.holderName)?.holderName ?? null;
    const stmtAddress = statements.find((s) => s.holderAddress)?.holderAddress ?? null;
    const stmtEin = statements.find((s) => s.ein)?.ein ?? null;
    const stmtAccount = statements.find((s) => s.account)?.account ?? null;
    const periodStart = statements.length ? statements[0].periodStart : null;
    const periodEnd = statements.length ? statements[statements.length - 1].periodEnd : null;

    const checks: CheckResult[] = [
      nameCheck(stmtName, appName),
      addressCheck(stmtAddress, appAddress),
      einCheck(stmtEin, appEin),
      bankAccountCheck(stmtAccount, appAccount),
      coverageCheck(periodStart, periodEnd, requiredCoverageMonths),
      freshnessCheck(applicationDate, asOf, freshnessWindowDays),
    ];

    // Build the DISCREPANCY set (decoupled from the summary above). The four statement-identity
    // checks run PER STATEMENT so each mismatching statement contributes its OWN occurrence with
    // its OWN comparedStatement — the Discrepancy Review then groups by check and shows the count
    // (e.g. "bank account: 3 open of 3"). A statement that does not PRINT a field is skipped for
    // that check (the worker writes null = unstated, never fabricated), so a blank field never
    // manufactures a mismatch. The two deal-level checks add a single occurrence each.
    const failing: CreateDiscrepancyInput[] = [];
    const pushFailing = (r: CheckResult): void => {
      if (r.bucket === 'match') return;
      failing.push({
        orgId: input.orgId,
        dealId: input.dealId,
        kind: 'consistency',
        checkName: r.check,
        severity: r.bucket === 'borderline' ? 'info' : 'warning',
        detail: r.detail,
        comparedStatement: r.compared.statement,
        comparedApplication: r.compared.application,
        similarity: r.similarity,
      });
    };
    for (const s of statements) {
      if (s.holderName != null) pushFailing(nameCheck(s.holderName, appName));
      if (s.holderAddress != null) pushFailing(addressCheck(s.holderAddress, appAddress));
      if (s.ein != null) pushFailing(einCheck(s.ein, appEin));
      if (s.account != null) pushFailing(bankAccountCheck(s.account, appAccount));
    }
    pushFailing(coverageCheck(periodStart, periodEnd, requiredCoverageMonths));
    pushFailing(freshnessCheck(applicationDate, asOf, freshnessWindowDays));

    // Collapse identical (checkName + statement value) occurrences to the count of DISTINCT values
    // (this is also the regenerator's idempotency key). raised is that distinct-occurrence count.
    const seen = new Set<string>();
    const deduped = failing.filter((r) => {
      const key = consistencyOccurrenceKey(r);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // IDEMPOTENT (T-105-08b mirror): runChecks re-runs on every profile build / match, so
    // regeneration deletes the deal's still-OPEN §9 rows first (scoped to kind='consistency' +
    // status='open') and skips any OCCURRENCE (checkName + statement value) a rep already resolved
    // — the set is REFRESHED, never accumulated, and an approved/disqualified decision is never
    // wiped or re-opened. §10 statistical rows are untouched. The deal status is NEVER changed
    // (no auto-DQ, REQ-3).
    await this.discrepancies.regenerateConsistency(
      { orgId: input.orgId, dealId: input.dealId },
      deduped,
    );

    return { checks, raised: deduped.length };
  }
}
