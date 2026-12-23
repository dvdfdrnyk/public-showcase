import type { MatchResultView, MatchRunView } from './matching.service';

/**
 * matches-view — the FE view-model assembly for GET /deals/:id/matches (FE-live-integration).
 *
 * The matching SERVICE returns the engine-native MatchRunView ({ matchRunId, dealId, results[] })
 * whose result rows carry machine-key per-criterion contributions ({ weight, headroom:number,
 * criterion:'revenue'|..., contribution }) + a trailing affinity row, the plain-English knockout
 * `knockoutReason`, the live dup-guard `locked`/`unlockDate`, and the §12 `perLenderCapacity`.
 *
 * The FRONTEND (src/seed/seedData.ts -> MatchesView) consumes a DIFFERENT shape: the results
 * SPLIT into `qualified` (QualifiedMatch) and `disqualified` (DisqualifiedMatch), each per-criterion
 * row a readable { criterion, required, actual, pass } detail (the actual-vs-required breakdown, so
 * "qualifies for A/B, not C — and here's WHY" is legible per-axis), a one-line `headroomSummary`, an
 * optional `locked: { reason, unlockDate }` (ABSENT when not locked — the FE filters selectable
 * lenders on `locked == null`), and an optional `perLenderCapacity: { supportableAdvance,
 * clearsFloors, headroom }`. A DISQUALIFIED row carries the same per-criterion breakdown so the UI
 * can show which axes failed and which cleared beneath the one-line reason.
 *
 * This module is the pure, deterministic mapping between the two — no DB, no side effects.
 */

// ── FE view-model types (mirror frontend/src/seed/seedData.ts) ────────────────────────────────

export interface MatchesPerLenderCapacityView {
  supportableAdvance: number;
  clearsFloors: boolean;
  headroom: string;
}

/** One per-criterion actual-vs-required detail (mirrors the FE CriterionDetail). */
export interface CriterionDetailView {
  criterion: string;
  required: string;
  actual: string;
  pass: boolean;
}

export interface QualifiedMatchView {
  lenderName: string;
  fitScore: number;
  headroomSummary: string;
  perCriterion: CriterionDetailView[];
  locked?: { reason: string; unlockDate: string };
  perLenderCapacity?: MatchesPerLenderCapacityView | null;
}

export interface DisqualifiedMatchView {
  lenderName: string;
  reason: string;
  /** The per-axis breakdown (failing axes have pass:false) so the UI shows WHY it was disqualified. */
  perCriterion?: CriterionDetailView[];
}

export interface MatchesView {
  dealId: string;
  qualified: QualifiedMatchView[];
  disqualified: DisqualifiedMatchView[];
}

// ── mapping helpers ───────────────────────────────────────────────────────────────────────────

/** A raw per-criterion contribution row (FitContribution | AffinityContribution from the engine). */
interface RawContribution {
  criterion?: string;
  headroom?: number;
  bonusPoints?: number;
  tier?: string;
}

/**
 * Map the engine per-axis criteria details (already pre-formatted actual-vs-required strings, built
 * by evaluateKnockouts) straight through to the FE CriterionDetail shape. A defensive copy narrows
 * to the four load-bearing fields so no extra engine data leaks into the FE payload.
 */
function mapCriteriaDetails(
  details: MatchResultView['criteriaDetails'] | undefined,
): CriterionDetailView[] {
  return (details ?? []).map((d) => ({
    criterion: d.criterion,
    required: d.required,
    actual: d.actual,
    pass: d.pass,
  }));
}

/**
 * Derive the one-line headroom summary for a qualified row. Counts how many of the five averaged
 * axes the merchant fully clears (headroom >= 1) to produce a declarative sentence in the 23 STREET
 * register (no exclamation marks, no em dashes).
 */
function deriveHeadroomSummary(raw: unknown[]): string {
  const axes = (raw as RawContribution[]).filter((c) => c.criterion !== 'affinity');
  if (axes.length === 0) return 'Clears the lender criteria.';
  const fullyCleared = axes.filter((c) => (c.headroom ?? 0) >= 1).length;
  if (fullyCleared === axes.length) {
    return 'Clears all criteria with headroom on every axis.';
  }
  if (fullyCleared === 0) {
    return 'Clears the lender criteria, tight on every axis.';
  }
  return `Clears all criteria, full headroom on ${fullyCleared} of ${axes.length} axes.`;
}

/**
 * Map the §12 engine PerLenderCapacity ({ supportableAdvance, revenueHeadroom, balanceHeadroom,
 * inputs }) to the FE view ({ supportableAdvance, clearsFloors, headroom: string }). `clearsFloors`
 * is true when BOTH the revenue + balance headroom over the lender floors are positive; the
 * headroom string is the plain-English supportable-advance caption.
 */
function mapPerLenderCapacity(
  cap: MatchResultView['perLenderCapacity'],
): MatchesPerLenderCapacityView | null {
  if (!cap) return null;
  const clearsFloors = cap.revenueHeadroom > 0 && cap.balanceHeadroom > 0;
  return {
    supportableAdvance: cap.supportableAdvance,
    clearsFloors,
    headroom: `Supports up to ${cap.supportableAdvance.toLocaleString('en-US')} at this lender advance multiple.`,
  };
}

/**
 * Assemble the FE MatchesView from the engine run view. A null run (no match has been run for the
 * deal yet) yields a VALID EMPTY shape ({ dealId, qualified:[], disqualified:[] }) so the FE never
 * crashes on a missing run.
 */
export function toMatchesView(
  dealId: string,
  run: MatchRunView | null,
): MatchesView {
  if (!run) {
    return { dealId, qualified: [], disqualified: [] };
  }

  const qualified: QualifiedMatchView[] = [];
  const disqualified: DisqualifiedMatchView[] = [];

  for (const r of run.results) {
    if (r.qualified) {
      const row: QualifiedMatchView = {
        lenderName: r.lenderName,
        fitScore: r.fitScore ?? 0,
        headroomSummary: deriveHeadroomSummary(r.perCriterion),
        perCriterion: mapCriteriaDetails(r.criteriaDetails),
        perLenderCapacity: mapPerLenderCapacity(r.perLenderCapacity),
      };
      // `locked` is OMITTED unless the lender is in its dup-guard resubmission window (the FE
      // filters selectable lenders on `locked == null`, so a present-but-falsy object would
      // wrongly hide an unlocked lender). When locked, carry the reason + unlock date.
      if (r.locked) {
        row.locked = {
          reason: r.unlockDate
            ? `In the lender resubmission window; opens ${r.unlockDate.slice(0, 10)}.`
            : 'In the lender resubmission window.',
          unlockDate: r.unlockDate ?? '',
        };
      }
      qualified.push(row);
    } else {
      disqualified.push({
        lenderName: r.lenderName,
        reason: r.knockoutReason ?? 'Disqualified',
        perCriterion: mapCriteriaDetails(r.criteriaDetails),
      });
    }
  }

  return { dealId: run.dealId, qualified, disqualified };
}
