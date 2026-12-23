import type {
  CriterionDetail,
  DetectedPositionInput,
  KnockoutReason,
  KnockoutResult,
  LenderCriteria,
  ScrubSnapshot,
} from './types';

/**
 * Stage 1 binary knockouts (Plan 10-11, Task 1 — req 10, RESEARCH "Architecture Pattern 4:
 * knockout-then-score"; T-10-49/50).
 *
 * `evaluateKnockouts(scrub, positions, criteria)` runs ONE binary check per hard criterion.
 * ANY breach pushes a `{ criterion, reason }` where `reason` is a PLAIN-ENGLISH string (req
 * 10: a string, never a code) matching the design-prompt screen-6 examples verbatim:
 *   - "Monthly revenue below $75k minimum"
 *   - "Restricted industry: Full-service restaurants"
 *   - "Max positions exceeded: 2 existing"
 * `passed = reasons.length === 0`. A merchant that clears every hard criterion survives to
 * Stage 2 (the fit score). The function is PURE + DETERMINISTIC: identical inputs always
 * yield the identical result (no randomness, no time-dependence) — the determinism that
 * makes a past match reproducible for a dispute (T-10-49).
 *
 * ALONGSIDE the pass/fail reasons it emits `details`: the full per-axis actual-vs-required
 * breakdown (a CriterionDetail per EVALUATED criterion, passing AND failing) so the matching
 * results can show "qualifies for A/B, not C — and here's WHY" legibly, per axis, on Review &
 * send (lender-qualification-demo). The reason strings and the details are derived from the SAME
 * per-axis pass computation, so they never diverge.
 *
 * The criteria fields are the 10-10 LenderCriteriaDto contract, read one-for-one (see the
 * "THE 10-11 CONTRACT" note in lender-criteria.dto.ts).
 */

/**
 * A small but genuine NAICS code -> plain-English industry-name lookup, resolved by LONGEST prefix
 * (a specific 6-digit code wins over its sector). Covers the demo industries (full-service
 * restaurants, freight trucking, dental, automotive repair, hardware retail) plus a handful of
 * neighbouring sectors and the codes the unit fixtures use. An unknown code falls back to
 * "Industry <code>" so a name is always a non-empty, human-readable string. Names use the 23 STREET
 * sentence-case register (no exclamation marks, no em dashes).
 */
const NAICS_PLAIN_NAMES: Array<[prefix: string, name: string]> = [
  // Food services (722) — the primary demo industry.
  ['722511', 'Full-service restaurants'],
  ['722513', 'Limited-service restaurants'],
  ['7225', 'Restaurants and other eating places'],
  ['7224', 'Drinking places'],
  ['722', 'Restaurants'],
  // Freight trucking (484).
  ['484121', 'General freight trucking, long-distance'],
  ['4841', 'General freight trucking'],
  ['484', 'Freight trucking'],
  // Health care (621) — dental + physician offices.
  ['621210', 'Dental offices'],
  ['621111', 'Offices of physicians'],
  ['6212', 'Dental offices'],
  ['621', 'Health care services'],
  // Repair and maintenance (811) — automotive repair.
  ['811111', 'Automotive repair'],
  ['8111', 'Automotive repair'],
  ['811', 'Repair and maintenance'],
  // Building material and garden retail (444) — hardware retail.
  ['444140', 'Hardware retail'],
  ['4441', 'Building material and supplies dealers'],
  ['444', 'Building material and garden retail'],
  // A few neighbouring sectors used by fixtures / adjacent demo data.
  ['541110', 'Legal services'],
  ['541', 'Professional services'],
  ['531', 'Real estate'],
  ['523', 'Securities and brokerage'],
];

/**
 * Resolve a merchant NAICS to a plain-English industry name (longest prefix wins). An unknown code
 * falls back to "Industry <code>" so the name is always a non-empty, human-readable string.
 */
function plainIndustryName(naics: string): string {
  let best: string | null = null;
  let bestLen = -1;
  for (const [prefix, name] of NAICS_PLAIN_NAMES) {
    if (naics.startsWith(prefix) && prefix.length > bestLen) {
      best = name;
      bestLen = prefix.length;
    }
  }
  return best ?? `Industry ${naics}`;
}

/** Whether a merchant NAICS falls under a restricted entry (prefix membership, either way). */
function naicsRestricted(merchantNaics: string, restricted: string[]): boolean {
  return restricted.some(
    (code) => merchantNaics.startsWith(code) || code.startsWith(merchantNaics),
  );
}

/** Format a USD figure as the design-prompt "$75k" style (rounded to whole thousands). */
function usdK(amount: number): string {
  return `$${Math.round(amount / 1000)}k`;
}

/** Format a full USD figure with comma grouping and no cents ("$16,200") for a CriterionDetail. */
function usd(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

/** Format a code as "<name> (<code>)" (e.g. "Full-service restaurants (722511)"). */
function industryLabel(naics: string): string {
  return `${plainIndustryName(naics)} (${naics})`;
}

/** Count the positions that COUNT toward the max-positions knockout (dismissed ones don't). */
function activePositionCount(positions: DetectedPositionInput[]): number {
  return positions.filter((p) => p.status !== 'dismissed').length;
}

export function evaluateKnockouts(
  scrub: ScrubSnapshot,
  positions: DetectedPositionInput[],
  criteria: LenderCriteria,
): KnockoutResult {
  const reasons: KnockoutReason[] = [];
  const details: CriterionDetail[] = [];

  // Each axis computes its pass boolean ONCE, pushes a CriterionDetail (always), and pushes a
  // plain-English reason only when it fails. The reason push-order below is unchanged from the
  // original so the headline reason (reasons[0]) a disqualified row shows is stable.

  // Minimum monthly revenue.
  {
    const pass = scrub.monthlyRevenue >= criteria.minMonthlyRevenue;
    details.push({
      criterion: 'Min monthly revenue',
      required: criteria.minMonthlyRevenue > 0 ? `${usd(criteria.minMonthlyRevenue)} min` : 'No minimum',
      actual: usd(scrub.monthlyRevenue),
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'minMonthlyRevenue',
        reason: `Monthly revenue below ${usdK(criteria.minMonthlyRevenue)} minimum`,
      });
    }
  }

  // Minimum time in business.
  {
    const pass = scrub.timeInBusinessMonths >= criteria.minTimeInBusinessMonths;
    details.push({
      criterion: 'Min time in business',
      required:
        criteria.minTimeInBusinessMonths > 0
          ? `${criteria.minTimeInBusinessMonths} months min`
          : 'No minimum',
      actual: `${scrub.timeInBusinessMonths} months`,
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'minTimeInBusinessMonths',
        reason: `Time in business below ${criteria.minTimeInBusinessMonths} months minimum`,
      });
    }
  }

  // FICO floor — a floor of 0 means no FICO requirement (do not knock out).
  {
    const pass = criteria.ficoFloor <= 0 || scrub.fico >= criteria.ficoFloor;
    details.push({
      criterion: 'FICO floor',
      required: criteria.ficoFloor > 0 ? `${criteria.ficoFloor} min` : 'No requirement',
      actual: `${scrub.fico}`,
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'ficoFloor',
        reason: `FICO below ${criteria.ficoFloor} floor`,
      });
    }
  }

  // Restricted industry (NAICS membership by prefix, either direction).
  {
    const restricted = Boolean(
      scrub.naics &&
        criteria.restrictedIndustries.length > 0 &&
        naicsRestricted(scrub.naics, criteria.restrictedIndustries),
    );
    details.push({
      criterion: 'Restricted industry',
      required:
        criteria.restrictedIndustries.length > 0
          ? `${criteria.restrictedIndustries.map(industryLabel).join(', ')} excluded`
          : 'No industry restriction',
      actual: scrub.naics ? industryLabel(scrub.naics) : 'Not provided',
      pass: !restricted,
    });
    if (restricted && scrub.naics) {
      reasons.push({
        criterion: 'restrictedIndustries',
        reason: `Restricted industry: ${plainIndustryName(scrub.naics)}`,
      });
    }
  }

  // Restricted state.
  {
    const restricted = Boolean(scrub.state && criteria.restrictedStates.includes(scrub.state));
    details.push({
      criterion: 'Restricted state',
      required:
        criteria.restrictedStates.length > 0
          ? `${criteria.restrictedStates.join(', ')} excluded`
          : 'No state restriction',
      actual: scrub.state ?? 'Not provided',
      pass: !restricted,
    });
    if (restricted && scrub.state) {
      reasons.push({
        criterion: 'restrictedStates',
        reason: `Restricted state: ${scrub.state}`,
      });
    }
  }

  // Max existing positions (counted by detected position, NEVER by amount — D-15).
  {
    const existing = activePositionCount(positions);
    const pass = existing <= criteria.maxExistingPositions;
    details.push({
      criterion: 'Max existing positions',
      required: `${criteria.maxExistingPositions} max`,
      actual: `${existing}`,
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'maxExistingPositions',
        reason: `Max positions exceeded: ${existing} existing`,
      });
    }
  }

  // Max negative days.
  {
    const pass = scrub.negativeDays <= criteria.maxNegativeDays;
    details.push({
      criterion: 'Max negative days',
      required: `${criteria.maxNegativeDays} max`,
      actual: `${scrub.negativeDays}`,
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'maxNegativeDays',
        reason: `Negative days exceed limit: ${scrub.negativeDays} (max ${criteria.maxNegativeDays})`,
      });
    }
  }

  // NSF tolerance.
  {
    const pass = scrub.nsfCount <= criteria.nsfTolerance;
    details.push({
      criterion: 'NSF tolerance',
      required: `${criteria.nsfTolerance} max`,
      actual: `${scrub.nsfCount}`,
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'nsfTolerance',
        reason: `NSF count exceeds tolerance: ${scrub.nsfCount} (max ${criteria.nsfTolerance})`,
      });
    }
  }

  // Minimum average daily balance.
  {
    const pass = scrub.averageDailyBalance >= criteria.minAverageDailyBalance;
    details.push({
      criterion: 'Min ADB',
      required:
        criteria.minAverageDailyBalance > 0 ? `${usd(criteria.minAverageDailyBalance)} min` : 'No minimum',
      actual: usd(scrub.averageDailyBalance),
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'minAverageDailyBalance',
        reason: `Average daily balance below ${usdK(criteria.minAverageDailyBalance)} minimum`,
      });
    }
  }

  // Advance-size range — only when the merchant has requested an advance size. An absent
  // request leaves the range informational (no knockout, no detail) rather than guessing a number.
  if (scrub.requestedAdvance !== undefined) {
    const pass =
      scrub.requestedAdvance >= criteria.advanceSizeMin &&
      scrub.requestedAdvance <= criteria.advanceSizeMax;
    details.push({
      criterion: 'Advance size',
      required: `${usd(criteria.advanceSizeMin)} to ${usd(criteria.advanceSizeMax)}`,
      actual: usd(scrub.requestedAdvance),
      pass,
    });
    if (!pass) {
      reasons.push({
        criterion: 'advanceSize',
        reason: `Requested advance outside range ${usdK(criteria.advanceSizeMin)} to ${usdK(
          criteria.advanceSizeMax,
        )}`,
      });
    }
  }

  return { passed: reasons.length === 0, reasons, details };
}
