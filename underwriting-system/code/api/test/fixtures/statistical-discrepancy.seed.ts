import type { PrismaService } from '../../src/prisma/prisma.service';

/**
 * statistical-discrepancy.seed — the api-side stand-in for a WORKER §10 run (Plan 10.5-09, D-06).
 *
 * Inserts a Discrepancy row that mirrors EXACTLY what plan 10.5-04's worker
 * `backend/app/fraud/persist.py::compute_and_store_fraud_flags` stages for each fired §10
 * statistical signal:
 *
 *   Discrepancy(
 *     id=uuid, org_id, deal_id,
 *     kind='statistical',                         // the §10 discriminator
 *     check_name=<signal name>,                   // benford_deviation | rounding_anomaly |
 *                                                 //   impossible_sequence | template_reuse
 *     severity=<flag severity>,                   // warning (benford/rounding/sequence) | info (template)
 *     detail=<declarative explanation>,
 *     status='open',                              // the worker only ever OPENS; resolution is
 *                                                 //   the api's audited human action (D-06)
 *     created_at=now,
 *   )
 *
 * The worker does NOT set comparedStatement / comparedApplication / similarity — those columns are
 * §9-only (nullable for §10 rows). This fixture leaves them unset so the row shape is byte-for-byte
 * the worker's, proving the api's kind-agnostic Review + send-gate (plan 10.5-05) handle the worker
 * row with NO api code change (the §10-flag data contract).
 *
 * DATA IS SYNTHETIC (D-23): the merchant copy is illustrative, never a real applicant.
 */

/** The four §10 signal names + default severity, as the worker emits them (plan 10.5-04). */
export const STATISTICAL_CHECKS = {
  benford_deviation: 'warning',
  rounding_anomaly: 'warning',
  impossible_sequence: 'warning',
  template_reuse: 'info',
} as const;

export type StatisticalCheckName = keyof typeof STATISTICAL_CHECKS;

/** A declarative, human-readable detail string for each §10 signal (no exclamation/em-dash/emoji). */
const DEFAULT_DETAIL: Record<StatisticalCheckName, string> = {
  benford_deviation:
    'The leading-digit distribution of the deposit amounts deviates from the Benford expectation.',
  rounding_anomaly:
    'An unusually high fraction of transaction amounts are exact round multiples.',
  impossible_sequence:
    'The printed running balance breaks at a statement line with no offsetting transaction.',
  template_reuse:
    'Two or more statements in this deal share an identical producer and layout fingerprint.',
};

export interface SeedStatisticalRowInput {
  orgId: string;
  dealId: string;
  /** Defaults to 'benford_deviation' (a warning-severity signal). */
  checkName?: StatisticalCheckName;
  /** Override the detail copy; defaults to the per-check declarative string above. */
  detail?: string;
}

/**
 * Insert ONE worker-shaped §10 Discrepancy(kind='statistical', status='open') row via the SAME
 * Prisma client the plan-05 e2e specs use, and return its id. Mirrors persist.py exactly: it sets
 * org/deal/kind/checkName/severity/detail/status only and leaves the §9 compared* / similarity
 * columns unset (the worker never writes them). status defaults to 'open' in the schema; we set it
 * explicitly to document the worker contract (the worker only ever opens a flag).
 */
export async function seedStatisticalDiscrepancy(
  prisma: PrismaService,
  input: SeedStatisticalRowInput,
): Promise<string> {
  const checkName: StatisticalCheckName = input.checkName ?? 'benford_deviation';
  const row = await prisma.discrepancy.create({
    data: {
      orgId: input.orgId,
      dealId: input.dealId,
      kind: 'statistical',
      checkName,
      severity: STATISTICAL_CHECKS[checkName],
      detail: input.detail ?? DEFAULT_DETAIL[checkName],
      status: 'open',
    },
  });
  return row.id;
}
